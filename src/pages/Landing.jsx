// src/pages/Landing.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import JourneySection from '../components/JourneySection';
import { apiUrl } from '../utils/api';
import './Landing.css';

const FALLBACK_LANDING = {
  heroModules: [
    {
      id: 'clinico',
      label: 'Atención Clínica',
      icon: 'fa-heartbeat',
      title: 'Estándares Clínicos Internacionales',
      features: [
        'Historia clínica electrónica unificada del paciente.',
        'Triaje médico inteligente previo a la teleconsulta.',
        'Emisión de recetas médicas con firma digital colegiada.'
      ]
    },
    {
      id: 'crm',
      label: 'Acompañamiento 360°',
      icon: 'fa-users',
      title: 'Seguimiento Integral del Paciente',
      features: [
        'Recordatorios automáticos de citas programadas.',
        'Historial privado de consultas médico-paciente.',
        'Alertas de control preventivo por especialidad.'
      ]
    },
    {
      id: 'pagos',
      label: 'Pagos Seguros',
      icon: 'fa-credit-card',
      title: 'Centro de Pagos y Cobertura EPS',
      features: [
        'Pago instantáneo con Tarjetas Visa, Mastercard, Yape y Plin.',
        'Validación de cobertura de seguros médicos y EPS en línea.',
        'Emisión automática de Boleta o Factura Electrónica.'
      ]
    },
    {
      id: 'triaje',
      label: 'Teleconsulta IA',
      icon: 'fa-comments',
      title: 'Orientación Clínica en Tiempo Real',
      features: [
        'Canal médico privado y confidencial con tu especialista.',
        'Asistencia clínica inteligente enfocada 100% en salud.',
        'Evaluación rápida de síntomas y lectura de análisis.'
      ]
    }
  ],
  suiteTabs: {
    clinica: [
      {
        title: 'Teleconsulta Especializada',
        icon: 'fa-user-md',
        items: [
          'Acceso sin tiempos de espera a médicos colegiados.',
          'Evaluación clínica guiada por protocolos internacionales.',
          'Cobertura nacional desde cualquier dispositivo.'
        ]
      },
      {
        title: 'Expediente Médico Unificado',
        icon: 'fa-file-medical',
        items: [
          'Registro cronológico de diagnósticos y tratamientos.',
          'Disponibilidad inmediata para interconsultas médicas.',
          'Privacidad y confidencialidad de datos de salud.'
        ]
      },
      {
        title: 'Monitoreo Post-Consulta',
        icon: 'fa-notes-medical',
        items: [
          'Sala de consulta para evolución de tratamiento.',
          'Orientación sobre posología e indicaciones médicas.',
          'Línea de asistencia al paciente las 24 horas.'
        ]
      }
    ],
    financiera: [
      {
        title: 'Reserva y Pago en Línea',
        icon: 'fa-shopping-cart',
        items: [
          'Agendamiento con validación de identidad RENIEC.',
          'Tarifas transparentes por especialidad médica.',
          'Confirmación inmediata en tu agenda personal.'
        ]
      },
      {
        title: 'Múltiples Medios de Pago',
        icon: 'fa-wallet',
        items: [
          'Pago rápido con billeteras digitales (Yape y Plin).',
          'Procesamiento seguro de tarjetas de crédito y débito.',
          'Convenios activos con seguros privados y EPS (-80%).'
        ]
      },
      {
        title: 'Flexibilidad de Horarios',
        icon: 'fa-sync-alt',
        items: [
          'Reprogramación de fecha y hora sin recargos.',
          'Cancelación flexible desde la bandeja Mis Citas.',
          'Comprobantes electrónicos listos para impresión.'
        ]
      }
    ]
  },
  journeySteps: [
    {
      id: 1,
      step: 'PASO 01',
      title: 'Elección del Especialista',
      metricTitle: 'ACCESO INMEDIATO',
      metricText: 'Especialistas verificados en el Colegio Médico del Perú',
      badge: 'STAFF MÉDICO ACREDITADO',
      heading: 'Encuentra al especialista ideal para tu salud',
      description: 'Explora nuestro directorio médico por especialidad y consulta los horarios de atención disponibles hoy.',
      bullets: [
        'Médicos con colegiatura CMP activa y verificada.',
        'Horarios y tarifas claras antes de reservar.',
        'Agenda abierta de lunes a sábado.'
      ],
      monitorDoctor: 'Dra. Elena Vargas',
      monitorSpec: 'Medicina General • CMP 064821',
      monitorStatus: 'CONSULTORIO DIGITAL DISPONIBLE',
      hr: '72 bpm',
      temp: '36.5 °C'
    },
    {
      id: 2,
      step: 'PASO 02',
      title: 'Identificación y Pago Seguro',
      metricTitle: 'VALIDACIÓN AUTOMÁTICA',
      metricText: 'Identificación rápida por DNI o documento extranjero',
      badge: 'PASARELA CERTIFICADA',
      heading: 'Reserva tu cita con total seguridad',
      description: 'Ingresa tu documento de identidad, elige tu horario preferido y abona tu consulta con tarjeta, Yape/Plin o tu seguro EPS.',
      bullets: [
        'Autocompletado de datos para pacientes con DNI peruano.',
        'Soporte para Carnet de Extranjería y Pasaporte.',
        'Emisión inmediata de Boleta o Factura Electrónica.'
      ],
      monitorDoctor: 'Dr. Carlos Ruiz',
      monitorSpec: 'Pediatría • CMP 058392',
      monitorStatus: 'RESERVA Y COMPROBANTE EMITIDOS',
      hr: '76 bpm',
      temp: '36.7 °C'
    },
    {
      id: 3,
      step: 'PASO 03',
      title: 'Sala de Teleconsulta',
      metricTitle: 'ATENCIÓN PERSONALIZADA',
      metricText: 'Orientación médica asistida en tiempo real',
      badge: 'CONSULTORIO EN LÍNEA',
      heading: 'Conversa con tu médico desde donde estés',
      description: 'Ingresa a la sala privada para describir tus síntomas, consultar sobre medicamentos o revisar tus resultados de laboratorio.',
      bullets: [
        'Evaluación clínica enfocada 100% en tu salud.',
        'Orientación sobre síntomas, signos de alarma y cuidados.',
        'Historial clínico resguardado con confidencialidad.'
      ],
      monitorDoctor: 'Dra. Sofía Mendoza',
      monitorSpec: 'Dermatología • CMP 071204',
      monitorStatus: 'PACIENTE EN ATENCIÓN ACTIVA',
      hr: '74 bpm',
      temp: '36.6 °C'
    }
  ],
  specialties: ['Todas', 'Medicina General', 'Pediatría', 'Dermatología', 'Cardiología', 'Psicología', 'Nutrición']
};

