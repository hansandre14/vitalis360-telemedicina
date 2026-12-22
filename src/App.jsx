// src/App.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { BrowserRouter as Router, Routes, Route, NavLink, Link, useNavigate } from 'react-router-dom';
import './App.css';
import { getRequestHeaders } from './utils/session';
import { apiUrl } from './utils/api';
import { getAppointmentLifecycle } from './utils/appointmentStatus';
import Landing from './pages/Landing';
import DoctorDirectory from './pages/DoctorDirectory';
import Chat from './pages/Chat';
import Login from './pages/Login';

function formatNavbarUser(user) {
  if (!user) return 'Mi Cuenta';
  const parts = String(user.name || '').trim().split(/\s+/).filter(Boolean);
  const shortName = /^(dr\.?|dra\.?)$/i.test(parts[0] || '') && parts[1]
    ? `${parts[0]} ${parts[1]}`
    : (parts[0] || 'Usuario');
  const roleLabel =
    user.role === 'admin' ? 'Admin' : user.role === 'doctor' ? 'CMP' : 'Paciente';
  return `${shortName} (${roleLabel})`;
}

const Navbar = ({
  appointmentsCount,
  onOpenDrawer,
  onOpenInfoSidebar,
  currentUser,
  serverStatus,
  onRetryConnection
}) => {
  const isClinicalStaff = Boolean(currentUser && (currentUser.role === 'admin' || currentUser.role === 'doctor'));
  return (
  <header className="navbar-wrapper no-print">
    <nav className="navbar">
      <div className="navbar-left-group">
        <button
          type="button"
          className="btn-hamburger-info"
          onClick={onOpenInfoSidebar}
          title="Información Institucional VITALIS 360"
        >
          <i className="fas fa-list-ul"></i>
        </button>
        <Link to="/" className="logo-container">
          <div className="logo-badge"><i className="fas fa-heartbeat"></i></div>
          <div className="logo-brand">
            <span className="logo-text">VITALIS<span>360</span></span>
            <span className="logo-tag">Clínica Digital & Telemedicina</span>
          </div>
        </Link>
      </div>

      <div className="nav-pill-container">
        <NavLink to="/" end className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <i className="fas fa-layer-group"></i><span>Inicio</span>
        </NavLink>
        <NavLink to="/directorio" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <i className="fas fa-user-md"></i><span>Directorio Médico</span>
        </NavLink>
        <NavLink to="/chat" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <span className="live-dot"></span><i className="fas fa-comment-medical"></i><span>Sala de Consulta</span>
        </NavLink>
      </div>

      <div className="nav-actions">
        <button
          type="button"
          className={`server-status-pill ${serverStatus}`}
          onClick={onRetryConnection}
          title="Estado de la Central Médica Digital (Clic para actualizar)"
        >
          <span className="status-indicator-dot"></span>
          <span>
            {serverStatus === 'online' && 'Central Médica Activa'}
            {serverStatus === 'checking' && 'Sincronizando agenda...'}
            {serverStatus === 'offline' && 'Sincronizando servicio...'}
          </span>
        </button>

        {!isClinicalStaff && (
          <button type="button" className="btn-appointments-drawer" onClick={onOpenDrawer}>
            <i className="far fa-calendar-check"></i><span>Mis Citas</span>
            <span className="nav-badge">{appointmentsCount}</span>
          </button>
        )}
        <Link to="/login" className="nav-cta">
          <i className="fas fa-user-shield"></i>
          <span>{formatNavbarUser(currentUser)}</span>
        </Link>
      </div>
    </nav>
  </header>
  );
};

const ServiceSyncBanner = ({ serverStatus, isChecking, onRetry }) => {
  if (serverStatus !== 'offline') return null;

  return (
    <div className="global-sync-banner" role="status">
      <div className="sync-banner-inner">
        <div className="sync-banner-left">
          <span className="sync-pulse-icon">
            <i className="fas fa-stethoscope"></i>
          </span>
          <div>
            <strong>Estamos sincronizando la disponibilidad de nuestros consultorios digitales</strong>
            <p>
              Nuestra plataforma está actualizando la agenda médica en tiempo real. Si necesitas asistencia inmediata, comunícate con nuestra Central de Atención al Paciente 24/7 al <strong>+(51) 984 127 284</strong>.
            </p>
          </div>
        </div>
        <button
          type="button"
          className="btn-retry-sync"
          onClick={onRetry}
          disabled={isChecking}
        >
          <i className={`fas fa-sync-alt ${isChecking ? 'fa-spin' : ''}`}></i>
          <span>{isChecking ? 'Actualizando...' : 'Actualizar disponibilidad'}</span>
        </button>
      </div>
    </div>
  );
};

