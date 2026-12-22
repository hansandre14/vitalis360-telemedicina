// src/pages/Login.jsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiUrl, assetUrl } from '../utils/api';
import { printMedicalPrescription } from '../utils/printDocument';
import { getAppointmentLifecycle } from '../utils/appointmentStatus';
import './Login.css';

const XSS_CHECK = /<\s*\/?\s*script|<|>|javascript:|onerror\s*=/i;
const ONLY_NAME_CHARS = /^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s-]*$/;
const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  '653170645702-8h39ld343f0g7a9sbvndlmmk1jo0lkl0.apps.googleusercontent.com';

function evaluatePasswordRules(pwd) {
  const s = String(pwd || '');
  return {
    minLen: s.length >= 8,
    hasUpper: /[A-Z]/.test(s),
    hasLower: /[a-z]/.test(s),
    hasNumber: /\d/.test(s),
    hasSymbol: /[^A-Za-z0-9]/.test(s)
  };
}

const Login = ({
  currentUser,
  onLoginSuccess,
  onLogout,
  serverStatus,
  onServerError,
  onServerOnline
}) => {
  const navigate = useNavigate();
  const googleBtnRef = useRef(null);
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register' | 'forgot'

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);

  // Recuperación de contraseña (OTP)
  const [forgotStep, setForgotStep] = useState(1); // 1: pedir código, 2: validar código y nueva clave
  const [resetCode, setResetCode] = useState('');
  const [issuedOtpPreview, setIssuedOtpPreview] = useState('');

  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [xssAlert, setXssAlert] = useState('');

  const [adminTab, setAdminTab] = useState('staff'); // Admin: 'staff' | 'payments' | 'accounts' ; Doctor: 'agenda' | 'prescriptions' | 'rx_history'
  const [doctorsList, setDoctorsList] = useState([]);
  const [paymentsList, setPaymentsList] = useState([]);
  const [staffAccountsList, setStaffAccountsList] = useState([]);
  const [doctorAgenda, setDoctorAgenda] = useState([]);
  const [agendaFilter, setAgendaFilter] = useState('active'); // 'active' | 'history'
  const [rxHistoryList, setRxHistoryList] = useState([]);
  const [adminMetrics, setAdminMetrics] = useState(null);
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [savingDoc, setSavingDoc] = useState(false);

  const [editingDocId, setEditingDocId] = useState(null);
  const [docName, setDocName] = useState('');
  const [docSpec, setDocSpec] = useState('Medicina General');
  const [docPrice, setDocPrice] = useState('');
  const [docCmp, setDocCmp] = useState('');

  // Emisión de Receta Electrónica (Médico CMP)
  const [rxPatientDni, setRxPatientDni] = useState('');
  const [rxPatientName, setRxPatientName] = useState('');
  const [rxDiagnosis, setRxDiagnosis] = useState('');
  const [rxMedications, setRxMedications] = useState('');
  const [rxIndications, setRxIndications] = useState('');
  const [savingRx, setSavingRx] = useState(false);
  const [lastIssuedRx, setLastIssuedRx] = useState(null);

  // Creación de Cuentas Institucionales (Solo Admin)
  const [staffAccName, setStaffAccName] = useState('');
  const [staffAccEmail, setStaffAccEmail] = useState('');
  const [staffAccPass, setStaffAccPass] = useState('');
  const [staffAccRole, setStaffAccRole] = useState('doctor');
  const [staffAccDoctorId, setStaffAccDoctorId] = useState('');
  const [savingAcc, setSavingAcc] = useState(false);

  const pwdRules = evaluatePasswordRules(password);
  const isStrongPwd =
    pwdRules.minLen && pwdRules.hasUpper && pwdRules.hasLower && pwdRules.hasNumber && pwdRules.hasSymbol;

  const activeAgendaItems = doctorAgenda.filter((a) => !getAppointmentLifecycle(a).isHistory);
  const historyAgendaItems = doctorAgenda.filter((a) => getAppointmentLifecycle(a).isHistory);
  const visibleAgendaItems = agendaFilter === 'active' ? activeAgendaItems : historyAgendaItems;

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

  const handlePersonNameChange = (rawVal) => {
    if (XSS_CHECK.test(rawVal)) {
      validateSafeInput(rawVal, setName, 'Nombre y Apellidos');
      return;
    }
    if (!ONLY_NAME_CHARS.test(rawVal)) {
      setErrorMsg('El nombre y apellido solo permiten letras y espacios (sin números ni símbolos).');
      const cleaned = rawVal.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s-]/g, '');
      setName(cleaned);
      return;
    }
    setErrorMsg('');
    setName(rawVal);
  };

  const fetchRoleWorkspace = useCallback(async () => {
    if (!currentUser) return;
    setLoadingStaff(true);
    const token = localStorage.getItem('vitalis_token');
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

    try {
      if (currentUser.role === 'admin') {
        const [docRes, payRes, metricsRes, accRes, aptRes, rxRes] = await Promise.all([
          fetch(apiUrl('/api/doctors')),
          fetch(apiUrl('/api/payments'), { headers: authHeaders }),
          fetch(apiUrl('/api/admin/metrics'), { headers: authHeaders }),
          fetch(apiUrl('/api/admin/users'), { headers: authHeaders }),
          fetch(apiUrl('/api/appointments'), { headers: authHeaders }),
          fetch(apiUrl('/api/prescriptions'), { headers: authHeaders })
        ]);
        if (docRes.ok) {
          const docData = await docRes.json();
          if (docData.doctors) setDoctorsList(docData.doctors);
        }
        if (payRes.ok) {
          const payData = await payRes.json();
          if (Array.isArray(payData)) setPaymentsList(payData);
        }
        if (metricsRes.ok) {
          const mData = await metricsRes.json();
          setAdminMetrics(mData);
        }
        if (accRes.ok) {
          const accData = await accRes.json();
          if (Array.isArray(accData)) setStaffAccountsList(accData);
        }
        if (aptRes.ok) {
          const aptData = await aptRes.json();
          if (Array.isArray(aptData)) setDoctorAgenda(aptData);
        }
        if (rxRes.ok) {
          const rxData = await rxRes.json();
          if (Array.isArray(rxData)) setRxHistoryList(rxData);
        }
      } else if (currentUser.role === 'doctor') {
        const [aptRes, rxRes] = await Promise.all([
          fetch(apiUrl('/api/appointments'), { headers: authHeaders }),
          fetch(apiUrl('/api/prescriptions'), { headers: authHeaders })
        ]);
        if (aptRes.ok) {
          const aptData = await aptRes.json();
          if (Array.isArray(aptData)) setDoctorAgenda(aptData);
        }
        if (rxRes.ok) {
          const rxData = await rxRes.json();
          if (Array.isArray(rxData)) setRxHistoryList(rxData);
        }
      }
      if (onServerOnline) onServerOnline();
    } catch {
      setErrorMsg('Estamos sincronizando la información del portal clínico. Intenta actualizar en unos instantes.');
      if (onServerError) onServerError();
    } finally {
      setLoadingStaff(false);
    }
  }, [currentUser, onServerError, onServerOnline]);

  useEffect(() => {
    if (currentUser?.role === 'admin') {
      setAdminTab('staff');
      fetchRoleWorkspace();
    } else if (currentUser?.role === 'doctor') {
      setAdminTab('agenda');
      fetchRoleWorkspace();
    }
  }, [currentUser, fetchRoleWorkspace]);

  const clearForm = () => {
    setName('');
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setResetCode('');
    setIssuedOtpPreview('');
    setForgotStep(1);
    setErrorMsg('');
    setSuccessMsg('');
    setXssAlert('');
  };

  const switchAuthMode = (mode) => {
    setAuthMode(mode);
    clearForm();
  };

  useEffect(() => {
    if (currentUser || authMode === 'forgot') return;
    let cancelled = false;

    const handleGoogleCredential = async (response) => {
      if (!response?.credential) return;
      setErrorMsg('');
      setAuthLoading(true);
      try {
        const res = await fetch(apiUrl('/api/auth/google'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credential: response.credential })
        });
        const data = await res.json();
        setAuthLoading(false);
        if (!res.ok) {
          setErrorMsg(data.error || 'No se pudo iniciar sesión con Google.');
          return;
        }
        localStorage.setItem('vitalis_token', data.token);
        localStorage.setItem('vitalis_user', JSON.stringify(data.user));
        clearForm();
        if (onServerOnline) onServerOnline();
        onLoginSuccess(data.user, data.token);
      } catch {
        setAuthLoading(false);
        setErrorMsg('No pudimos conectar con el servicio de Google en este momento.');
        if (onServerError) onServerError();
      }
    };

    const renderGoogleButton = () => {
      if (cancelled || !googleBtnRef.current || !window.google?.accounts?.id) return false;
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleGoogleCredential
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 340,
        text: authMode === 'register' ? 'signup_with' : 'signin_with',
        locale: 'es'
      });
      return true;
    };

    if (!renderGoogleButton()) {
      const timer = setInterval(() => {
        if (renderGoogleButton()) clearInterval(timer);
      }, 300);
      return () => {
        cancelled = true;
        clearInterval(timer);
      };
    }

    return () => {
      cancelled = true;
    };
  }, [currentUser, authMode, onLoginSuccess, onServerOnline, onServerError]);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setXssAlert('');

    if (XSS_CHECK.test(name) || XSS_CHECK.test(email)) {
      setXssAlert('🛡️ Protección de Seguridad: No se permiten etiquetas ni símbolos especiales en tus datos.');
      return;
    }

    if (authMode === 'forgot') {
      if (forgotStep === 1) {
        setAuthLoading(true);
        try {
          const res = await fetch(apiUrl('/api/auth/forgot-password'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email.trim() })
          });
          const data = await res.json();
          setAuthLoading(false);
          if (!res.ok) {
            setErrorMsg(data.error || 'No se pudo generar el código de recuperación.');
            return;
          }
          setIssuedOtpPreview(data.verificationCode || '');
          setSuccessMsg(
            data.message || 'Código de verificación generado. Ingrésalo abajo junto con tu nueva contraseña segura.'
          );
          setForgotStep(2);
        } catch {
          setAuthLoading(false);
          setErrorMsg('No pudimos conectar con el servidor en este momento.');
        }
        return;
      }

      if (!isStrongPwd) {
        setErrorMsg('La nueva contraseña debe cumplir con los 4 requisitos de seguridad.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Las contraseñas no coinciden.');
        return;
      }
      setAuthLoading(true);
      try {
        const res = await fetch(apiUrl('/api/auth/reset-password'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email.trim(),
            code: resetCode.trim(),
            newPassword: password
          })
        });
        const data = await res.json();
        setAuthLoading(false);
        if (!res.ok) {
          setErrorMsg(data.error || 'Código incorrecto o expirado.');
          return;
        }
        switchAuthMode('login');
        setSuccessMsg('Contraseña actualizada con éxito. Inicia sesión con tu nueva clave.');
      } catch {
        setAuthLoading(false);
        setErrorMsg('No se pudo actualizar la contraseña en este momento.');
      }
      return;
    }

    if (authMode === 'register') {
      if (!/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s-]+$/.test(name.trim()) || name.trim().length < 3) {
        setErrorMsg('Ingresa un nombre y apellido válido (solo letras y espacios, sin números ni símbolos).');
        return;
      }
      if (!isStrongPwd) {
        setErrorMsg('Tu contraseña debe tener mínimo 8 caracteres, una mayúscula, una minúscula, un número y un símbolo.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Las contraseñas ingresadas no coinciden.');
        return;
      }
    }

    setAuthLoading(true);
    const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
    const payload =
      authMode === 'register'
        ? { name: name.trim(), email: email.trim(), password }
        : { email: email.trim(), password };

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
      fetchRoleWorkspace();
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
        fetchRoleWorkspace();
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

  const handleEmitFromAppointment = (apt) => {
    const dniMatch = String(apt.patientName || '').match(/\d{8}/);
    const cleanName = String(apt.patientName || '').replace(/\(.*?\)/g, '').trim();
    setRxPatientDni(dniMatch ? dniMatch[0] : '');
    setRxPatientName(cleanName);
    setRxDiagnosis('');
    setRxMedications('');
    setRxIndications('');
    setLastIssuedRx(null);
    setAdminTab('prescriptions');
  };

  const handleMarkAppointmentCompleted = async (aptId) => {
    const token = localStorage.getItem('vitalis_token');
    try {
      const res = await fetch(apiUrl(`/api/appointments/${aptId}/complete`), {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        setDoctorAgenda((prev) =>
          prev.map((item) => (item.id === aptId ? { ...item, paymentStatus: 'ATENDIDA' } : item))
        );
        setSuccessMsg('Teleconsulta marcada como ATENDIDA correctamente.');
      }
    } catch {
      setErrorMsg('No se pudo actualizar el estado de la teleconsulta.');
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
      setLastIssuedRx(data);
      setSuccessMsg(
        `Receta Electrónica ${data.prescription_code} emitida para ${data.patient_name} (DNI: ${data.patient_dni}).`
      );
      setRxPatientDni('');
      setRxPatientName('');
      setRxDiagnosis('');
      setRxMedications('');
      setRxIndications('');
      fetchRoleWorkspace();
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
          role: staffAccRole,
          doctorId: staffAccRole === 'doctor' && staffAccDoctorId ? Number(staffAccDoctorId) : undefined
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
      setStaffAccDoctorId('');
      fetchRoleWorkspace();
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
            <h2>
              {authMode === 'register'
                ? 'Crear Cuenta de Paciente'
                : authMode === 'forgot'
                  ? 'Recuperar Contraseña'
                  : 'Iniciar Sesión'}
            </h2>
            <p>
              {authMode === 'register'
                ? 'Regístrate para agendar teleconsultas y consultar tus recetas médicas electrónicas.'
                : authMode === 'forgot'
                  ? 'Ingresa tu correo registrado para generar un código temporal de restablecimiento.'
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

            {successMsg && (
              <div className="alert-success">
                <i className="fas fa-check-circle"></i> {successMsg}
              </div>
            )}

            {authMode === 'forgot' && issuedOtpPreview && (
              <div className="otp-preview-box">
                <i className="fas fa-key"></i>
                <span>
                  Código temporal de verificación: <strong>{issuedOtpPreview}</strong>
                </span>
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="login-form" autoComplete="off">
              <input type="text" name="prevent_autofill" style={{ display: 'none' }} tabIndex={-1} autoComplete="off" />
              <input type="password" name="password_fake" style={{ display: 'none' }} tabIndex={-1} autoComplete="new-password" />

              {authMode === 'register' && (
                <div className="form-group">
                  <label>Nombre y Apellidos (Solo letras):</label>
                  <input
                    type="text"
                    required
                    autoComplete="off"
                    value={name}
                    onChange={(e) => handlePersonNameChange(e.target.value)}
                    placeholder="Ej. María Fernanda López"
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
                  disabled={authMode === 'forgot' && forgotStep === 2}
                  value={email}
                  onChange={(e) => validateSafeInput(e.target.value, setEmail, 'Correo Electrónico')}
                  placeholder="ejemplo@correo.com"
                />
              </div>

              {authMode === 'forgot' && forgotStep === 2 && (
                <div className="form-group">
                  <label>Código de Verificación (6 dígitos):</label>
                  <input
                    type="text"
                    required
                    maxLength="6"
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Ingresa el código de 6 dígitos"
                  />
                </div>
              )}

              {(authMode !== 'forgot' || forgotStep === 2) && (
                <div className="form-group">
                  <label>{authMode === 'forgot' ? 'Nueva Contraseña Segura:' : 'Contraseña:'}</label>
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
              )}

              {(authMode === 'register' || (authMode === 'forgot' && forgotStep === 2)) && (
                <>
                  <div className="password-rules-grid">
                    <span className={pwdRules.minLen ? 'ok' : ''}>
                      <i className={`fas ${pwdRules.minLen ? 'fa-check-circle' : 'fa-circle'}`}></i> Mín. 8 caracteres
                    </span>
                    <span className={pwdRules.hasUpper ? 'ok' : ''}>
                      <i className={`fas ${pwdRules.hasUpper ? 'fa-check-circle' : 'fa-circle'}`}></i> 1 Mayúscula
                    </span>
                    <span className={pwdRules.hasLower ? 'ok' : ''}>
                      <i className={`fas ${pwdRules.hasLower ? 'fa-check-circle' : 'fa-circle'}`}></i> 1 Minúscula
                    </span>
                    <span className={pwdRules.hasNumber ? 'ok' : ''}>
                      <i className={`fas ${pwdRules.hasNumber ? 'fa-check-circle' : 'fa-circle'}`}></i> 1 Número
                    </span>
                    <span className={pwdRules.hasSymbol ? 'ok' : ''}>
                      <i className={`fas ${pwdRules.hasSymbol ? 'fa-check-circle' : 'fa-circle'}`}></i> 1 Símbolo (@#$)
                    </span>
                  </div>

                  <div className="form-group">
                    <label>Confirmar Contraseña:</label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repite la contraseña"
                    />
                  </div>
                </>
              )}

              <button type="submit" className="btn-login-submit" disabled={authLoading}>
                {authLoading ? (
                  <>
                    <i className="fas fa-circle-notch fa-spin"></i> Procesando...
                  </>
                ) : authMode === 'register' ? (
                  'Crear mi Cuenta Segura'
                ) : authMode === 'forgot' ? (
                  forgotStep === 1 ? 'Enviar Código de Recuperación' : 'Restablecer Contraseña'
                ) : (
                  'Ingresar al Portal'
                )}
              </button>
            </form>

            {authMode !== 'forgot' && (
              <div className="google-auth-section">
                <div className="google-auth-divider">
                  <span>o continúa en 1 clic</span>
                </div>
                <div ref={googleBtnRef} className="google-btn-container"></div>
              </div>
            )}

            {authMode === 'login' && (
              <button type="button" className="btn-forgot-link" onClick={() => switchAuthMode('forgot')}>
                ¿Olvidaste tu contraseña? Recupérala aquí
              </button>
            )}

            <button
              type="button"
              className="btn-switch-mode"
              onClick={() => switchAuthMode(authMode === 'login' ? 'register' : 'login')}
            >
              {authMode === 'login'
                ? '¿Paciente nuevo? Regístrate aquí'
                : '¿Ya tienes una cuenta? Inicia sesión aquí'}
            </button>
          </div>
        ) : (
          <div className="login-card dashboard-card">
            <div className="dashboard-top-bar">
              <div>
                <span className="login-badge">
                  {currentUser.role === 'admin'
                    ? 'DIRECCIÓN MÉDICA • ADMINISTRADOR'
                    : currentUser.role === 'doctor'
                      ? 'CONSULTORIO MÉDICO • COLEGIADO CMP'
                      : 'PERFIL ACTIVO • PACIENTE'}
                </span>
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

            {/* PANEL EXCLUSIVO ADMINISTRADOR */}
            {currentUser.role === 'admin' ? (
              <>
                {adminMetrics && (
                  <div className="kpi-cards-grid">
                    <div className="kpi-card-item">
                      <span>INGRESOS APROBADOS</span>
                      <strong>S/ {Number(adminMetrics.totalRevenue || 0).toFixed(2)}</strong>
                    </div>
                    <div className="kpi-card-item">
                      <span>CITAS PROGRAMADAS</span>
                      <strong>{adminMetrics.totalAppointments}</strong>
                    </div>
                    <div className="kpi-card-item">
                      <span>STAFF MÉDICO</span>
                      <strong>{adminMetrics.totalDoctors}</strong>
                    </div>
                    <div className="kpi-card-item">
                      <span>RECETAS EMITIDAS</span>
                      <strong>{adminMetrics.totalPrescriptions}</strong>
                    </div>
                  </div>
                )}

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
                    className={`admin-tab-btn ${adminTab === 'payments' ? 'active' : ''}`}
                    onClick={() => setAdminTab('payments')}
                  >
                    <i className="fas fa-receipt"></i> Comprobantes y Pagos ({paymentsList.length})
                  </button>
                  <button
                    type="button"
                    className={`admin-tab-btn ${adminTab === 'accounts' ? 'active' : ''}`}
                    onClick={() => setAdminTab('accounts')}
                  >
                    <i className="fas fa-user-plus"></i> Accesos Institucionales
                  </button>
                  <button
                    type="button"
                    className={`admin-tab-btn ${adminTab === 'all_agenda' ? 'active' : ''}`}
                    onClick={() => setAdminTab('all_agenda')}
                  >
                    <i className="fas fa-calendar-alt"></i> Agenda Global ({doctorAgenda.length})
                  </button>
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
                          onClick={fetchRoleWorkspace}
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
                                <button
                                  type="button"
                                  className="btn-del-staff"
                                  onClick={() => handleDeleteDoctor(d.id, d.name)}
                                  title="Retirar especialista"
                                >
                                  <i className="far fa-trash-alt"></i>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {adminTab === 'payments' && (
                  <div className="payments-audit-box">
                    <div className="crud-box-header">
                      <h3>Historial de Comprobantes Electrónicos Emitidos</h3>
                      <button type="button" className="btn-refresh-mini" onClick={fetchRoleWorkspace}>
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

                {adminTab === 'all_agenda' && (
                  <div className="payments-audit-box">
                    <div className="crud-box-header">
                      <h3>Agenda Global y Recetas de toda la Clínica (Solo Administrador)</h3>
                      <button type="button" className="btn-refresh-mini" onClick={fetchRoleWorkspace}>
                        <i className="fas fa-sync-alt"></i> Actualizar
                      </button>
                    </div>
                    <div className="agenda-subtabs">
                      <button
                        type="button"
                        className={`agenda-subtab-btn ${agendaFilter === 'active' ? 'active' : ''}`}
                        onClick={() => setAgendaFilter('active')}
                      >
                        Próximas / Activas ({activeAgendaItems.length})
                      </button>
                      <button
                        type="button"
                        className={`agenda-subtab-btn ${agendaFilter === 'history' ? 'active' : ''}`}
                        onClick={() => setAgendaFilter('history')}
                      >
                        Historial: Atendidas y Vencidas ({historyAgendaItems.length})
                      </button>
                    </div>
                    {visibleAgendaItems.length === 0 ? (
                      <p className="empty-payments-msg">
                        {agendaFilter === 'active'
                          ? 'No hay citas próximas programadas en este momento.'
                          : 'Aún no hay citas atendidas o vencidas en el historial.'}
                      </p>
                    ) : (
                      <div className="doctor-agenda-list">
                        {visibleAgendaItems.map((apt) => {
                          const lifecycle = getAppointmentLifecycle(apt);
                          const pillClass =
                            lifecycle.code === 'ATENDIDA'
                              ? 'status-atendida-pill'
                              : lifecycle.code === 'VENCIDA'
                                ? 'status-expired-pill'
                                : 'status-approved-pill';
                          return (
                            <div key={apt.id} className="doctor-agenda-card">
                              <div className="agenda-info">
                                <strong>{apt.patientName}</strong>
                                <span>
                                  <i className="far fa-clock"></i> {apt.dateTime} • <strong>{apt.doctor?.name}</strong> ({apt.doctor?.specialty})
                                </span>
                                <small>Motivo: {apt.reason}</small>
                                {apt.clinicalHistory && <small>Antecedentes: {apt.clinicalHistory}</small>}
                              </div>
                              <span className={pillClass}>{lifecycle.label}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {adminTab === 'accounts' && (
                  <div className="admin-workspace">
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
                      {staffAccRole === 'doctor' && (
                        <div className="form-group">
                          <label>Vincular a Especialista del Directorio (para filtrar sus citas):</label>
                          <select
                            value={staffAccDoctorId}
                            onChange={(e) => setStaffAccDoctorId(e.target.value)}
                            className="role-select"
                          >
                            <option value="">-- Vincular automáticamente por nombre --</option>
                            {doctorsList.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name} ({d.specialty} • {d.cmp})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <button type="submit" className="btn-login-submit" disabled={savingAcc}>
                        {savingAcc ? 'Creando acceso...' : 'Crear Cuenta Institucional'}
                      </button>
                    </form>

                    <div className="staff-table-box">
                      <div className="crud-box-header">
                        <h3>Cuentas Institucionales Activas ({staffAccountsList.length})</h3>
                        <button type="button" className="btn-refresh-mini" onClick={fetchRoleWorkspace}>
                          <i className={`fas fa-sync-alt ${loadingStaff ? 'fa-spin' : ''}`}></i>
                        </button>
                      </div>
                      <div className="staff-mini-list">
                        {staffAccountsList.map((acc) => (
                          <div key={acc.id} className="staff-mini-item">
                            <div>
                              <strong>{acc.name}</strong>
                              <span>
                                {acc.email} • <strong>{acc.role === 'admin' ? 'ADMIN' : 'MÉDICO'}</strong>
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : currentUser.role === 'doctor' ? (
              /* PANEL EXCLUSIVO MÉDICO COLEGIADO */
              <>
                <div className="admin-panel-tabs">
                  <button
                    type="button"
                    className={`admin-tab-btn ${adminTab === 'agenda' ? 'active' : ''}`}
                    onClick={() => setAdminTab('agenda')}
                  >
                    <i className="fas fa-calendar-check"></i> Mi Agenda de Pacientes ({doctorAgenda.length})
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
                    className={`admin-tab-btn ${adminTab === 'rx_history' ? 'active' : ''}`}
                    onClick={() => setAdminTab('rx_history')}
                  >
                    <i className="fas fa-notes-medical"></i> Recetas Emitidas ({rxHistoryList.length})
                  </button>
                </div>

                {adminTab === 'agenda' && (
                  <div className="payments-audit-box">
                    <div className="crud-box-header">
                      <h3>Pacientes Agendados para Teleconsulta</h3>
                      <button type="button" className="btn-refresh-mini" onClick={fetchRoleWorkspace}>
                        <i className="fas fa-sync-alt"></i> Actualizar
                      </button>
                    </div>
                    <div className="agenda-subtabs">
                      <button
                        type="button"
                        className={`agenda-subtab-btn ${agendaFilter === 'active' ? 'active' : ''}`}
                        onClick={() => setAgendaFilter('active')}
                      >
                        Próximas / Activas ({activeAgendaItems.length})
                      </button>
                      <button
                        type="button"
                        className={`agenda-subtab-btn ${agendaFilter === 'history' ? 'active' : ''}`}
                        onClick={() => setAgendaFilter('history')}
                      >
                        Historial: Atendidas y Vencidas ({historyAgendaItems.length})
                      </button>
                    </div>
                    {visibleAgendaItems.length === 0 ? (
                      <p className="empty-payments-msg">
                        {agendaFilter === 'active'
                          ? 'No tienes teleconsultas próximas en este momento.'
                          : 'Aún no tienes teleconsultas atendidas o vencidas en el historial.'}
                      </p>
                    ) : (
                      <div className="doctor-agenda-list">
                        {visibleAgendaItems.map((apt) => {
                          const lifecycle = getAppointmentLifecycle(apt);
                          return (
                            <div key={apt.id} className="doctor-agenda-card">
                              <div className="agenda-info">
                                <strong>{apt.patientName}</strong>
                                <span>
                                  <i className="far fa-clock"></i> {apt.dateTime} • <strong>{apt.doctor?.name}</strong>
                                </span>
                                <small>Motivo: {apt.reason}</small>
                                {apt.clinicalHistory && (
                                  <small><strong>Antecedentes:</strong> {apt.clinicalHistory}</small>
                                )}
                              </div>
                              <div className="agenda-actions">
                                <button
                                  type="button"
                                  className="btn-agenda-chat"
                                  onClick={() => navigate('/chat', { state: { activeDoctor: apt.doctor, activeAppointment: apt, fromAgenda: true } })}
                                >
                                  <i className="fas fa-comments"></i>{' '}
                                  {lifecycle.code === 'ATENDIDA' ? 'Ver Historial' : 'Atender en Sala'}
                                </button>
                                <button
                                  type="button"
                                  className="btn-agenda-rx"
                                  onClick={() => handleEmitFromAppointment(apt)}
                                >
                                  <i className="fas fa-file-medical"></i> Emitir Receta
                                </button>
                                {lifecycle.code === 'ATENDIDA' ? (
                                  <span className="status-atendida-pill">
                                    <i className="fas fa-check-circle"></i> ATENDIDA
                                  </span>
                                ) : (
                                  <>
                                    {lifecycle.code === 'VENCIDA' && (
                                      <span className="status-expired-pill">VENCIDA / NO ASISTIÓ</span>
                                    )}
                                    <button
                                      type="button"
                                      className="btn-agenda-done"
                                      onClick={() => handleMarkAppointmentCompleted(apt.id)}
                                    >
                                      <i className="fas fa-check"></i> Marcar Atendida
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {adminTab === 'prescriptions' && (
                  <div className="admin-crud-box rx-form-box">
                    <form onSubmit={handleEmitPrescription}>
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

                    {lastIssuedRx && (
                      <div id="printable-rx-sheet" className="rx-issued-preview printable-document">
                        <div className="rx-preview-head">
                          <div>
                            <strong>VITALIS 360 — RECETA MÉDICA ELECTRÓNICA</strong>
                            <div className="rx-code-sub">Código Oficial: <code>{lastIssuedRx.prescription_code}</code></div>
                          </div>
                          <button type="button" className="btn-refresh-mini no-print" onClick={() => printMedicalPrescription(lastIssuedRx)}>
                            <i className="fas fa-print"></i> Imprimir / Guardar PDF
                          </button>
                        </div>
                        <div className="rx-print-body">
                          <p><strong>Paciente:</strong> {lastIssuedRx.patient_name} &nbsp;|&nbsp; <strong>Doc.:</strong> {lastIssuedRx.patient_dni}</p>
                          <p><strong>Diagnóstico (CIE-10):</strong> {lastIssuedRx.diagnosis}</p>
                          <p><strong>Prescripción (Rp):</strong> {lastIssuedRx.medications}</p>
                          <p><strong>Indicaciones:</strong> {lastIssuedRx.indications}</p>
                          <p className="rx-print-sign">
                            Firmado digitalmente por: <strong>{lastIssuedRx.doctor_name}</strong> ({lastIssuedRx.doctor_cmp}) — {lastIssuedRx.specialty}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {adminTab === 'rx_history' && (
                  <div className="payments-audit-box">
                    <div className="crud-box-header">
                      <h3>Historial de Recetas Médicas Emitidas</h3>
                      <button type="button" className="btn-refresh-mini" onClick={fetchRoleWorkspace}>
                        <i className="fas fa-sync-alt"></i> Actualizar
                      </button>
                    </div>
                    {rxHistoryList.length === 0 ? (
                      <p className="empty-payments-msg">Aún no se han emitido recetas médicas electrónicas.</p>
                    ) : (
                      <div className="rx-history-list">
                        {rxHistoryList.map((rx) => (
                          <div key={rx.id} className="doctor-agenda-card">
                            <div className="agenda-info">
                              <strong>
                                <code>{rx.prescription_code}</code> — {rx.patient_name} (DNI: {rx.patient_dni})
                              </strong>
                              <span>Diagnóstico: {rx.diagnosis}</span>
                              <small>Rp: {rx.medications}</small>
                            </div>
                            <button
                              type="button"
                              className="btn-refresh-mini"
                              onClick={() => printMedicalPrescription(rx)}
                            >
                              <i className="fas fa-print"></i> PDF
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="patient-welcome-box">
                <h4>Panel del Paciente</h4>
                <p>
                  Tu sesión se encuentra activa. Puedes reservar teleconsultas desde el Directorio Médico, consultar tus citas y recetas electrónicas por DNI, reprogramar tus horarios en Mis Citas o ingresar a tu Sala de Teleconsulta una vez confirmada tu reserva.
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
