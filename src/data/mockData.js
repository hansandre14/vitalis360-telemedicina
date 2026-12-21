// src/data/mockData.js
export const doctors = [
  {
    id: 1,
    name: "Dra. Elena Vargas",
    cmp: "CMP 064821",
    specialty: "Medicina General",
    experience: "10 años de experiencia",
    rating: 4.9,
    reviews: 128,
    availability: "Lun - Vie (08:00 - 16:00)",
    price: 60.00,
    nextSlot: "Hoy, 15:30",
    avatar: "https://randomuser.me/api/portraits/women/44.jpg",
    bio: "Especialista en atención primaria, triaje clínico digital y manejo integral de enfermedades crónicas."
  },
  {
    id: 2,
    name: "Dr. Carlos Ruiz",
    cmp: "CMP 058392",
    specialty: "Pediatría",
    experience: "8 años de experiencia",
    rating: 4.8,
    reviews: 94,
    availability: "Mar - Jue (09:00 - 13:00)",
    price: 85.00,
    nextSlot: "Mañana, 10:00",
    avatar: "https://randomuser.me/api/portraits/men/32.jpg",
    bio: "Control de crecimiento y desarrollo infantil, orientación en lactancia e infecciones respiratorias."
  },
  {
    id: 3,
    name: "Dra. Sofía Mendoza",
    cmp: "CMP 071204",
    specialty: "Dermatología",
    experience: "6 años de experiencia",
    rating: 5.0,
    reviews: 156,
    availability: "Lun, Mié y Vie (14:00 - 18:00)",
    price: 110.00,
    nextSlot: "Hoy, 17:00",
    avatar: "https://randomuser.me/api/portraits/women/68.jpg",
    bio: "Teledermatología clínica de alta resolución para acné, rosácea, dermatitis y cuidado preventivo."
  },
  {
    id: 4,
    name: "Dr. Jorge Cárdenas",
    cmp: "CMP 049110",
    specialty: "Cardiología",
    experience: "15 años de experiencia",
    rating: 4.9,
    reviews: 210,
    availability: "Lun - Vie (10:00 - 14:00)",
    price: 130.00,
    nextSlot: "Jueves, 11:30",
    avatar: "https://randomuser.me/api/portraits/men/67.jpg",
    bio: "Monitoreo de hipertensión arterial, evaluación prequirúrgica y lectura de resultados de laboratorio."
  },
  {
    id: 5,
    name: "Dra. Valeria Quispe",
    cmp: "CMP 078931",
    specialty: "Psicología",
    experience: "7 años de experiencia",
    rating: 4.9,
    reviews: 89,
    availability: "Lun - Sáb (09:00 - 19:00)",
    price: 90.00,
    nextSlot: "Hoy, 18:00",
    avatar: "https://randomuser.me/api/portraits/women/33.jpg",
    bio: "Terapia cognitivo-conductual en línea, manejo de estrés académico, ansiedad y bienestar emocional."
  },
  {
    id: 6,
    name: "Dr. Martín Salazar",
    cmp: "CMP 062190",
    specialty: "Nutrición",
    experience: "9 años de experiencia",
    rating: 4.7,
    reviews: 72,
    availability: "Mar, Jue y Sáb (08:00 - 14:00)",
    price: 75.00,
    nextSlot: "Viernes, 09:30",
    avatar: "https://randomuser.me/api/portraits/men/52.jpg",
    bio: "Planes nutricionales personalizados con seguimiento metabólico digital en tiempo real."
  }
];

export const specialties = [
  "Todas",
  "Medicina General",
  "Pediatría",
  "Dermatología",
  "Cardiología",
  "Psicología",
  "Nutrición"
];

export const heroModules = [
  {
    id: "his",
    label: "Clínico (Teleconsulta)",
    icon: "fa-plus-square",
    title: "OBJETIVOS CLÍNICOS",
    features: [
      "Trazabilidad clínica del paciente: 100%",
      "Triaje y anamnesis en tiempo real",
      "Consentimientos informados digitales",
      "Firma electrónica del expediente médico",
      "Receta médica estandarizada en PDF"
    ]
  },
  {
    id: "crm",
    label: "CRM & Pacientes",
    icon: "fa-heart",
    title: "EXPERIENCIA DEL PACIENTE",
    features: [
      "Recordatorios automáticos de cita por correo",
      "Historial médico accesible 24/7",
      "Chat directo post-consulta con el especialista",
      "Seguimiento de tratamiento farmacológico"
    ]
  },
  {
    id: "erp",
    label: "Pagos & Facturación",
    icon: "fa-dollar-sign",
    title: "COMERCIO ELECTRÓNICO MÉDICO",
    features: [
      "Pasarela de pago integrada (Tarjetas y Yape/Plin)",
      "Emisión automática de boleta electrónica",
      "Liquidación de copagos y seguros privados",
      "Reembolsos automatizados por reprogramación"
    ]
  },
  {
    id: "ai",
    label: "Triaje Inteligente",
    icon: "fa-robot",
    title: "ASISTENCIA AUTOMATIZADA",
    features: [
      "Pre-evaluación de síntomas antes de la cita",
      "Derivación inteligente a la especialidad correcta",
      "Alertas tempranas de signos vitales críticos",
      "Lectura asistida de órdenes de laboratorio"
    ]
  }
];

