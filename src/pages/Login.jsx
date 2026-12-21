// src/pages/Login.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiUrl, assetUrl } from '../utils/api';
import './Login.css';

const XSS_CHECK = /<\s*\/?\s*script|<|>|javascript:|onerror\s*=/i;

const Login = ({
  currentUser,
  onLoginSuccess,
  onLogout,
  serverStatus,
  onServerError,
  onServerOnline
}) => {
  const navigate = useNavigate();
  const [isRegister, setIsRegister] = useState(false);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [xssAlert, setXssAlert] = useState('');

  const [adminTab, setAdminTab] = useState('staff'); // 'staff' | 'prescriptions' | 'payments' | 'accounts'
  const [doctorsList, setDoctorsList] = useState([]);
  const [paymentsList, setPaymentsList] = useState([]);
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [savingDoc, setSavingDoc] = useState(false);

  const [editingDocId, setEditingDocId] = useState(null);
  const [docName, setDocName] = useState('');
  const [docSpec, setDocSpec] = useState('Medicina General');
  const [docPrice, setDocPrice] = useState('');
  const [docCmp, setDocCmp] = useState('');

  // Estados de Emisión de Receta Electrónica (Solo Médicos / Dirección Médica)
  const [rxPatientDni, setRxPatientDni] = useState('');
  const [rxPatientName, setRxPatientName] = useState('');
  const [rxDiagnosis, setRxDiagnosis] = useState('');
  const [rxMedications, setRxMedications] = useState('');
  const [rxIndications, setRxIndications] = useState('');
  const [savingRx, setSavingRx] = useState(false);

  // Estados de Creación de Cuentas Institucionales (Solo Admin)
  const [staffAccName, setStaffAccName] = useState('');
  const [staffAccEmail, setStaffAccEmail] = useState('');
  const [staffAccPass, setStaffAccPass] = useState('');
  const [staffAccRole, setStaffAccRole] = useState('doctor');
  const [savingAcc, setSavingAcc] = useState(false);

  const validateSafeInput = (value, setter, fieldLabel) => {
    if (XSS_CHECK.test(value)) {
      setXssAlert(
        `🛡️ Protección de Seguridad: Se bloqueó el ingreso de etiquetas o código no permitido en el campo "${fieldLabel}".`
      );
      const sanitized = value.replace(/<\s*\/?\s*script[^>]*>/gi, '').replace(/[<>]/g, '');
      setter(sanitized);
      return;
    }
    setXssAlert('');
    setter(value);
  };

  const fetchStaffAndPayments = useCallback(async () => {
    setLoadingStaff(true);
    const token = localStorage.getItem('vitalis_token');
    try {
      const [docRes, payRes] = await Promise.all([
        fetch(apiUrl('/api/doctors')),
        fetch(apiUrl('/api/payments'), {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        })
      ]);
      if (!docRes.ok) throw new Error('Sincronizando directorio');
      const docData = await docRes.json();
      if (docData.doctors) setDoctorsList(docData.doctors);

      if (payRes.ok) {
        const payData = await payRes.json();
        if (Array.isArray(payData)) setPaymentsList(payData);
      }
      if (onServerOnline) onServerOnline();
    } catch {
      setErrorMsg('Estamos sincronizando la información del portal clínico. Intenta actualizar en unos instantes.');
      if (onServerError) onServerError();
    } finally {
      setLoadingStaff(false);
    }
  }, [onServerError, onServerOnline]);

  useEffect(() => {
    if (currentUser && (currentUser.role === 'admin' || currentUser.role === 'doctor')) {
      fetchStaffAndPayments();
    }
  }, [currentUser, fetchStaffAndPayments]);

  const clearForm = () => {
    setName('');
    setEmail('');
    setPassword('');
    setErrorMsg('');
    setSuccessMsg('');
    setXssAlert('');
  };

  const handleSwitchMode = () => {
    setIsRegister(!isRegister);
    clearForm();
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setXssAlert('');

    if (XSS_CHECK.test(name) || XSS_CHECK.test(email)) {
      setXssAlert('🛡️ Protección de Seguridad: No se permiten etiquetas ni símbolos especiales en tus datos.');
      return;
    }

    setAuthLoading(true);
    const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';
    const payload = isRegister ? { name: name.trim(), email: email.trim(), password } : { email: email.trim(), password };

    try {
      const res = await fetch(apiUrl(endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!res.ok) {
        setErrorMsg(data.error || 'No pudimos validar tus credenciales. Verifica tu correo y contraseña.');
        setAuthLoading(false);
        return;
      }

      localStorage.setItem('vitalis_token', data.token);
      localStorage.setItem('vitalis_user', JSON.stringify(data.user));
      clearForm();
      setAuthLoading(false);
      if (onServerOnline) onServerOnline();
      onLoginSuccess(data.user, data.token);
    } catch {
      setAuthLoading(false);
      setErrorMsg(
        'En este momento estamos sincronizando el acceso al Portal del Paciente. Por favor, intenta nuevamente en unos segundos.'
      );
      if (onServerError) onServerError();
    }
  };

  const handleSaveDoctor = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (XSS_CHECK.test(docName) || XSS_CHECK.test(docCmp) || XSS_CHECK.test(docSpec)) {
      setXssAlert(
        '🛡️ Acción Bloqueada: Por seguridad, no se permite ingresar etiquetas HTML o scripts en los datos del especialista.'
      );
      return;
    }

    if (!/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ.\s-]+$/.test(docName.trim()) || docName.trim().length < 4) {
      setErrorMsg('El nombre del médico solo puede contener letras, puntos y espacios (mínimo 4 caracteres).');
      return;
    }

    if (!/^[a-zA-Z0-9\s-]+$/.test(docCmp.trim())) {
      setErrorMsg('El N° de colegiatura CMP solo permite letras, números y espacios (Ej. CMP 084512).');
      return;
    }

    if (!/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s/-]+$/.test(docSpec.trim())) {
      setErrorMsg('La especialidad solo puede contener letras y espacios.');
      return;
    }

    const numericPrice = Number(docPrice);
    if (isNaN(numericPrice) || numericPrice < 10 || numericPrice > 2000) {
      setErrorMsg('La tarifa de consulta debe ser un monto válido entre S/ 10.00 y S/ 2,000.00.');
      return;
    }

    setSavingDoc(true);
    const token = localStorage.getItem('vitalis_token');
    const isEditing = Boolean(editingDocId);
    const url = isEditing ? `/api/doctors/${editingDocId}` : '/api/doctors';
    const method = isEditing ? 'PUT' : 'POST';

    try {
      const res = await fetch(apiUrl(url), {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: docName.trim(),
          specialty: docSpec.trim(),
          price: numericPrice,
          cmp: docCmp.trim()
        })
      });
      const data = await res.json();
      setSavingDoc(false);

      if (!res.ok) {
        setErrorMsg(data.error || 'No se pudo completar la operación.');
        return;
      }

      setSuccessMsg(
        isEditing
          ? `Los datos de ${data.name} fueron actualizados correctamente.`
          : `${data.name} fue incorporado exitosamente al directorio médico.`
      );
      setEditingDocId(null);
      setDocName('');
      setDocCmp('');
      setDocPrice('');
      setXssAlert('');
      fetchStaffAndPayments();
    } catch {
      setSavingDoc(false);
      setErrorMsg('El servicio se encuentra en sincronización. Intenta guardar nuevamente en unos instantes.');
      if (onServerError) onServerError();
    }
  };

  const handleStartEditDoctor = (doc) => {
    setEditingDocId(doc.id);
    setDocName(doc.name);
    setDocCmp(doc.cmp);
    setDocSpec(doc.specialty);
    setDocPrice(String(doc.price));
    setErrorMsg('');
    setSuccessMsg('');
    setXssAlert('');
  };

  const handleCancelEdit = () => {
    setEditingDocId(null);
    setDocName('');
    setDocCmp('');
    setDocSpec('Medicina General');
    setDocPrice('');
    setErrorMsg('');
  };

  const handleDeleteDoctor = async (id, nameToDelete) => {
    if (!window.confirm(`¿Confirma retirar a ${nameToDelete} del directorio médico activo?`)) return;
    setErrorMsg('');
    setSuccessMsg('');
    const token = localStorage.getItem('vitalis_token');

    try {
      const res = await fetch(apiUrl(`/api/doctors/${id}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        setSuccessMsg(`El especialista ${nameToDelete} fue retirado del directorio médico.`);
        if (editingDocId === id) handleCancelEdit();
        fetchStaffAndPayments();
      } else {
        const errData = await res.json().catch(() => ({}));
        setErrorMsg(errData.error || 'No se pudo retirar al especialista.');
      }
    } catch {
      setErrorMsg('No se pudo procesar la solicitud en este momento. Intenta nuevamente.');
      if (onServerError) onServerError();
    }
  };

  const handleRxDniLookup = async (dniVal) => {
    const clean = dniVal.replace(/\D/g, '').slice(0, 8);
    setRxPatientDni(clean);
    if (clean.length === 8) {
      try {
        const res = await fetch(apiUrl(`/api/reniec/${clean}`));
        if (res.ok) {
          const data = await res.json();
          if (data.nombreCompleto) setRxPatientName(data.nombreCompleto);
        }
      } catch {}
    }
  };

  const handleEmitPrescription = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setSavingRx(true);
    const token = localStorage.getItem('vitalis_token');

    try {
      const res = await fetch(apiUrl('/api/prescriptions'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          patientDni: rxPatientDni.trim(),
          patientName: rxPatientName.trim(),
          doctorName: currentUser.name,
          doctorCmp: 'CMP 064821',
          specialty: 'Medicina General',
          diagnosis: rxDiagnosis.trim(),
          medications: rxMedications.trim(),
          indications: rxIndications.trim()
        })
      });
      const data = await res.json();
      setSavingRx(false);
      if (!res.ok) {
        setErrorMsg(data.error || 'No se pudo emitir la receta electrónica.');
        return;
      }
      setSuccessMsg(
        `Receta Electrónica ${data.prescription_code} emitida para ${data.patient_name} (DNI: ${data.patient_dni}). El paciente ya puede consultarla en "Consultar Cita por DNI".`
      );
      setRxPatientDni('');
      setRxPatientName('');
      setRxDiagnosis('');
      setRxMedications('');
      setRxIndications('');
    } catch {
      setSavingRx(false);
      setErrorMsg('No se pudo emitir la receta en este momento.');
    }
  };

  const handleCreateStaffAccount = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setSavingAcc(true);
    const token = localStorage.getItem('vitalis_token');

    try {
      const res = await fetch(apiUrl('/api/admin/users'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: staffAccName.trim(),
          email: staffAccEmail.trim(),
          password: staffAccPass,
          role: staffAccRole
        })
      });
      const data = await res.json();
      setSavingAcc(false);
      if (!res.ok) {
        setErrorMsg(data.error || 'No se pudo crear la cuenta.');
        return;
      }
      setSuccessMsg(`Cuenta institucional creada para ${data.name} (${data.role.toUpperCase()}).`);
      setStaffAccName('');
      setStaffAccEmail('');
      setStaffAccPass('');
    } catch {
      setSavingAcc(false);
      setErrorMsg('No se pudo crear la cuenta institucional.');
    }
  };

  return (
    <section className="login-section">
      <div className={`login-container ${currentUser ? 'wide-panel' : ''}`}>
        {!currentUser ? (
          <div className="login-card">
            <span className="login-badge">PORTAL DE SALUD VITALIS 360</span>
            <h2>{isRegister ? 'Crear Cuenta de Paciente' : 'Iniciar Sesión'}</h2>
            <p>
              {isRegister
                ? 'Regístrate para agendar teleconsultas y consultar tus recetas médicas electrónicas.'
                : 'Ingresa tu correo electrónico y contraseña para acceder a tu portal médico.'}
            </p>

            {serverStatus === 'offline' && (
              <div className="alert-error">
                <i className="fas fa-info-circle"></i>{' '}
                <strong>Sincronizando Portal del Paciente:</strong> Estamos actualizando la conexión con la central médica.
              </div>
            )}

            {xssAlert && (
              <div className="alert-xss-shield">
                <i className="fas fa-user-shield"></i>
                <span>{xssAlert}</span>
              </div>
            )}

            {errorMsg && (
              <div className="alert-error">
                <i className="fas fa-exclamation-circle"></i> {errorMsg}
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="login-form" autoComplete="off">
              <input type="text" name="prevent_autofill" style={{ display: 'none' }} tabIndex={-1} autoComplete="off" />
              <input type="password" name="password_fake" style={{ display: 'none' }} tabIndex={-1} autoComplete="new-password" />

              {isRegister && (
                <div className="form-group">
                  <label>Nombre y Apellidos:</label>
                  <input
                    type="text"
                    required
                    autoComplete="off"
                    value={name}
                    onChange={(e) => validateSafeInput(e.target.value, setName, 'Nombre y Apellidos')}
                    placeholder="Ingresa tu nombre completo"
                  />
                </div>
              )}

              <div className="form-group">
                <label>Correo Electrónico:</label>
                <input
                  type="email"
                  required
                  name="vitalis_user_email"
                  autoComplete="off"
                  value={email}
                  onChange={(e) => validateSafeInput(e.target.value, setEmail, 'Correo Electrónico')}
                  placeholder="ejemplo@correo.com"
                />
              </div>

              <div className="form-group">
                <label>Contraseña:</label>
                <div className="password-input-wrapper">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    name="vitalis_user_pass"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Ingresa tu contraseña"
                  />
                  <button
                    type="button"
                    className="btn-toggle-pass"
                    onClick={() => setShowPassword(!showPassword)}
                    tabIndex={-1}
                    title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  >
                    <i className={`far ${showPassword ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                  </button>
                </div>
              </div>

              <button type="submit" className="btn-login-submit" disabled={authLoading}>
                {authLoading ? (
                  <>
                    <i className="fas fa-circle-notch fa-spin"></i> Verificando acceso...
                  </>
                ) : isRegister ? (
                  'Crear mi Cuenta'
                ) : (
                  'Ingresar al Portal'
                )}
              </button>
            </form>

            <button type="button" className="btn-switch-mode" onClick={handleSwitchMode}>
              {isRegister ? '¿Ya tienes una cuenta? Inicia sesión aquí' : '¿Paciente nuevo? Regístrate aquí'}
            </button>
          </div>
        ) : (
          <div className="login-card dashboard-card">
            <div className="dashboard-top-bar">
              <div>
                <span className="login-badge">PERFIL ACTIVO • {currentUser.role.toUpperCase()}</span>
                <h2>Bienvenido(a), {currentUser.name}</h2>
                <p>{currentUser.email}</p>
              </div>
              <div className="session-actions">
                <button type="button" className="btn-go-dir" onClick={() => navigate('/directorio')}>
                  Ver Especialistas
                </button>
                <button type="button" className="btn-logout" onClick={onLogout}>
                  Cerrar Sesión
                </button>
              </div>
            </div>

            {xssAlert && (
              <div className="alert-xss-shield">
                <i className="fas fa-shield-alt"></i>
                <span>{xssAlert}</span>
              </div>
            )}

            {errorMsg && (
              <div className="alert-error">
                <i className="fas fa-exclamation-triangle"></i> {errorMsg}
              </div>
            )}
            {successMsg && (
              <div className="alert-success">
                <i className="fas fa-check-circle"></i> {successMsg}
              </div>
            )}

            {(currentUser.role === 'admin' || currentUser.role === 'doctor') ? (
              <>
                <div className="admin-panel-tabs">
                  <button
                    type="button"
                    className={`admin-tab-btn ${adminTab === 'staff' ? 'active' : ''}`}
                    onClick={() => setAdminTab('staff')}
                  >
                    <i className="fas fa-user-md"></i> Gestión de Staff Médico
                  </button>
                  <button
                    type="button"
                    className={`admin-tab-btn ${adminTab === 'prescriptions' ? 'active' : ''}`}
                    onClick={() => setAdminTab('prescriptions')}
                  >
                    <i className="fas fa-file-prescription"></i> Emitir Receta Electrónica
                  </button>
                  <button
                    type="button"
                    className={`admin-tab-btn ${adminTab === 'payments' ? 'active' : ''}`}
                    onClick={() => setAdminTab('payments')}
                  >
                    <i className="fas fa-receipt"></i> Comprobantes y Pagos ({paymentsList.length})
                  </button>
                  {currentUser.role === 'admin' && (
                    <button
                      type="button"
                      className={`admin-tab-btn ${adminTab === 'accounts' ? 'active' : ''}`}
                      onClick={() => setAdminTab('accounts')}
                    >
                      <i className="fas fa-user-plus"></i> Accesos Médicos
                    </button>
                  )}
                </div>

                {adminTab === 'staff' && (
                  <div className="admin-workspace">
                    <form onSubmit={handleSaveDoctor} className="admin-crud-box" autoComplete="off">
                      <div className="crud-box-header">
                        <h3>
                          {editingDocId ? 'Actualizar Ficha del Especialista' : 'Incorporar Especialista al Directorio'}
                        </h3>
                        <span className="xss-protected-tag">
                          <i className="fas fa-shield-alt"></i> Validación Activa
                        </span>
                      </div>

                      <div className="form-group">
                        <label>Nombre del Médico:</label>
                        <input
                          type="text"
                          required
                          placeholder="Ej. Dr. Ricardo Palma"
                          value={docName}
                          onChange={(e) => validateSafeInput(e.target.value, setDocName, 'Nombre del Médico')}
                        />
                      </div>
                      <div className="form-group">
                        <label>N° Colegiatura (CMP):</label>
                        <input
                          type="text"
                          required
                          placeholder="Ej. CMP 084512"
                          value={docCmp}
                          onChange={(e) => validateSafeInput(e.target.value, setDocCmp, 'N° Colegiatura CMP')}
                        />
                      </div>
                      <div className="form-row-2">
                        <div className="form-group">
                          <label>Especialidad:</label>
                          <input
                            type="text"
                            required
                            value={docSpec}
                            onChange={(e) => validateSafeInput(e.target.value, setDocSpec, 'Especialidad')}
                          />
                        </div>
                        <div className="form-group">
                          <label>Tarifa (S/):</label>
                          <input
                            type="number"
                            step="0.01"
                            min="10"
                            max="2000"
                            required
                            placeholder="85.00"
                            value={docPrice}
                            onChange={(e) => setDocPrice(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="crud-form-buttons">
                        {editingDocId && (
                          <button type="button" className="btn-cancel-edit" onClick={handleCancelEdit}>
                            Cancelar
                          </button>
                        )}
                        <button type="submit" className="btn-login-submit" disabled={savingDoc}>
                          {savingDoc ? (
                            <>
                              <i className="fas fa-spinner fa-spin"></i> Guardando...
                            </>
                          ) : editingDocId ? (
                            'Guardar Cambios'
                          ) : (
                            'Registrar Especialista'
                          )}
                        </button>
                      </div>
                    </form>

                    <div className="staff-table-box">
                      <div className="crud-box-header">
                        <h3>Staff Médico Activo ({doctorsList.length})</h3>
                        <button
                          type="button"
                          className="btn-refresh-mini"
                          onClick={fetchStaffAndPayments}
                          title="Actualizar lista"
                        >
                          <i className={`fas fa-sync-alt ${loadingStaff ? 'fa-spin' : ''}`}></i>
                        </button>
                      </div>

                      {loadingStaff ? (
                        <p className="loading-caption">
                          <i className="fas fa-circle-notch fa-spin"></i> Actualizando directorio médico...
                        </p>
                      ) : (
                        <div className="staff-mini-list">
                          {doctorsList.map((d) => (
                            <div key={d.id} className="staff-mini-item">
                              <img src={d.avatar} alt={d.name} />
                              <div>
                                <strong>{d.name}</strong>
                                <span>
                                  {d.specialty} ({d.cmp}) • S/ {Number(d.price).toFixed(2)}
                                </span>
                              </div>
                              <div className="staff-item-actions">
                                <button
                                  type="button"
                                  className="btn-edit-staff"
                                  onClick={() => handleStartEditDoctor(d)}
                                  title="Editar especialista"
                                >
                                  <i className="far fa-edit"></i>
                                </button>
                                {currentUser.role === 'admin' && (
                                  <button
                                    type="button"
                                    className="btn-del-staff"
                                    onClick={() => handleDeleteDoctor(d.id, d.name)}
                                    title="Retirar especialista"
                                  >
                                    <i className="far fa-trash-alt"></i>
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {adminTab === 'prescriptions' && (
                  <form onSubmit={handleEmitPrescription} className="admin-crud-box rx-form-box">
                    <div className="crud-box-header">
                      <h3>Emisión de Receta Médica Electrónica (Solo Personal Colegiado)</h3>
                      <span className="xss-protected-tag">
                        <i className="fas fa-signature"></i> Firma Digital CMP
                      </span>
                    </div>

                    <div className="form-row-2">
                      <div className="form-group">
                        <label>DNI / Documento del Paciente:</label>
                        <input
                          type="text"
                          required
                          maxLength="15"
                          placeholder="Ej. 74042894 (Autocompleta RENIEC)"
                          value={rxPatientDni}
                          onChange={(e) => handleRxDniLookup(e.target.value)}
                        />
                      </div>
                      <div className="form-group">
                        <label>Nombre Completo del Paciente:</label>
                        <input
                          type="text"
                          required
                          placeholder="Nombre del paciente"
                          value={rxPatientName}
                          onChange={(e) => validateSafeInput(e.target.value, setRxPatientName, 'Nombre Paciente')}
                        />
                      </div>
                    </div>

                    <div className="form-group">
                      <label>Diagnóstico Clínico (CIE-10):</label>
                      <input
                        type="text"
                        required
                        placeholder="Ej. J02.9 Faringitis aguda no especificada"
                        value={rxDiagnosis}
                        onChange={(e) => validateSafeInput(e.target.value, setRxDiagnosis, 'Diagnóstico')}
                      />
                    </div>

                    <div className="form-group">
                      <label>Prescripción Farmacológica (DCI, Concentración y Posología):</label>
                      <textarea
                        rows="3"
                        required
                        placeholder="Ej. 1. Paracetamol 500 mg tabletas — Tomar 1 tableta cada 8 horas por 3 días si T° > 38°C."
                        value={rxMedications}
                        onChange={(e) => validateSafeInput(e.target.value, setRxMedications, 'Medicamentos')}
                      />
                    </div>

                    <div className="form-group">
                      <label>Indicaciones Generales y Signos de Alarma:</label>
                      <textarea
                        rows="2"
                        required
                        placeholder="Ej. Reposo relativo, hidratación oral abundante. Acudir a urgencias si persiste fiebre > 72h."
                        value={rxIndications}
                        onChange={(e) => validateSafeInput(e.target.value, setRxIndications, 'Indicaciones')}
                      />
                    </div>

                    <button type="submit" className="btn-login-submit" disabled={savingRx}>
                      {savingRx ? 'Emitiendo Receta...' : 'Firmar y Emitir Receta Electrónica'}
                    </button>
                  </form>
                )}

                {adminTab === 'payments' && (
                  <div className="payments-audit-box">
                    <div className="crud-box-header">
                      <h3>Historial de Comprobantes Electrónicos Emitidos</h3>
                      <button type="button" className="btn-refresh-mini" onClick={fetchStaffAndPayments}>
                        <i className="fas fa-sync-alt"></i> Actualizar
                      </button>
                    </div>
                    {paymentsList.length === 0 ? (
                      <p className="empty-payments-msg">
                        Aún no se registran transacciones hoy. Al confirmar una reserva en el Directorio Médico aparecerá el comprobante aquí.
                      </p>
                    ) : (
                      <div className="payments-table-wrapper">
                        <table className="payments-audit-table">
                          <thead>
                            <tr>
                              <th>N° Comprobante</th>
                              <th>Paciente / Doc.</th>
                              <th>Especialista</th>
                              <th>Medio de Pago</th>
                              <th>Voucher</th>
                              <th>I.G.V.</th>
                              <th>Importe</th>
                              <th>Estado</th>
                            </tr>
                          </thead>
                          <tbody>
                            {paymentsList.map((p) => (
                              <tr key={p.id}>
                                <td><code>{p.transaction_id}</code></td>
                                <td>{p.patient_name} ({p.patient_dni})</td>
                                <td>{p.doctor_name}</td>
                                <td>
                                  {p.payment_method} {p.card_last4 ? `(••${p.card_last4})` : ''}
                                </td>
                                <td>
                                  {p.voucher_url ? (
                                    <a href={assetUrl(p.voucher_url)} target="_blank" rel="noreferrer" className="voucher-view-link">
                                      <i className="fas fa-image"></i> Ver Captura
                                    </a>
                                  ) : (
                                    <span style={{ color: '#94a3b8' }}>Automático</span>
                                  )}
                                </td>
                                <td>S/ {Number(p.igv).toFixed(2)}</td>
                                <td><strong>S/ {Number(p.total).toFixed(2)}</strong></td>
                                <td>
                                  <span className={p.status === 'FALLIDA' || p.status === 'RECHAZADO' ? 'status-failed-pill' : 'status-approved-pill'}>
                                    {p.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {adminTab === 'accounts' && currentUser.role === 'admin' && (
                  <form onSubmit={handleCreateStaffAccount} className="admin-crud-box">
                    <div className="crud-box-header">
                      <h3>Crear Acceso para Personal Médico o Administrativo</h3>
                    </div>
                    <div className="form-row-2">
                      <div className="form-group">
                        <label>Nombre Completo:</label>
                        <input
                          type="text"
                          required
                          placeholder="Ej. Dr. Carlos Ruiz"
                          value={staffAccName}
                          onChange={(e) => validateSafeInput(e.target.value, setStaffAccName, 'Nombre')}
                        />
                      </div>
                      <div className="form-group">
                        <label>Correo Institucional:</label>
                        <input
                          type="email"
                          required
                          placeholder="doctor@vitalis.pe"
                          value={staffAccEmail}
                          onChange={(e) => setStaffAccEmail(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="form-row-2">
                      <div className="form-group">
                        <label>Contraseña Temporal (mín. 6 caracteres):</label>
                        <input
                          type="password"
                          required
                          minLength="6"
                          placeholder="••••••••"
                          value={staffAccPass}
                          onChange={(e) => setStaffAccPass(e.target.value)}
                        />
                      </div>
                      <div className="form-group">
                        <label>Rol Institucional:</label>
                        <select value={staffAccRole} onChange={(e) => setStaffAccRole(e.target.value)} className="role-select">
                          <option value="doctor">Médico Especialista</option>
                          <option value="admin">Dirección Médica (Admin)</option>
                        </select>
                      </div>
                    </div>
                    <button type="submit" className="btn-login-submit" disabled={savingAcc}>
                      {savingAcc ? 'Creando acceso...' : 'Crear Cuenta Institucional'}
                    </button>
                  </form>
                )}
              </>
            ) : (
              <div className="patient-welcome-box">
                <h4>Panel del Paciente</h4>
                <p>
                  Tu sesión se encuentra activa. Puedes reservar teleconsultas desde el Directorio Médico, consultar tus citas y recetas electrónicas por DNI, reprogramar tus horarios en Mis Citas o realizar tu pre-triaje en la Sala de Consulta.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

export default Login;