const InfoSidebar = ({ isOpen, onClose }) => {
  const [downloaded, setDownloaded] = useState(false);
  if (!isOpen) return null;

  return (
    <div className="sidebar-left-overlay" onClick={onClose}>
      <aside className="sidebar-left-panel" onClick={(e) => e.stopPropagation()}>
        <button className="sidebar-close-btn" onClick={onClose}>✕</button>
        <div className="sidebar-left-content">
          <h2 className="sidebar-sig-title">RED CLÍNICA VITALIS 360</h2>
          <div className="sidebar-short-line"></div>
          <p className="sidebar-justified-text">
            <strong>VITALIS 360</strong> es nuestra plataforma integral de salud digital que conecta pacientes con médicos especialistas colegiados, validación de identidad RENIEC, pasarela de pagos certificada y orientación médica asistida por Inteligencia Artificial.
          </p>
          <p className="sidebar-brochure-row">
            <em>Descargar : </em>
            <a
              href="#brochure"
              onClick={(e) => {
                e.preventDefault();
                setDownloaded(true);
                setTimeout(() => setDownloaded(false), 3000);
              }}
              className="brochure-link"
            >
              GUÍA DE ATENCIÓN AL PACIENTE
            </a>
          </p>
          {downloaded && (
            <div className="brochure-toast">
              <i className="fas fa-check-circle"></i> Descargando Guia_Paciente_Vitalis_2026.pdf...
            </div>
          )}
          <div className="sidebar-extra-meta">
            <div className="meta-item">
              <span>COBERTURA MÉDICA</span>
              <strong>Atención Nacional 24/7 • Convenios EPS</strong>
            </div>
            <div className="meta-item">
              <span>PRIVACIDAD Y SEGURIDAD</span>
              <strong>Historia Clínica Confidencial Protegida</strong>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};

const AppointmentsDrawer = ({
  isOpen,
  onClose,
  appointments,
  loadingAppointments,
  serverStatus,
  onRetryLoad,
  onCancelAppointment,
  onRescheduleAppointment
}) => {
  const navigate = useNavigate();
  const [editingAptId, setEditingAptId] = useState(null);
  const [newDateTime, setNewDateTime] = useState('');
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [drawerFeedback, setDrawerFeedback] = useState(null);
  const [drawerTab, setDrawerTab] = useState('active'); // 'active' | 'history'

  if (!isOpen) return null;

  const activeList = appointments.filter((a) => !getAppointmentLifecycle(a).isHistory);
  const historyList = appointments.filter((a) => getAppointmentLifecycle(a).isHistory);
  const visibleList = drawerTab === 'active' ? activeList : historyList;

  const minDateTime = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);

  const startReschedule = (apt) => {
    setEditingAptId(apt.id);
    setNewDateTime(apt.dateTime ? apt.dateTime.replace(' ', 'T').slice(0, 16) : minDateTime);
    setDrawerFeedback(null);
  };

  const confirmReschedule = async (apt) => {
    if (!newDateTime.trim()) return;
    if (/<|>|script/i.test(newDateTime)) {
      setDrawerFeedback({ type: 'error', text: 'Seleccione una fecha y hora válidas.' });
      return;
    }
    setActionLoadingId(apt.id);
    const formatted = newDateTime.replace('T', ' ');
    const ok = await onRescheduleAppointment(apt, formatted);
    setActionLoadingId(null);
    if (ok) {
      setEditingAptId(null);
      setDrawerFeedback({ type: 'success', text: 'El horario de tu teleconsulta fue actualizado con éxito.' });
      setTimeout(() => setDrawerFeedback(null), 3500);
    } else {
      setDrawerFeedback({ type: 'error', text: 'Estamos sincronizando el sistema. Intenta nuevamente en unos segundos.' });
    }
  };

  const handleDeleteClick = async (id) => {
    setActionLoadingId(id);
    const ok = await onCancelAppointment(id);
    setActionLoadingId(null);
    if (ok) {
      setDrawerFeedback({ type: 'success', text: 'Tu teleconsulta ha sido cancelada correctamente.' });
      setTimeout(() => setDrawerFeedback(null), 3500);
    } else {
      setDrawerFeedback({ type: 'error', text: 'No pudimos procesar la solicitud en este instante. Intenta de nuevo.' });
    }
  };

  return (
    <div className="drawer-overlay" onClick={onClose}>
      <aside className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <span className="drawer-subtitle">AGENDA DIGITAL DEL PACIENTE</span>
            <h3>Mis Teleconsultas ({appointments.length})</h3>
          </div>
          <button className="drawer-close" onClick={onClose}><i className="fas fa-times"></i></button>
        </div>

        <div className="drawer-body">
          {drawerFeedback && (
            <div className={`drawer-alert ${drawerFeedback.type}`}>
              <i className={`fas ${drawerFeedback.type === 'success' ? 'fa-check-circle' : 'fa-info-circle'}`}></i>
              <span>{drawerFeedback.text}</span>
            </div>
          )}

          {loadingAppointments ? (
            <div className="appointments-list">
              {[1, 2].map((n) => (
                <div key={n} className="apt-card skeleton-card">
                  <div className="skeleton-row">
                    <div className="skeleton-avatar"></div>
                    <div className="skeleton-lines">
                      <div className="skeleton-line w-70"></div>
                      <div className="skeleton-line w-40"></div>
                    </div>
                  </div>
                  <div className="skeleton-line w-90"></div>
                  <div className="skeleton-line w-60"></div>
                </div>
              ))}
              <p className="loading-caption">
                <i className="fas fa-circle-notch fa-spin"></i> Consultando tu agenda médica...
              </p>
            </div>
          ) : serverStatus === 'offline' ? (
            <div className="drawer-empty offline-box">
              <div className="empty-icon syncing"><i className="fas fa-heartbeat"></i></div>
              <h4>Sincronizando tu agenda médica</h4>
              <p>
                Estamos actualizando la conexión con nuestra central de citas para mostrarte tus teleconsultas programadas.
              </p>
              <button type="button" className="btn-drawer-action" onClick={onRetryLoad}>
                <i className="fas fa-sync-alt"></i> Actualizar mis citas
              </button>
            </div>
          ) : appointments.length === 0 ? (
            <div className="drawer-empty">
              <div className="empty-icon"><i className="far fa-calendar-plus"></i></div>
              <h4>Sin citas programadas</h4>
              <p>Explora nuestro directorio de especialistas y agenda tu primera teleconsulta en línea.</p>
              <Link to="/directorio" className="btn-drawer-action" onClick={onClose}>
                Explorar Especialistas
              </Link>
            </div>
          ) : (
            <>
              <div className="drawer-subtabs">
                <button
                  type="button"
                  className={`drawer-subtab-btn ${drawerTab === 'active' ? 'active' : ''}`}
                  onClick={() => setDrawerTab('active')}
                >
                  Próximas ({activeList.length})
                </button>
                <button
                  type="button"
                  className={`drawer-subtab-btn ${drawerTab === 'history' ? 'active' : ''}`}
                  onClick={() => setDrawerTab('history')}
                >
                  Historial ({historyList.length})
                </button>
              </div>
              {visibleList.length === 0 ? (
                <p className="loading-caption">
                  {drawerTab === 'active'
                    ? 'No tienes teleconsultas próximas programadas.'
                    : 'Aún no tienes teleconsultas atendidas o vencidas.'}
                </p>
              ) : (
                <div className="appointments-list">
                  {visibleList.map((apt) => {
                    const doc = apt.doctor || {
                      name: 'Especialista Vitalis',
                      specialty: 'Medicina General',
                      price: apt.amount || 60,
                      avatar: 'https://randomuser.me/api/portraits/women/44.jpg'
                    };
                    const isProcessing = actionLoadingId === apt.id;
                    const lifecycle = getAppointmentLifecycle(apt);
                    const pillClass =
                      lifecycle.code === 'ATENDIDA'
                        ? 'paid-pill-mini done'
                        : lifecycle.code === 'VENCIDA'
                          ? 'paid-pill-mini expired'
                          : 'paid-pill-mini';

                    return (
                      <div key={apt.id} className="apt-card">
                        <div className="apt-card-top">
                          <img src={doc.avatar} alt={doc.name} />
                          <div>
                            <h4>{doc.name}</h4>
                            <span>{doc.specialty}</span>
                          </div>
                          <strong className="apt-price">S/ {Number(apt.amount || doc.price || 60).toFixed(2)}</strong>
                        </div>

                        <div className="apt-details">
                          <div><i className="far fa-user"></i> <span>{apt.patientName}</span></div>
                          <div><i className="far fa-clock"></i> <span>{apt.dateTime}</span></div>
                          {apt.paymentMethod && (
                            <div>
                              <i className="fas fa-credit-card"></i>
                              <span>Medio de pago: <strong>{apt.paymentMethod}</strong></span>
                              <span className={pillClass}>{lifecycle.label}</span>
                            </div>
                          )}
                          {apt.transactionId && (
                            <div className="apt-txn-row">
                              <i className="fas fa-receipt"></i>
                              <span>Comprobante: <code>{apt.transactionId}</code></span>
                            </div>
                          )}
                        </div>

                        {editingAptId === apt.id ? (
                          <div className="reschedule-inline-box">
                            <label>Selecciona tu nuevo horario de atención:</label>
                            <input
                              type="datetime-local"
                              min={minDateTime}
                              value={newDateTime}
                              onChange={(e) => setNewDateTime(e.target.value)}
                            />
                            <div className="reschedule-inline-actions">
                              <button
                                type="button"
                                className="btn-inline-cancel"
                                onClick={() => setEditingAptId(null)}
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                className="btn-inline-save"
                                onClick={() => confirmReschedule(apt)}
                                disabled={isProcessing}
                              >
                                {isProcessing ? 'Actualizando...' : 'Confirmar Horario'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="apt-actions">
                            <button
                              className="btn-apt-chat"
                              onClick={() => {
                                onClose();
                                navigate('/chat', { state: { activeDoctor: doc, activeAppointment: apt } });
                              }}
                            >
                              <i className="fas fa-comments"></i>{' '}
                              {lifecycle.code === 'ATENDIDA' ? 'Ver Historial' : 'Ingresar a Consulta'}
                            </button>
                            <button
                              className="btn-apt-edit"
                              onClick={() => startReschedule(apt)}
                              disabled={isProcessing}
                              title="Reprogramar fecha y hora"
                            >
                              <i className="far fa-edit"></i>
                            </button>
                            <button
                              className="btn-apt-cancel"
                              onClick={() => handleDeleteClick(apt.id)}
                              disabled={isProcessing}
                              title="Cancelar teleconsulta"
                            >
                              {isProcessing ? <i className="fas fa-spinner fa-spin"></i> : <i className="far fa-trash-alt"></i>}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
};

function App() {
  const [appointments, setAppointments] = useState([]);
  const [loadingAppointments, setLoadingAppointments] = useState(true);
  const [serverStatus, setServerStatus] = useState('checking'); // 'checking' | 'online' | 'offline'
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isInfoSidebarOpen, setIsInfoSidebarOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = localStorage.getItem('vitalis_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const checkServerHealth = useCallback(async () => {
    setServerStatus((prev) => (prev === 'offline' ? 'checking' : prev));
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(apiUrl('/api/health'), { signal: controller.signal });
      clearTimeout(timeoutId);
      if (res.ok) {
        setServerStatus('online');
        return true;
      } else {
        setServerStatus('offline');
        return false;
      }
    } catch {
      setServerStatus('offline');
      return false;
    }
  }, []);

  const loadAppointments = useCallback(async () => {
    setLoadingAppointments(true);
    try {
      const res = await fetch(apiUrl('/api/appointments'), {
        headers: getRequestHeaders()
      });
      if (!res.ok) throw new Error('Servicio en sincronización');
      const data = await res.json();
      if (Array.isArray(data)) setAppointments(data);
      setServerStatus('online');
    } catch {
      setServerStatus('offline');
    } finally {
      setLoadingAppointments(false);
    }
  }, []);

  useEffect(() => {
    loadAppointments();
    const interval = setInterval(() => {
      checkServerHealth();
    }, 8000);
    return () => clearInterval(interval);
  }, [loadAppointments, checkServerHealth]);

  const handleRetryConnection = async () => {
    setServerStatus('checking');
    const online = await checkServerHealth();
    if (online) {
      await loadAppointments();
    }
  };

  const handleAddAppointment = async (savedApt) => {
    if (savedApt && savedApt.id) {
      setAppointments((prev) => [savedApt, ...prev]);
      setServerStatus('online');
      return savedApt;
    }
    const response = await fetch(apiUrl('/api/appointments'), {
      method: 'POST',
      headers: getRequestHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(savedApt)
    });
    if (response.ok) {
      const created = await response.json();
      setAppointments((prev) => [created, ...prev]);
      setServerStatus('online');
      return created;
    }
    throw new Error('No se pudo registrar la cita');
  };

  const handleRescheduleAppointment = async (apt, newDate) => {
    try {
      const response = await fetch(apiUrl(`/api/appointments/${apt.id}`), {
        method: 'PUT',
        headers: getRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ dateTime: newDate })
      });
      if (response.ok) {
        const updated = await response.json();
        setAppointments((prev) =>
          prev.map((item) =>
            item.id === apt.id
              ? {
                  ...item,
                  ...updated,
                  doctor: updated.doctor || item.doctor
                }
              : item
          )
        );
        setServerStatus('online');
        return true;
      }
      return false;
    } catch {
      setServerStatus('offline');
      return false;
    }
  };

  const handleCancelAppointment = async (id) => {
    try {
      const response = await fetch(apiUrl(`/api/appointments/${id}`), {
        method: 'DELETE',
        headers: getRequestHeaders()
      });
      if (response.ok) {
        setAppointments((prev) => prev.filter((item) => item.id !== id));
        setServerStatus('online');
        return true;
      }
      return false;
    } catch {
      setServerStatus('offline');
      return false;
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('vitalis_token');
    localStorage.removeItem('vitalis_user');
    setCurrentUser(null);
    setTimeout(() => loadAppointments(), 100);
  };

  return (
    <Router>
      <ServiceSyncBanner
        serverStatus={serverStatus}
        isChecking={serverStatus === 'checking'}
        onRetry={handleRetryConnection}
      />
      <Navbar
        appointmentsCount={appointments.length}
        onOpenDrawer={() => setIsDrawerOpen(true)}
        onOpenInfoSidebar={() => setIsInfoSidebarOpen(true)}
        currentUser={currentUser}
        serverStatus={serverStatus}
        onRetryConnection={handleRetryConnection}
      />
      <InfoSidebar isOpen={isInfoSidebarOpen} onClose={() => setIsInfoSidebarOpen(false)} />
      <AppointmentsDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        appointments={appointments}
        loadingAppointments={loadingAppointments}
        serverStatus={serverStatus}
        onRetryLoad={handleRetryConnection}
        onCancelAppointment={handleCancelAppointment}
        onRescheduleAppointment={handleRescheduleAppointment}
      />
      <main className="main-content">
        <Routes>
          <Route
            path="/"
            element={
              <Landing
                serverStatus={serverStatus}
                onServerError={() => setServerStatus('offline')}
                onServerOnline={() => setServerStatus('online')}
              />
            }
          />
          <Route
            path="/directorio"
            element={
              <DoctorDirectory
                currentUser={currentUser}
                onAddAppointment={handleAddAppointment}
                onOpenDrawer={() => setIsDrawerOpen(true)}
                serverStatus={serverStatus}
                onServerError={() => setServerStatus('offline')}
                onServerOnline={() => setServerStatus('online')}
              />
            }
          />
          <Route
            path="/chat"
            element={
              <Chat
                appointments={appointments}
                currentUser={currentUser}
                serverStatus={serverStatus}
                onServerError={() => setServerStatus('offline')}
                onServerOnline={() => setServerStatus('online')}
              />
            }
          />
          <Route
            path="/login"
            element={
              <Login
                currentUser={currentUser}
                onLoginSuccess={(u) => {
                  setCurrentUser(u);
                  setTimeout(() => loadAppointments(), 100);
                }}
                onLogout={handleLogout}
                serverStatus={serverStatus}
                onServerError={() => setServerStatus('offline')}
                onServerOnline={() => setServerStatus('online')}
              />
            }
          />
        </Routes>
      </main>
      <footer className="site-footer no-print">
        <div className="site-footer-inner">
          <div className="footer-brand-col">
            <strong>VITALIS 360 • Clínica Digital &amp; Telemedicina</strong>
            <p>
              Atención médica especializada con médicos colegiados CMP, validación de identidad RENIEC y protección de datos personales (Ley N° 29733).
            </p>
          </div>
          <div className="footer-links-col">
            <Link to="/">Inicio</Link>
            <Link to="/directorio">Directorio Médico</Link>
            <Link to="/chat">Sala de Consulta</Link>
            <Link to="/login">Mi Cuenta</Link>
          </div>
          <div className="footer-contact-col">
            <span><i className="fas fa-headset"></i> Central 24/7: +(51) 984 127 284</span>
            <span><i className="fas fa-lock"></i> Conexión Cifrada HTTPS • Pagos Verificados</span>
          </div>
        </div>
      </footer>
    </Router>
  );
}

export default App;