const Landing = ({ serverStatus, onServerError, onServerOnline }) => {
  const [landingData, setLandingData] = useState(FALLBACK_LANDING);
  const [loadingLanding, setLoadingLanding] = useState(true);
  const [activeHeroMod, setActiveHeroMod] = useState(null);
  const [activeSuiteTab, setActiveSuiteTab] = useState('clinica');
  const navigate = useNavigate();

  const fetchLanding = useCallback(async () => {
    setLoadingLanding(true);
    try {
      const res = await fetch(apiUrl('/api/landing'));
      if (!res.ok) throw new Error('Sincronizando portada');
      const data = await res.json();
      setLandingData(data);
      if (data.heroModules?.length > 0) {
        setActiveHeroMod(data.heroModules[0]);
      }
      setLoadingLanding(false);
      if (onServerOnline) onServerOnline();
    } catch {
      setLoadingLanding(false);
      if (onServerError) onServerError();
    }
  }, [onServerError, onServerOnline]);

  useEffect(() => {
    fetchLanding();
  }, [fetchLanding]);

  const currentHero =
    activeHeroMod ||
    landingData.heroModules[0] || {
      title: 'Estándares Clínicos Internacionales',
      features: []
    };
  const currentTabCards = landingData.suiteTabs[activeSuiteTab] || [];

  return (
    <div className="landing-wrapper">
      <section className="hero-section">
        <div className="hero-container">
          <div className="hero-left">
            <span className="badge-teal-outline">
              RED CLÍNICA DIGITAL • ATENCIÓN MÉDICA INTEGRAL
            </span>
            <h1 className="hero-main-title">
              La Plataforma de Telemedicina (Consulta + Pagos + Chat) con Gestión 360
            </h1>
            <p className="hero-description">
              Conecta desde casa con <strong>médicos especialistas colegiados</strong>, validación de identidad en línea, cobertura de seguros EPS y orientación clínica personalizada las 24 horas.
            </p>
            <div className="hero-cta-group">
              <Link to="/directorio" className="btn-solid-teal">Agendar Teleconsulta</Link>
              <a href="#suite-tecnologica" className="btn-outline-navy">Conocer Beneficios</a>
            </div>
          </div>

          <div className="hero-right-diagram">
            <div className="diagram-modules-list">
              {landingData.heroModules.map((mod) => (
                <button
                  key={mod.id}
                  type="button"
                  className={`diagram-pill ${currentHero.id === mod.id ? 'active' : ''}`}
                  onClick={() => setActiveHeroMod(mod)}
                >
                  <i className={`fas ${mod.icon}`}></i>
                  <span>{mod.label}</span>
                </button>
              ))}
            </div>
            <div className="diagram-center-node">
              <div
                className="cloud-circle"
                style={{
                  borderColor: serverStatus === 'offline' ? '#f59e0b' : '#109b83'
                }}
              >
                <i
                  className={`fas ${
                    loadingLanding
                      ? 'fa-circle-notch fa-spin'
                      : serverStatus === 'offline'
                        ? 'fa-sync-alt'
                        : 'fa-user-md'
                  }`}
                  style={{ color: serverStatus === 'offline' ? '#d97706' : '#109b83' }}
                ></i>
                <span>
                  {loadingLanding
                    ? 'Preparando Red...'
                    : serverStatus === 'offline'
                      ? 'Sincronizando Agenda'
                      : 'Central Médica Activa'}
                </span>
              </div>
            </div>
            <div className="diagram-objectives-card">
              <div className="obj-header">
                <i className="fas fa-bullseye"></i>
                <span>{currentHero.title}</span>
              </div>
              <ul className="obj-list">
                {currentHero.features.map((feat, idx) => (
                  <li key={idx}>
                    <i className="fas fa-check"></i>
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="metrics-bar">
        <div className="metrics-container">
          <div className="metric-box">
            <h2>+80</h2>
            <p>Médicos especialistas colegiados (CMP)</p>
          </div>
          <div className="metric-box metric-border">
            <h2>+20k</h2>
            <p>Pacientes atendidos en todo el Perú</p>
          </div>
          <div className="metric-box">
            <h2>98%</h2>
            <p>De satisfacción y resolución médica en línea</p>
          </div>
        </div>
      </section>

      <section id="suite-tecnologica" className="suite-section">
        <div className="suite-container">
          <h2 className="section-heading">Nuestra Suite de Telemedicina Integrada</h2>
          <div className="suite-tabs">
            <button
              type="button"
              className={`suite-tab-btn ${activeSuiteTab === 'clinica' ? 'active' : ''}`}
              onClick={() => setActiveSuiteTab('clinica')}
            >
              ATENCIÓN CLÍNICA (PACIENTE)
            </button>
            <button
              type="button"
              className={`suite-tab-btn ${activeSuiteTab === 'financiera' ? 'active' : ''}`}
              onClick={() => setActiveSuiteTab('financiera')}
            >
              RESERVAS Y COBERTURA (PAGOS)
            </button>
          </div>

          <div className="suite-cards-grid">
            {currentTabCards.map((card, index) => (
              <div key={index} className="suite-card">
                <div className="suite-card-header">
                  <div className="suite-icon-box">
                    <i className={`fas ${card.icon}`}></i>
                  </div>
                  <h3>{card.title}</h3>
                </div>
                <ul className="suite-card-list">
                  {card.items.map((item, i) => (
                    <li key={i}>
                      <i className="fas fa-check"></i>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <JourneySection steps={landingData.journeySteps} />

      <section className="specialties-section">
        <div className="suite-container">
          <h2 className="section-heading">¿Cuál es la especialidad que necesitas?</h2>
          <p className="section-subheading">
            Selecciona el área médica de tu interés para conocer a nuestros especialistas y reservar tu horario de atención.
          </p>
          <div className="spec-cards-grid">
            {landingData.specialties
              .filter((s) => s !== 'Todas')
              .map((spec, i) => (
                <div
                  key={i}
                  className="spec-item-card"
                  onClick={() => navigate('/directorio', { state: { preselectedSpecialty: spec } })}
                >
                  <div className="spec-circle-icon">
                    <i className="fas fa-stethoscope"></i>
                  </div>
                  <h3>ÁREA DE {spec.toUpperCase()}</h3>
                  <p>
                    Consulta médica en línea, orientación de síntomas por chat y emisión de receta electrónica validada.
                  </p>
                  <span className="spec-link-hint">
                    Ver especialistas <i className="fas fa-chevron-right"></i>
                  </span>
                </div>
              ))}
          </div>
        </div>
      </section>

      <footer className="vitalis-footer">
        <div className="footer-container">
          <div className="footer-info-item">
            <div className="footer-icon"><i className="fas fa-map-marker-alt"></i></div>
            <div>
              <h4>Visítanos</h4>
              <p>Av. Arenas 121, Sede Central Digital</p>
              <p>Atención Nacional - Perú</p>
            </div>
          </div>
          <div className="footer-info-item">
            <div className="footer-icon"><i className="fas fa-envelope"></i></div>
            <div>
              <h4>Escríbenos</h4>
              <p>admision@vitalistelemedicina.pe</p>
              <p>Soporte al Paciente 24/7</p>
            </div>
          </div>
          <div className="footer-info-item">
            <div className="footer-icon"><i className="fas fa-phone-alt"></i></div>
            <div>
              <h4>Llámanos</h4>
              <p>+(51) 984 127 284</p>
              <p>Central de Teleconsultas</p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default Landing;
