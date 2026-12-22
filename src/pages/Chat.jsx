// src/pages/Chat.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { getRequestHeaders, getClientSessionId, resetChatSessionId } from '../utils/session';
import { apiUrl } from '../utils/api';
import './Chat.css';

const XSS_CHAT_REGEX = /<\s*\/?\s*script|<|>|javascript:/i;

const DEFAULT_GUARD_DOC = {
  id: 1,
  name: 'Dra. Elena Vargas',
  specialty: 'Medicina General',
  cmp: 'CMP 064821',
  avatar: 'https://randomuser.me/api/portraits/women/44.jpg'
};

const renderFormattedMedicalText = (rawText) => {
  const lines = String(rawText || '').split('\n');
  return lines.map((line, idx) => {
    if (!line.trim()) return <br key={idx} />;
    const parts = line.split(/(\*\*.*?\*\*)/g);
    return (
      <p key={idx} style={{ margin: '0 0 6px 0' }}>
        {parts.map((part, i) =>
          part.startsWith('**') && part.endsWith('**') ? (
            <strong key={i}>{part.slice(2, -2)}</strong>
          ) : (
            part
          )
        )}
      </p>
    );
  });
};

const Chat = ({
  appointments = [],
  currentUser = null,
  serverStatus,
  onServerError,
  onServerOnline
}) => {
  const location = useLocation();
  const [selectedDoc, setSelectedDoc] = useState(location.state?.activeDoctor || null);
  const [sessionId, setSessionId] = useState(() => getClientSessionId());
  const [messages, setMessages] = useState([]);
  const [loadingChat, setLoadingChat] = useState(true);
  const [chatNotice, setChatNotice] = useState('');
  const [inputValue, setInputValue] = useState('');
  const [isTyping, setIsTyping] = useState(false);

  // Validación por DNI para pacientes que pagaron en otro dispositivo o navegador
  const [dniInput, setDniInput] = useState('');
  const [verifyingDni, setVerifyingDni] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [verifiedDni, setVerifiedDni] = useState('');
  const [verifiedAppointment, setVerifiedAppointment] = useState(null);

  const messagesEndRef = useRef(null);

  const isStaff = Boolean(currentUser && (currentUser.role === 'admin' || currentUser.role === 'doctor'));
  const staffOpenedFromAgenda = Boolean(location.state?.fromAgenda || location.state?.activeDoctor);
  const hasPaidAppointment = appointments.length > 0 || Boolean(verifiedAppointment);
  const hasAccess = isStaff ? staffOpenedFromAgenda : hasPaidAppointment;

  const activeAppointment =
    verifiedAppointment ||
    appointments.find((a) => selectedDoc && a.doctor?.id === selectedDoc.id) ||
    appointments[0] ||
    null;

  useEffect(() => {
    if (location.state?.activeDoctor) {
      setSelectedDoc(location.state.activeDoctor);
      return;
    }
    if (!selectedDoc && appointments.length > 0 && appointments[0].doctor) {
      setSelectedDoc(appointments[0].doctor);
    }
  }, [location.state, appointments, selectedDoc]);

  const quickPrompts = [
    'Tengo fiebre de 38.5°C y dolor de garganta desde ayer',
    'Tengo dolor de cabeza frecuente y mareos',
    'Presento acidez estomacal y gastritis',
    'Deseo orientarme sobre mis exámenes de laboratorio'
  ];

  const loadDoctorAndHistory = useCallback(async () => {
    if (!hasAccess) {
      setLoadingChat(false);
      return;
    }
    setLoadingChat(true);
    setChatNotice('');

    try {
      let targetDoc = selectedDoc;
      if (!targetDoc && appointments.length > 0 && appointments[0].doctor) {
        targetDoc = appointments[0].doctor;
        setSelectedDoc(targetDoc);
      }
      if (!targetDoc) {
        const docRes = await fetch(apiUrl('/api/doctors/1'));
        if (!docRes.ok) throw new Error('Sincronizando consultorio');
        targetDoc = await docRes.json();
        setSelectedDoc(targetDoc);
      }

      const msgRes = await fetch(apiUrl(`/api/messages?doctorId=${targetDoc.id}&sessionId=${sessionId}`), {
        headers: getRequestHeaders()
      });
      if (!msgRes.ok) throw new Error('Sincronizando historial');
      const data = await msgRes.json();

      if (Array.isArray(data) && data.length > 0) {
        setMessages(data);
      } else {
        setMessages([
          {
            id: 1,
            text: `Hola, soy el asistente clínico de **${targetDoc.name}** (**${targetDoc.specialty}**). Bienvenida(o) a la Sala de Pre-Triaje de **VITALIS 360**.\n\n¿Qué síntomas o consulta de salud deseas evaluar hoy?`,
            sender: 'doctor',
            time: 'En línea'
          }
        ]);
      }
      setLoadingChat(false);
      if (onServerOnline) onServerOnline();
    } catch {
      const fallback = selectedDoc || DEFAULT_GUARD_DOC;
      if (!selectedDoc) setSelectedDoc(fallback);
      if (messages.length === 0) {
        setMessages([
          {
            id: 1,
            text: `Hola, soy el asistente clínico de **${fallback.name}** (${fallback.specialty}). Estamos sincronizando la conexión con la sala de teleconsulta.`,
            sender: 'doctor',
            time: 'Sincronizando'
          }
        ]);
      }
      setLoadingChat(false);
      setChatNotice(
        'Estamos restableciendo la comunicación con el consultorio digital. Pulsa en Reconectar o intenta en unos instantes.'
      );
      if (onServerError) onServerError();
    }
  }, [hasAccess, selectedDoc, appointments, sessionId, onServerError, onServerOnline, messages.length]);

  useEffect(() => {
    loadDoctorAndHistory();
  }, [loadDoctorAndHistory]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  const handleUnlockByDni = async (e) => {
    e.preventDefault();
    const clean = dniInput.trim();
    if (clean.length < 6) {
      setVerifyError('Ingresa un número de DNI o documento válido.');
      return;
    }
    setVerifyError('');
    setVerifyingDni(true);
    try {
      const res = await fetch(apiUrl(`/api/appointments/status/${encodeURIComponent(clean)}`));
      const data = await res.json();
      setVerifyingDni(false);

      if (!res.ok || !data.success || !Array.isArray(data.citas) || data.citas.length === 0) {
        setVerifyError('No encontramos una teleconsulta pagada registrada con este documento.');
        return;
      }

      const latest = data.citas[0];
      setVerifiedDni(clean);
      setVerifiedAppointment(latest);
      setSelectedDoc({
        id: latest.doctorId || 1,
        name: latest.docName,
        specialty: latest.docSpecialty,
        cmp: latest.docCmp,
        avatar: latest.docAvatar || 'https://randomuser.me/api/portraits/women/44.jpg'
      });
    } catch {
      setVerifyingDni(false);
      setVerifyError('No pudimos validar tu reserva en este momento. Intenta nuevamente.');
    }
  };

  const handleNewConsultation = () => {
    const newSid = resetChatSessionId();
    setSessionId(newSid);
    setMessages([]);
  };

  const sendMessageText = async (textToSend) => {
    if (!textToSend.trim()) return;
    setChatNotice('');

    if (XSS_CHAT_REGEX.test(textToSend)) {
      setChatNotice(
        'Por seguridad clínica, no se permite enviar etiquetas HTML ni código en la sala de consulta.'
      );
      return;
    }

    const activeDoc = selectedDoc || DEFAULT_GUARD_DOC;
    setInputValue('');
    setIsTyping(true);

    try {
      const response = await fetch(apiUrl('/api/messages'), {
        method: 'POST',
        headers: getRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          text: textToSend.trim(),
          doctorId: activeDoc.id,
          doctorName: activeDoc.name,
          doctorSpecialty: activeDoc.specialty,
          sessionId,
          verifiedDni: verifiedDni || undefined
        })
      });

      const data = await response.json();

      if (!response.ok) {
        setIsTyping(false);
        setChatNotice(data.error || 'No pudimos entregar tu mensaje. Intenta nuevamente.');
        return;
      }

      setMessages((prev) => [...prev, data.userMessage]);
      if (onServerOnline) onServerOnline();

      setTimeout(() => {
        setIsTyping(false);
        setMessages((prev) => [...prev, data.doctorReply]);
      }, 650);
    } catch {
      setIsTyping(false);
      setChatNotice(
        'La sala de teleconsulta se está sincronizando en este momento. Pulsa en Reconectar para continuar.'
      );
      if (onServerError) onServerError();
    }
  };

  if (!hasAccess) {
    if (isStaff) {
      return (
        <div className="chat-container">
          <div className="chat-locked-card">
            <div className="chat-locked-icon">
              <i className="fas fa-stethoscope"></i>
            </div>
            <span className="chat-locked-badge">CONSULTORIO MÉDICO VITALIS 360</span>
            <h2>Selecciona un Paciente desde tu Agenda</h2>
            <p>
              Como personal clínico (<strong>{currentUser?.name}</strong>), ingresa a la sala de teleconsulta directamente desde la cita de un paciente en tu panel médico.
            </p>
            <div className="chat-locked-actions">
              <Link to="/login" className="btn-lock-primary">
                <i className="fas fa-calendar-check"></i> Ir a Mi Agenda de Pacientes
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="chat-container">
        <div className="chat-locked-card">
          <div className="chat-locked-icon">
            <i className="fas fa-user-lock"></i>
          </div>
          <span className="chat-locked-badge">SALA DE TELECONSULTA PRIVADA</span>
          <h2>Acceso Exclusivo para Pacientes con Cita Confirmada</h2>
          <p>
            Para proteger la privacidad clínica y conectarte con el especialista correcto, es necesario contar con una{' '}
            <strong>teleconsulta reservada y pagada</strong> o iniciar sesión con tu cuenta.
          </p>

          <div className="chat-locked-actions">
            <Link to="/directorio" className="btn-lock-primary">
              <i className="fas fa-user-md"></i> Reservar Teleconsulta en Directorio
            </Link>
            <Link to="/login" className="btn-lock-secondary">
              <i className="fas fa-sign-in-alt"></i> Iniciar Sesión
            </Link>
          </div>

          <form onSubmit={handleUnlockByDni} className="chat-unlock-form">
            <label>¿Ya pagaste tu cita? Ingresa tu DNI o documento para ingresar a tu sala:</label>
            <div className="chat-unlock-row">
              <input
                type="text"
                placeholder="Ej. 74042894"
                value={dniInput}
                onChange={(e) => setDniInput(e.target.value.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 15))}
              />
              <button type="submit" disabled={verifyingDni}>
                {verifyingDni ? 'Verificando...' : 'Ingresar a mi Sala'}
              </button>
            </div>
            {verifyError && <p className="chat-unlock-error">{verifyError}</p>}
          </form>
        </div>
      </div>
    );
  }

  const activeDoc = selectedDoc || DEFAULT_GUARD_DOC;

  return (
    <div className="chat-container">
      <div className="chat-window">
        <div className="chat-header">
          <img src={activeDoc.avatar} alt={activeDoc.name} />
          <div className="chat-doc-meta">
            <h3>{activeDoc.name}</h3>
            <span className={`online-status ${serverStatus === 'offline' ? 'offline' : ''}`}>
              {activeDoc.specialty} •{' '}
              {serverStatus === 'offline' ? 'Sincronizando consultorio...' : 'Pre-Triaje Clínico Activo'}
            </span>
          </div>
          <div className="chat-header-actions">
            {appointments.length > 1 && (
              <select
                className="chat-doc-switcher"
                value={activeDoc.id}
                onChange={(e) => {
                  const found = appointments.find((a) => String(a.doctor?.id) === e.target.value);
                  if (found?.doctor) setSelectedDoc(found.doctor);
                }}
              >
                {appointments.map((a) => (
                  <option key={a.id} value={a.doctor?.id}>
                    {a.doctor?.name} ({a.doctor?.specialty})
                  </option>
                ))}
              </select>
            )}
            <div className="chat-header-badge">
              <i className="fas fa-user-md"></i> {isStaff ? 'Modo Médico' : 'Cita Verificada'}
            </div>
            <button
              type="button"
              className="btn-new-chat"
              onClick={handleNewConsultation}
              title="Iniciar una nueva consulta privada"
            >
              <i className="fas fa-plus"></i> Nueva
            </button>
          </div>
        </div>

        {activeAppointment && (
          <div className="chat-apt-badge">
            <i className="fas fa-check-circle"></i>
            <span>
              Consulta confirmada para <strong>{activeAppointment.patientName}</strong> • Horario:{' '}
              <strong>{activeAppointment.dateTime}</strong>
            </span>
          </div>
        )}

        {chatNotice && (
          <div className="chat-alert-banner">
            <div>
              <i className="fas fa-info-circle"></i> <span>{chatNotice}</span>
            </div>
            <button type="button" onClick={loadDoctorAndHistory} className="btn-chat-retry">
              <i className="fas fa-sync-alt"></i> Reconectar
            </button>
          </div>
        )}

        <div className="chat-messages">
          {loadingChat ? (
            <div className="chat-loading-skeleton">
              <p>
                <i className="fas fa-circle-notch fa-spin"></i> Preparando tu expediente y sala de teleconsulta...
              </p>
              <div className="skeleton-line w-70"></div>
              <div className="skeleton-line w-40"></div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className={`message-bubble ${msg.sender}`}>
                <div className="msg-content-body">{renderFormattedMedicalText(msg.text)}</div>
                <span className="msg-time">{msg.time}</span>
              </div>
            ))
          )}
          {isTyping && (
            <div className="message-bubble doctor typing-indicator">
              <span>
                <i className="fas fa-stethoscope fa-spin"></i> Analizando síntomas y actualizando pre-triaje...
              </span>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="quick-prompts-bar">
          {quickPrompts.map((prompt, idx) => (
            <button
              key={idx}
              type="button"
              className="prompt-chip"
              disabled={isTyping}
              onClick={() => sendMessageText(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessageText(inputValue);
          }}
          className="chat-input-area"
        >
          <input
            type="text"
            placeholder="Describe tus síntomas o responde las preguntas de triaje..."
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
          />
          <button type="submit" aria-label="Enviar consulta" disabled={isTyping}>
            <i className="fas fa-paper-plane"></i>
          </button>
        </form>

        <div className="chat-clinical-disclaimer">
          <i className="fas fa-shield-alt"></i> Orientación clínica de pre-triaje. Toda <strong>Receta Médica Electrónica</strong> es emitida y firmada exclusivamente por su médico colegiado (CMP).
        </div>
      </div>
    </div>
  );
};

export default Chat;