export const suiteTabs = {
  clinica: [
    {
      icon: "fa-calendar-plus",
      title: "Admisión y Agendamiento",
      items: [
        "Reserva ágil de citas con verificación de horarios reales.",
        "Filtro inteligente por especialidad, tarifa y disponibilidad.",
        "Confirmación instantánea con código único de atención."
      ]
    },
    {
      icon: "fa-heartbeat",
      title: "Historia Clínica Electrónica",
      items: [
        "Expediente 100% digital adaptado a cada especialidad médica.",
        "Registro cronológico de antecedentes, alergias y diagnósticos.",
        "Acceso seguro durante la sesión de chat y videollamada."
      ]
    },
    {
      icon: "fa-comments",
      title: "Sala de Teleconsulta + Chat",
      items: [
        "Comunicación bidireccional en vivo con el médico tratante.",
        "Envío rápido de consultas sobre síntomas y evolución clínica.",
        "Emisión de recetas e indicaciones médicas en tiempo real."
      ]
    }
  ],
  financiera: [
    {
      icon: "fa-credit-card",
      title: "Checkout Médico Seguro",
      items: [
        "Proceso de reserva transparente con tarifa visible desde el inicio.",
        "Soporte multimétodo: Tarjetas débito/crédito y billeteras digitales.",
        "Validación inmediata para habilitar la sala de consulta."
      ]
    },
    {
      icon: "fa-file-invoice-dollar",
      title: "Facturación Electrónica",
      items: [
        "Generación de comprobantes válidos para deducción de impuestos.",
        "Historial de pagos realizados dentro del perfil del paciente.",
        "Transparencia total sin cobros ocultos por uso de plataforma."
      ]
    },
    {
      icon: "fa-shield-alt",
      title: "Cobertura y Convenios",
      items: [
        "Tarifas preferenciales estandarizadas para atención ambulatoria.",
        "Integración progresiva con clínicas y consultorios asociados.",
        "Garantía de satisfacción o reprogramación sin costo adicional."
      ]
    }
  ]
};

export const journeySteps = [
  {
    id: 1,
    step: "PASO 1",
    title: "Admisión y Selección",
    badge: "DIRECTORIO INTELIGENTE",
    metricTitle: "TIEMPO DE BÚSQUEDA",
    metricText: "Encuentra a tu especialista ideal en menos de 60 segundos",
    heading: "Selección de Especialista y Horario",
    description: "Explora nuestro catálogo médico validado. Filtra por especialidad o busca por nombre, revisa la experiencia del profesional y elige el turno disponible.",
    bullets: [
      "Perfiles verificados: Todos los médicos cuentan con registro CMP activo.",
      "Tarifas transparentes: Visualiza el costo exacto de la consulta antes de agendar.",
      "Disponibilidad real: Horarios sincronizados con la agenda de cada doctor."
    ],
    monitorDoctor: "Dra. Elena Vargas",
    monitorSpec: "MEDICINA GENERAL",
    monitorStatus: "AGENDA DISPONIBLE",
    hr: "72 lpm",
    temp: "36.5 °C"
  },
  {
    id: 2,
    step: "PASO 2",
    title: "Triaje y Reserva Digital",
    badge: "CHECKOUT E-COMMERCE",
    metricTitle: "PROCESAMIENTO INMEDIATO",
    metricText: "Confirmación de reserva y apertura de expediente al 100%",
    heading: "Registro de Síntomas y Confirmación",
    description: "Completa el formulario de reserva indicando el motivo de tu consulta. El sistema registra tu cita en el estado global y habilita tu sala privada.",
    bullets: [
      "Motivo de consulta: Adelanta tus síntomas para que el médico revise tu caso.",
      "Pago simulado ágil: Flujo de comercio electrónico rápido y sin fricciones.",
      "Acceso directo: Vinculación automática entre tu reserva y el módulo de Chat."
    ],
    monitorDoctor: "Dr. Carlos Ruiz",
    monitorSpec: "PEDIATRÍA CLÍNICA",
    monitorStatus: "EXPEDIENTE CREADO",
    hr: "84 lpm",
    temp: "36.8 °C"
  },
  {
    id: 3,
    step: "PASO 3",
    title: "Teleconsulta y Chat en Vivo",
    badge: "MONITOREO EN TIEMPO REAL",
    metricTitle: "TIEMPO DE RESPUESTA",
    metricText: "Interconsultas resueltas un 60% más rápido sin desplazamientos",
    heading: "Recuperación e Interconsultas en Línea",
    description: "Gestión colaborativa del paciente en vivo. El médico conectado emite criterios clínicos, analiza la evolución de tus síntomas y responde al instante.",
    bullets: [
      "Chat médico interactivo: Mensajería instantánea con respuestas contextuales.",
      "Ficha clínica lateral: Visualización de signos vitales y datos de la cita activa.",
      "Cero salas de espera: Conéctate desde tu computadora o celular con total privacidad."
    ],
    monitorDoctor: "Dr. Jorge Cárdenas",
    monitorSpec: "CARDIÓLOGO CONSULTOR",
    monitorStatus: "INTERCONSULTA OK",
    hr: "78 lpm",
    temp: "36.7 °C"
  },
  {
    id: 4,
    step: "PASO 4",
    title: "Receta Digital y Seguimiento",
    badge: "ALTA CLÍNICA DIGITAL",
    metricTitle: "TRAZABILIDAD POST-CITA",
    metricText: "100% de recetas e indicaciones disponibles en tu historial",
    heading: "Prescripción Electrónica y Alta",
    description: "Al concluir la sesión por chat, el especialista emite las indicaciones farmacológicas y el resumen de alta, quedando registrados en tu historial de citas.",
    bullets: [
      "Receta estandarizada: Dosis, frecuencia y duración del tratamiento claros.",
      "Historial persistente: Consulta tus citas agendadas cuando lo necesites.",
      "Continuidad médica: Agenda controles posteriores con un solo clic."
    ],
    monitorDoctor: "Dra. Sofía Mendoza",
    monitorSpec: "DERMATOLOGÍA",
    monitorStatus: "RECETA EMITIDA",
    hr: "70 lpm",
    temp: "36.6 °C"
  }
];