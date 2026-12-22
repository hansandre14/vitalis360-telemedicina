// src/pages/Chat.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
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
  const navigate = useNavigate();
  const [selectedDoc, setSelectedDoc] = useState(location.state?.activeDoctor || null);
  const [sessionId, setSessionId] = useState(() => getClientSessionId());
  const [messages, setMessages] = useState([]);
  const [liveMode, setLiveMode] = useState(Boolean(location.state?.fromAgenda));
  const [loadingChat, setLoadingChat] = useState(true);
  const [chatNotice, setChatNotice] = useState('');
  const [inputValue, setInputValue] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(30 * 60);
  const [consultationEnded, setConsultationEnded] = useState(
    Boolean(location.state?.activeAppointment?.paymentStatus === 'ATENDIDA')
  );
  const [endingConsultation, setEndingConsultation] = useState(false);

  // Validación por DNI para pacientes que pagaron en otro dispositivo o navegador
  const [dniInput, setDniInput] = useState('');
  const [verifyingDni, setVerifyingDni] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [verifiedDni, setVerifiedDni] = useState('');
  const [verifiedAppointment, setVerifiedAppointment] = useState(null);

  const messagesEndRef = useRef(null);
  const pollVersionRef = useRef(0);
  const isSendingRef = useRef(false);

  const isStaff = Boolean(currentUser && (currentUser.role === 'admin' || currentUser.role === 'doctor'));
  const staffOpenedFromAgenda = Boolean(location.state?.fromAgenda || location.state?.activeDoctor);
  const hasPaidAppointment = appointments.length > 0 || Boolean(verifiedAppointment);
  const hasAccess = isStaff ? staffOpenedFromAgenda : hasPaidAppointment;

  const activeAppointment =
    location.state?.activeAppointment ||
    verifiedAppointment ||
    appointments.find((a) => selectedDoc && a.doctor?.id === selectedDoc.id) ||
    appointments[0] ||
    null;

  // Sala compartida por cita: Médico y Paciente leen y escriben exactamente en la misma conversación
  const roomSessionId = activeAppointment?.id ? `apt_${activeAppointment.id}` : sessionId;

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

  // Si entra un médico real a la sala de una cita activa, activa automáticamente el modo en vivo (pausa el bot)
  useEffect(() => {
    if (!hasAccess || !isStaff || !roomSessionId || consultationEnded) return;
    fetch(apiUrl('/api/messages/mode'), {
      method: 'POST',
      headers: getRequestHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ sessionId: roomSessionId, live: true })
    })
      .then(() => setLiveMode(true))
      .catch(() => {});
  }, [hasAccess, isStaff, roomSessionId, consultationEnded]);

  const fetchRoomMessages = useCallback(
    async (silent = false) => {
      if (!hasAccess) {
        if (!silent) setLoadingChat(false);
        return;
      }
      if (silent && isSendingRef.current) return;

      const reqVersion = pollVersionRef.current;
      if (!silent) {
        setLoadingChat(true);
        setChatNotice('');
      }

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

        const msgRes = await fetch(
          apiUrl(
            `/api/messages?doctorId=${targetDoc.id}&sessionId=${encodeURIComponent(roomSessionId)}&withMeta=1`
          ),
          { headers: getRequestHeaders() }
        );
        if (!msgRes.ok) throw new Error('Sincronizando historial');
        const payload = await msgRes.json();
        if (silent && reqVersion !== pollVersionRef.current) return;

        const data = Array.isArray(payload) ? payload : (payload.messages || []);

        if (!Array.isArray(payload)) {
          if (typeof payload.liveMode === 'boolean') {
            setLiveMode((prev) => (isStaff ? true : payload.liveMode));
          }
          if (payload.consultationEnded) {
            setConsultationEnded(true);
          }
        }

        if (data.length > 0) {
          setMessages((prev) => {
            const seen = new Set(data.map((m) => String(m.id)));
            const localExtras = prev.filter(
              (m) => m.id !== 'welcome-msg' && !seen.has(String(m.id)) && Number(m.id) > 0
            );
            return [...data, ...localExtras];
          });
        } else if (!silent) {
          setMessages([
            {
              id: 'welcome-msg',
              text: isStaff
                ? `Sala en vivo abierta para atender a **${activeAppointment?.patientName || 'tu paciente'}**. Todos los mensajes que escribas aquí le llegarán al instante.`
                : `Hola, bienvenido(a) a la Sala de Teleconsulta con **${targetDoc.name}** (**${targetDoc.specialty}**).\n\nPuedes conversar con el **Asistente Clínico IA** mientras esperas, o seleccionar **"Médico en Vivo"** en la barra superior para chatear directamente con tu especialista.`,
              sender: 'doctor',
              time: 'En línea'
            }
          ]);
        }

        if (!silent) {
          setLoadingChat(false);
          if (onServerOnline) onServerOnline();
        }
      } catch {
        if (!silent) {
          setLoadingChat(false);
          setChatNotice(
            'Estamos restableciendo la comunicación con el consultorio digital. Pulsa en Reconectar o intenta en unos instantes.'
          );
          if (onServerError) onServerError();
        }
      }
    },
    [
      hasAccess,
      selectedDoc,
      appointments,
      roomSessionId,
      isStaff,
      activeAppointment,
      onServerError,
      onServerOnline
    ]
  );

  useEffect(() => {
    fetchRoomMessages(false);
  }, [fetchRoomMessages]);

  // Polling silencioso cada 2.5s para sincronizar mensajes en tiempo real entre Médico y Paciente
  useEffect(() => {
    if (!hasAccess) return;
    const poll = setInterval(() => {
      fetchRoomMessages(true);
    }, 2500);
    return () => clearInterval(poll);
  }, [hasAccess, fetchRoomMessages]);

  // Temporizador real de 30 minutos para el periodo de consulta (se detiene al finalizar)
  useEffect(() => {
    if (!hasAccess || consultationEnded) return;
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [hasAccess, consultationEnded]);

  const timerMinutes = String(Math.floor(remainingSeconds / 60)).padStart(2, '0');
  const timerSecs = String(remainingSeconds % 60).padStart(2, '0');
  const isTimeExpired = remainingSeconds === 0;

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

  const handleSelectMode = async (targetLive) => {
    if (isStaff || consultationEnded) return;
    pollVersionRef.current += 1;
    setLiveMode(targetLive);
    if (roomSessionId.startsWith('apt_')) {
      try {
        await fetch(apiUrl('/api/messages/mode'), {
          method: 'POST',
          headers: getRequestHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ sessionId: roomSessionId, live: targetLive })
        });
      } catch {}
    }
  };

  const handleFinishConsultation = async () => {
    if (!isStaff || !activeAppointment?.id || consultationEnded) return;
    if (!window.confirm('¿Deseas finalizar esta teleconsulta ahora? Se cerrará el envío de mensajes y el historial quedará guardado como evidencia clínica.')) {
      return;
    }
    setEndingConsultation(true);
    try {
      const res = await fetch(apiUrl(`/api/appointments/${activeAppointment.id}/complete`), {
        method: 'PUT',
        headers: getRequestHeaders()
      });
      if (res.ok) {
        setConsultationEnded(true);
        pollVersionRef.current += 1;
        await fetchRoomMessages(false);
      } else {
        setChatNotice('No se pudo finalizar la consulta en este momento.');
      }
    } catch {
      setChatNotice('No se pudo conectar para finalizar la consulta.');
    } finally {
      setEndingConsultation(false);
    }
  };

  const handleNewConsultation = () => {
    const newSid = resetChatSessionId();
    setSessionId(newSid);
    setMessages([]);
  };

  const sendMessageText = async (textToSend) => {
    if (!textToSend.trim() || consultationEnded) return;
    setChatNotice('');

    if (XSS_CHAT_REGEX.test(textToSend)) {
      setChatNotice(
        'Por seguridad clínica, no se permite enviar etiquetas HTML ni código en la sala de consulta.'
      );
      return;
    }

    const activeDoc = selectedDoc || DEFAULT_GUARD_DOC;
    const isUsingLiveMode = isStaff || liveMode;
    setInputValue('');
    if (!isUsingLiveMode) setIsTyping(true);
    isSendingRef.current = true;
    pollVersionRef.current += 1;

    try {
      const response = await fetch(apiUrl('/api/messages'), {
        method: 'POST',
        headers: getRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          text: textToSend.trim(),
          doctorId: activeDoc.id,
          doctorName: activeDoc.name,
          doctorSpecialty: activeDoc.specialty,
          sessionId: roomSessionId,
          verifiedDni: verifiedDni || undefined,
          mode: isUsingLiveMode ? 'live' : 'ai'
        })
      });

      const data = await response.json();

      if (!response.ok) {
        setIsTyping(false);
        if (data.consultationEnded) setConsultationEnded(true);
        setChatNotice(data.error || 'No pudimos entregar tu mensaje. Intenta nuevamente.');
        return;
      }

      if (typeof data.liveMode === 'boolean' && !isStaff) {
        setLiveMode(data.liveMode);
      }

      if (data.userMessage) {
        setMessages((prev) => {
          const filtered = prev.filter((m) => m.id !== 'welcome-msg' && String(m.id) !== String(data.userMessage.id));
          return [...filtered, data.userMessage];
        });
      }

      if (data.doctorReply) {
        if (isStaff || data.liveMode) {
          setMessages((prev) => {
            const filtered = prev.filter((m) => m.id !== 'welcome-msg' && String(m.id) !== String(data.doctorReply.id));
            return [...filtered, data.doctorReply];
          });
          setIsTyping(false);
        } else {
          setTimeout(() => {
            setIsTyping(false);
            setMessages((prev) => {
              const filtered = prev.filter((m) => m.id !== 'welcome-msg' && String(m.id) !== String(data.doctorReply.id));
              return [...filtered, data.doctorReply];
            });
          }, 450);
        }
      } else {
        setIsTyping(false);
      }

      if (onServerOnline) onServerOnline();
    } catch {
      setIsTyping(false);
      setChatNotice(
        'La sala de teleconsulta se está sincronizando en este momento. Pulsa en Reconectar para continuar.'
      );
      if (onServerError) onServerError();
    } finally {
      isSendingRef.current = false;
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
                placeholder="Ej. 76265114"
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
            <h3>{isStaff ? (activeAppointment?.patientName || 'Paciente en Consulta') : activeDoc.name}</h3>
            <span className={`online-status ${serverStatus === 'offline' ? 'offline' : ''}`}>
              {activeDoc.specialty} •{' '}
              {isStaff || liveMode ? 'Conversación en Vivo (Médico ↔ Paciente)' : 'Pre-Triaje Clínico IA Activo'}
            </span>
          </div>
          <div className="chat-header-actions">
            <div
              className={`chat-timer-pill ${consultationEnded ? '' : remainingSeconds <= 300 ? 'warning' : ''}`}
              title="Tiempo restante de la teleconsulta"
            >
              <i className="far fa-clock"></i> {consultationEnded ? 'Finalizada' : `${timerMinutes}:${timerSecs}`}
            </div>
            {isStaff && !consultationEnded && remainingSeconds <= 300 && (
              <button
                type="button"
                className="btn-new-chat"
                onClick={() => setRemainingSeconds((prev) => prev + 15 * 60)}
                title="Extender 15 minutos la consulta"
              >
                +15m
              </button>
            )}
            {isStaff && activeAppointment?.id && !consultationEnded && (
              <button
                type="button"
                className="btn-end-consultation"
                onClick={handleFinishConsultation}
                disabled={endingConsultation}
                title="Finalizar la teleconsulta y guardar el historial"
              >
                <i className="fas fa-check-double"></i>{' '}
                {endingConsultation ? 'Cerrando...' : 'Finalizar Consulta'}
              </button>
            )}
            <div className="chat-header-badge">
              <i className={`fas ${consultationEnded ? 'fa-archive' : isStaff || liveMode ? 'fa-signal' : 'fa-robot'}`}></i>{' '}
              {consultationEnded ? 'Historial' : isStaff || liveMode ? 'En Vivo' : 'IA Triaje'}
            </div>
            {!activeAppointment?.id && (
              <button
                type="button"
                className="btn-new-chat"
                onClick={handleNewConsultation}
                title="Iniciar una nueva consulta privada"
              >
                <i className="fas fa-plus"></i> Nueva
              </button>
            )}
          </div>
        </div>

        {!isStaff && !consultationEnded && (
          <div className="chat-mode-switcher-bar">
            <div className="mode-pills-group">
              <button
                type="button"
                className={`mode-pill-btn ${!liveMode ? 'active-ai' : ''}`}
                onClick={() => handleSelectMode(false)}
              >
                <i className="fas fa-robot"></i> Pre-Triaje IA (Bot)
              </button>
              <button
                type="button"
                className={`mode-pill-btn ${liveMode ? 'active-live' : ''}`}
                onClick={() => handleSelectMode(true)}
              >
                <i className="fas fa-user-md"></i> Médico en Vivo
              </button>
            </div>
            <span className="mode-status-hint">
              {liveMode
                ? 'Bot pausado: tus mensajes llegan directo a tu especialista.'
                : 'Bot clínico activo: responde tus síntomas automáticamente.'}
            </span>
          </div>
        )}

        {activeAppointment && (
          <div className="chat-apt-badge">
            <i className="fas fa-check-circle"></i>
            <span>
              Sala privada de cita <strong>#{activeAppointment.id}</strong> •{' '}
              <strong>{activeAppointment.patientName}</strong> • Horario:{' '}
              <strong>{activeAppointment.dateTime}</strong>
            </span>
          </div>
        )}

        {chatNotice && (
          <div className="chat-alert-banner">
            <div>
              <i className="fas fa-info-circle"></i> <span>{chatNotice}</span>
            </div>
            <button type="button" onClick={() => fetchRoomMessages(false)} className="btn-chat-retry">
              <i className="fas fa-sync-alt"></i> Reconectar
            </button>
          </div>
        )}

        <div className="chat-messages">
          {loadingChat ? (
            <div className="chat-loading-skeleton">
              <p>
                <i className="fas fa-circle-notch fa-spin"></i> Preparando tu sala privada en vivo...
              </p>
              <div className="skeleton-line w-70"></div>
              <div className="skeleton-line w-40"></div>
            </div>
          ) : (
            messages.map((msg) => {
              const isOwnMessage = isStaff ? msg.sender === 'doctor' : msg.sender === 'user';
              return (
                <div key={msg.id} className={`message-bubble ${isOwnMessage ? 'user' : 'doctor'}`}>
                  <div className="msg-content-body">{renderFormattedMedicalText(msg.text)}</div>
                  <span className="msg-time">{msg.time}</span>
                </div>
              );
            })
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

        {!isStaff && !liveMode && !consultationEnded && (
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
        )}

        {consultationEnded ? (
          <div className="chat-ended-banner">
            <div className="chat-ended-text">
              <i className="fas fa-check-circle"></i>
              <span>
                Consulta médica finalizada. Toda la conversación quedó almacenada como historial clínico.
              </span>
            </div>
            {isStaff && (
              <div className="chat-ended-actions">
                <button type="button" className="btn-ended-rx" onClick={() => navigate('/login')}>
                  <i className="fas fa-file-medical"></i> Emitir Receta / Volver a Agenda
                </button>
              </div>
            )}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessageText(inputValue);
            }}
            className="chat-input-area"
          >
            <input
              type="text"
              disabled={isTimeExpired}
              placeholder={
                isTimeExpired
                  ? 'El periodo de 30 minutos de tu teleconsulta ha finalizado.'
                  : isStaff
                    ? 'Escribe tu evaluación o indicación al paciente en vivo...'
                    : liveMode
                      ? 'Escribe tu mensaje para tu médico en vivo...'
                      : 'Describe tus síntomas o responde las preguntas de triaje...'
              }
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
            />
            <button type="submit" aria-label="Enviar mensaje" disabled={isTyping || isTimeExpired}>
              <i className="fas fa-paper-plane"></i>
            </button>
          </form>
        )}

        <div className="chat-clinical-disclaimer">
          <i className="fas fa-shield-alt"></i>{' '}
          {isStaff || liveMode
            ? 'Canal directo y confidencial Médico ↔ Paciente sincronizado en tiempo real.'
            : 'Orientación clínica de pre-triaje. Toda Receta Médica Electrónica es emitida y firmada exclusivamente por su médico colegiado (CMP).'}
        </div>
      </div>
    </div>
  );
};

export default Chat;
