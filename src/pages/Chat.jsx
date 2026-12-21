// src/pages/Chat.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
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

const Chat = ({ serverStatus, onServerError, onServerOnline }) => {
  const location = useLocation();
  const [selectedDoc, setSelectedDoc] = useState(location.state?.activeDoctor || null);
  const [sessionId, setSessionId] = useState(() => getClientSessionId());
  const [messages, setMessages] = useState([]);
  const [loadingChat, setLoadingChat] = useState(true);
  const [chatNotice, setChatNotice] = useState('');
  const [inputValue, setInputValue] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef(null);

  const quickPrompts = [
    'Tengo fiebre de 38.5°C y dolor de garganta desde ayer',
    'Tengo dolor de cabeza frecuente y mareos',
    'Presento acidez estomacal y gastritis',
    'Deseo orientarme sobre mis exámenes de laboratorio'
  ];

  const loadDoctorAndHistory = useCallback(async () => {
    setLoadingChat(true);
    setChatNotice('');

    try {
      let targetDoc = selectedDoc;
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
  }, [selectedDoc, sessionId, onServerError, onServerOnline, messages.length]);

  useEffect(() => {
    loadDoctorAndHistory();
  }, [loadDoctorAndHistory]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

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
          sessionId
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
            <div className="chat-header-badge">
              <i className="fas fa-user-md"></i> Asistente IA • Solo Salud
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
