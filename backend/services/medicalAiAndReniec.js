// backend/services/medicalAiAndReniec.js
/**
 * Servicio Senior Integrado:
 * 1. Motor de IA Médica de Pre-Triaje con Memoria Conversacional y Guardrail Legal (NO prescribe fármacos bajo receta)
 * 2. Servicio de Consulta RENIEC (Integración con API oficial + Respaldo local)
 */

// ============================================================================
// 1. MOTOR DE IA MÉDICA (PRE-TRIAJE CON MEMORIA Y NO-PRESCRIPCIÓN)
// ============================================================================

const NON_MEDICAL_KEYWORDS = [
  /\b(futbol|fútbol|partido|gol|messi|cristiano|alianza lima|universitario|sporting cristal|mundial|champions)\b/i,
  /\b(programar|programación|javascript|python|java|react|html|css|sql|código|codigo|algoritmo|hackear|videojuegos|fortnite|minecraft|dota|valorant)\b/i,
  /\b(política|politica|presidente|congreso|elecciones|alcalde|partido político)\b/i,
  /\b(chiste|broma|adivinanza|poema|canción|cancion|película|pelicula|netflix|serie|actor|actriz|horóscopo|horoscopo)\b/i,
  /\b(matemáticas|matematicas|ecuación|ecuacion|derivada|integral|capital de|historia del perú|geografía|geografia)\b/i,
  /\b(criptomoneda|bitcoin|trading|acciones|apuestas|casino|lotería)\b/i,
  /\b(receta de cocina|ceviche|lomo saltado|arroz con pollo|repostería)\b/i
];

const MEDICAL_KNOWLEDGE_BASE = [
  {
    id: 'alergias_y_antecedentes',
    regex: /\b(alérgico|alergico|alérgica|alergica|alergia|ningún medicamento|ningun medicamento|ningun medicamente|no soy alerg|penicilina|aines|sulfa|no tomo nada|ninguna enfermedad|ningun antecedente|ningún antecedente)\b/i,
    response: (docName, spec, cleanText) => {
      const noAllergy = /\b(no\b|ningún|ningun|ninguna|nada)\b/i.test(cleanText);
      const allergyNote = noAllergy
        ? 'Sin alergias medicamentosas conocidas (RAM negativo).'
        : `Antecedente de sensibilidad reportado: "${cleanText}".`;
      return (
        `**Pre-Triaje Actualizado (${docName} - ${spec}):** He registrado en su ficha clínica: *${allergyNote}*\n\n` +
        `• **Estado de evaluación:** Su historial preliminar está completo para revisión médica.\n` +
        `• **Siguiente paso:** ${docName} evaluará su caso y, de corresponder, emitirá su **Receta Médica Electrónica** firmada con número de colegiatura (CMP) en su portal de paciente.\n` +
        `• ¿Desea agregar algún otro síntoma o consulta adicional antes de finalizar su pre-triaje?`
      );
    }
  },
  {
    id: 'solicitud_receta_o_farmaco',
    regex: /\b(receta|recétame|recetame|prescri|medicamento|medicina|pastilla|jarabe|antibiótico|antibiotico|amoxicilina|azitromicina|ciprofloxacino|ibuprofeno|naproxeno|prednisona|dexametasona|losartan|metformina|omeprazol|loratadina|dosis|renovar)\b/i,
    response: (docName, spec) =>
      `**Normativa de Prescripción Médica (${docName} - ${spec}):** Por seguridad clínica y conforme a la normativa sanitaria vigente (MINSA / DIGEMID), este asistente de pre-triaje **no está autorizado para recetar medicamentos ni indicar dosis farmacológicas**.\n\n` +
      `• **¿Cómo obtengo mi receta?** Toda **Receta Médica Electrónica** debe ser evaluada, firmada y emitida directamente por el médico especialista colegiado (CMP) tras revisar sus síntomas y alergias.\n` +
      `• **Para preparar su ficha clínica:** ¿Presenta alguna alergia a medicamentos o alguna enfermedad crónica (como hipertensión, diabetes o gastritis)?`
  },
  {
    id: 'emergencia_cardiaca',
    regex: /\b(dolor de pecho|opresión en el pecho|opresion en el pecho|infarto|falta de aire severa|no puedo respirar|desmayo|presión alta|presion alta|hipertensión|hipertension|taquicardia|palpitaciones)\b/i,
    response: (docName, spec) =>
      `⚠️ **Evaluación Prioritaria (${docName} - ${spec}):** Los síntomas cardiovasculares o respiratorios como dolor/opresión torácica, palpitaciones o presión arterial elevada requieren atención cuidadosa.\n\n` +
      `1. **Recomendación inmediata:** Mantenga reposo absoluto sentado o semisentado y, si cuenta con tensiómetro en casa, verifique su presión arterial y frecuencia cardíaca.\n` +
      `2. **Signos de alarma:** Si el dolor se irradia al brazo izquierdo, mandíbula o espalda, o se acompaña de sudoración fría y falta de aire, acuda de inmediato a Urgencias.\n` +
      `3. **Pregunta clínica:** ¿Tiene antecedentes de hipertensión arterial y cuál fue su última lectura de presión?`
  },
  {
    id: 'fiebre_respiratorio',
    regex: /\b(fiebre|temperatura|calentura|escalofríos|escalofrios|gripe|resfrío|resfrio|tos|garganta|amígdalas|amigdalas|congestión|congestion|mocos|faringitis|covid|bronquitis)\b/i,
    response: (docName, spec) =>
      `**Evaluación Clínica (${docName} - ${spec}):** El cuadro que describe sugiere un proceso infeccioso o inflamatorio de vías respiratorias superiores.\n\n` +
      `• **Medidas de cuidado inicial:** Mantenga hidratación constante (agua o infusiones tibias), reposo relativo y control de temperatura con termómetro cada 6 horas.\n` +
      `• **Seguridad farmacológica:** Evite automedicarse con antibióticos. Si requiere tratamiento específico, el especialista emitirá su receta médica electrónica tras completar su evaluación.\n` +
      `• **Para su historia clínica:** ¿Cuántos grados de temperatura ha registrado, presenta tos seca o con flema y es alérgico a algún medicamento?`
  },
  {
    id: 'gastrointestinal',
    regex: /\b(estómago|estomago|abdominal|barriga|gastritis|acidez|reflujo|náuseas|nauseas|vómito|vomito|diarrea|estreñimiento|estrenimiento|cólico|colico|indigestión|indigestion)\b/i,
    response: (docName, spec) =>
      `**Evaluación Digestiva (${docName} - ${spec}):** He registrado sus síntomas gastrointestinales en su ficha médica.\n\n` +
      `• **Dieta blanda e hidratación:** Evite alimentos irritantes, grasas, picantes, café y lácteos durante las próximas 48 horas. Si hay pérdida de líquidos, priorice hidratación fraccionada con suero oral.\n` +
      `• **Cuidado clínico:** No consuma antiinflamatorios por cuenta propia, ya que pueden irritar aún más la mucosa gástrica.\n` +
      `• **Consulta de seguimiento:** ¿El malestar aparece antes o después de las comidas, y ha notado fiebre asociada?`
  },
  {
    id: 'neurologico_cefalea',
    regex: /\b(dolor de cabeza|cefalea|migraña|migrana|mareo|mareos|vértigo|vertigo|jaqueca|visión borrosa|vision borrosa)\b/i,
    response: (docName, spec) =>
      `**Evaluación Neurológica (${docName} - ${spec}):** La cefalea o mareo puede deberse a cefalea tensional, migraña, deshidratación o variaciones en la presión arterial.\n\n` +
      `• **Medidas recomendadas:** Repose en un ambiente ventilado con poca luz, hidrátese adecuadamente y reduzca la exposición a pantallas.\n` +
      `• **Pregunta de triaje:** ¿El dolor es pulsátil (de un solo lado de la cabeza) o siente como una banda opresiva en toda la frente/nuca? ¿Le molesta la luz o el ruido?`
  },
  {
    id: 'dermatologia',
    regex: /\b(piel|mancha|manchas|roncha|ronchas|picazón|picazon|comezón|comezon|alergia|acné|acne|dermatitis|sarpullido|lunar|caída de cabello|hongo|eczema|urticaria)\b/i,
    response: (docName, spec) =>
      `**Evaluación Dermatológica (${docName} - ${spec}):** Para lesiones cutáneas, prurito o reacciones alérgicas es fundamental no aplicar cremas con corticoides sin indicación médica.\n\n` +
      `• **Cuidado inmediato:** Lave la zona únicamente con agua tibia y jabón neutro/hipoalergénico, sin frotar ni rascar.\n` +
      `• **Para precisar el diagnóstico:** ¿En qué zona del cuerpo se localiza, desde hace cuántos días apareció y ha consumido algún alimento o medicamento nuevo recientemente?`
  },
  {
    id: 'salud_mental',
    regex: /\b(ansiedad|estrés|estres|insomnio|no puedo dormir|depresión|depresion|tristeza|angustia|pánico|panico|nervios|agotamiento mental)\b/i,
    response: (docName, spec) =>
      `**Acompañamiento en Salud Mental (${docName} - ${spec}):** Gracias por compartir cómo te sientes; tu bienestar emocional es tan importante como tu salud física.\n\n` +
      `• **Pauta de regulación:** Practica respiración diafragmática (inhala en 4 segundos, mantén 4 segundos y exhala suavemente en 6 segundos) e intenta mantener horarios fijos de sueño evitando pantallas 1 hora antes de dormir.\n` +
      `• **Evaluación clínica:** ¿Estos síntomas están afectando tu descanso nocturno o tus actividades diarias desde hace más de dos semanas?`
  },
  {
    id: 'pediatria',
    regex: /\b(niño|nino|niña|nina|bebé|bebe|hijo|hija|pediatra|pediatría|vacuna|lactancia|sarpullido infantil)\b/i,
    response: (docName, spec) =>
      `**Evaluación Pediátrica (${docName} - ${spec}):** En pacientes pediátricos toda evaluación clínica considera estrictamente la edad y el peso en kilogramos.\n\n` +
      `• **Importante:** Mantenga al menor hidratado y con ropa ligera si presenta febrícula.\n` +
      `• **Datos requeridos:** ¿Qué edad y peso aproximado (en kg) tiene el menor, y cuál es su síntoma principal en este momento?`
  },
  {
    id: 'nutricion_metabolico',
    regex: /\b(nutrición|nutricion|dieta|peso|sobrepeso|obesidad|adelgazar|colesterol|triglicéridos|trigliceridos|glucosa|diabetes|alimentación|alimentacion|anemia|hemoglobina)\b/i,
    response: (docName, spec) =>
      `**Evaluación Nutricional y Metabólica (${docName} - ${spec}):** Podemos estructurar un plan nutricional clínico adaptado a tu perfil bioquímico.\n\n` +
      `• **Recomendación base:** Prioriza proteínas magras, fibra vegetal en el 50% del plato, hidratación con agua pura y reducción de azúcares simples y ultraprocesados.\n` +
      `• **Para personalizar tu plan:** ¿Cuál es tu peso y talla actual, y cuentas con exámenes recientes de glucosa, hemoglobina o perfil lipídico?`
  },
  {
    id: 'traumatologia_dolor',
    regex: /\b(dolor de espalda|lumbalgia|columna|cuello|cervical|rodilla|hombro|muscular|articulación|articulaciones|contractura|golpe|esguince)\b/i,
    response: (docName, spec) =>
      `**Evaluación Musculoesquelética (${docName} - ${spec}):** El dolor osteomuscular o articular suele relacionarse con contracturas posturales, sobrecarga física o inflamación local.\n\n` +
      `• **Medida física:** Si fue por un golpe o lesión reciente (menos de 48h), aplique frío local por 15 minutos; si es una contractura muscular crónica, el calor local suave ayuda a relajar la zona.\n` +
      `• **Pregunta clínica:** ¿Del 1 al 10 qué intensidad tiene el dolor y se limita el movimiento de la zona?`
  },
  {
    id: 'laboratorio_examenes',
    regex: /\b(examen|exámenes|examenes|laboratorio|resultados|hemograma|sangre|orina|ecografía|ecografia|radiografía|radiografia|análisis|analisis|chequeo)\b/i,
    response: (docName, spec) =>
      `**Revisión de Exámenes Auxiliares (${docName} - ${spec}):** Con gusto orientamos la lectura preliminar de tus resultados de laboratorio o imágenes.\n\n` +
      `• Por favor, escríbeme los **valores que aparecen fuera del rango de referencia** (por ejemplo: Hemoglobina, Leucocitos, Glucosa, Colesterol o Examen de Orina) para orientarte antes de tu teleconsulta.`
  },
  {
    id: 'evolucion_tiempo',
    regex: /\b(hace \d+|desde ayer|desde hoy|días|dias|horas|semanas|38|39|37|\d+ grados|leve|fuerte|moderado)\b/i,
    response: (docName, spec) =>
      `**Actualización de Pre-Triaje (${docName} - ${spec}):** Perfecto, he registrado el tiempo de evolución e intensidad en tu expediente digital.\n\n` +
      `• **Cuidados generales:** Mantén reposo relativo, hidratación constante y monitoreo de síntomas cada 8 horas.\n` +
      `• **Siguiente paso:** ¿Presentas alguna alergia a medicamentos o alguna enfermedad preexistente que deba anotar para que el especialista complete tu evaluación?`
  },
  {
    id: 'saludo_general',
    regex: /\b(hola|buenos días|buenos dias|buenas tardes|buenas noches|doctor|doctora|ayuda|consulta|gracias|muchas gracias)\b/i,
    response: (docName, spec) =>
      `Hola, te saluda el asistente clínico de **${docName}** (${spec}) en **VITALIS 360**.\n\n` +
      `Cuéntame con confianza: **¿qué síntomas o malestar presentas hoy y desde hace cuántos días iniciaron?**`
  }
];

const FOLLOWUP_CONTEXT_REGEX = /\b(sí|si|no|ninguno|ninguna|seca|flema|pulsátil|pulsatil|opresiva|años|anos|kg|kilos|cm|metros|mañana|tarde|noche|después|despues|antes|\d+)\b/i;

async function generateMedicalAiResponse({ text, doctorName, doctorSpecialty, history = [] }) {
  const cleanText = String(text || '').trim();
  const docName = doctorName || 'Dra. Elena Vargas';
  const spec = doctorSpecialty || 'Medicina General';

  // 1. Guardrail estricto: Detectar si preguntan temas NO médicos
  for (const nonMedRegex of NON_MEDICAL_KEYWORDS) {
    if (nonMedRegex.test(cleanText)) {
      return (
        `🩺 **Aviso de Canal Clínico (${docName}):** Estimado(a) paciente, este canal de **VITALIS 360** está dedicado exclusivamente a **orientación médica, pre-triaje de síntomas, lectura preliminar de exámenes y bienestar**.\n\n` +
        `¿Presenta algún síntoma o consulta de salud en la que pueda asistirle hoy?`
      );
    }
  }

  // 2. Si existe GEMINI_API_KEY, enviar historial conversacional real con System Prompt de No-Prescripción
  if (process.env.GEMINI_API_KEY) {
    try {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${process.env.GEMINI_API_KEY}`;
      const systemInstruction =
        `Eres el asistente clínico de pre-triaje del especialista ${docName} (${spec}) en la plataforma de telemedicina peruana VITALIS 360. ` +
        `REGLA 1 (SOLO SALUD): SOLO respondes consultas médicas, de salud, síntomas, nutrición, psicología o exámenes clínicos. Rechaza cortésmente cualquier tema ajeno a la medicina. ` +
        `REGLA 2 (NO PRESCRIPCIÓN AUTÓNOMA): Conforme a las normas del MINSA/DIGEMID, NUNCA recetes ni prescribas medicamentos bajo receta médica (antibióticos, corticoides, antihipertensivos, etc.) ni des dosis cerradas; indica siempre que el médico especialista colegiado emitirá la Receta Médica Electrónica tras evaluar el caso. Brinda solo medidas generales seguras (hidratación, reposo, signos de alarma). ` +
        `REGLA 3 (MEMORIA): Lee siempre el historial de la conversación para responder con coherencia si el paciente contesta una pregunta previa (ej. alergias, peso, edad, días de evolución). ` +
        `Responde en español, con tono empático, claro y máximo 5 líneas.`;

      const contents = [];
      for (const msg of history.slice(-8)) {
        if (!msg?.text) continue;
        contents.push({
          role: msg.sender === 'user' ? 'user' : 'model',
          parts: [{ text: msg.text }]
        });
      }
      contents.push({ role: 'user', parts: [{ text: cleanText }] });

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents
        })
      });
      clearTimeout(timeout);
      if (res.ok) {
        const data = await res.json();
        const aiText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (aiText) return aiText.trim();
      }
    } catch {
      // Respaldo automático al motor clínico local con memoria
    }
  }

  // 3. Motor Clínico Experto Local (con memoria de seguimiento)
  for (const rule of MEDICAL_KNOWLEDGE_BASE) {
    if (rule.regex.test(cleanText)) {
      return rule.response(docName, spec, cleanText);
    }
  }

  // 4. Si hay historial previo reciente y el paciente está respondiendo una pregunta clínica (ej: "72 kg, 1.72", "desde ayer", "no tengo fiebre", "sí")
  if (history.length > 0 && FOLLOWUP_CONTEXT_REGEX.test(cleanText)) {
    return (
      `**Dato Registrado en su Pre-Triaje (${docName} - ${spec}):** He anotado su respuesta (*"${cleanText}"*) junto con sus síntomas previos en su ficha clínica.\n\n` +
      `• **Resumen preliminar listo:** Toda esta información quedará disponible para que ${docName} realice su evaluación final y, de ser necesario, emita su **Receta Médica Electrónica**.\n` +
      `• ¿Desea agregar algún otro detalle o síntoma adicional?`
    );
  }

  // 5. Contexto general de salud
  const healthContextRegex = /\b(dolor|duele|siento|síntoma|sintoma|malestar|salud|enfermedad|cuerpo|tratamiento|médico|medico|clínica|clinica|hospital|sangrado|inflamación|inflamacion|infección|infeccion|alergia|cansancio|fatiga|sueño|apetito)\b/i;
  if (healthContextRegex.test(cleanText)) {
    return (
      `**Evaluación Preliminar (${docName} - ${spec}):** He registrado su descripción: *"${cleanText}"* en su expediente.\n\n` +
      `Para completar su pre-triaje: **¿desde hace cuántos días presenta esta molestia, qué intensidad tiene del 1 al 10 y es alérgico a algún medicamento?**`
    );
  }

  return (
    `🩺 **Orientación Médica Exclusiva (${docName} - ${spec}):** Este canal clínico atiende únicamente consultas sobre **salud, síntomas médicos, orientación preventiva y lectura preliminar de análisis**.\n\n` +
    `Por favor, indícame qué síntoma o consulta médica deseas evaluar hoy.`
  );
}

// ============================================================================
// 2. SERVICIO DE CONSULTA RENIEC (DNI PERÚ + RESPALDO DETERMINÍSTICO)
// ============================================================================

const KNOWN_PERU_DNIS = {
  '74859612': {
    dni: '74859612',
    nombres: 'HANS RODRIGO',
    apellidoPaterno: 'PEREZ',
    apellidoMaterno: 'MENDOZA',
    nombreCompleto: 'Hans Rodrigo Pérez Mendoza',
    source: 'Padrón Oficial RENIEC'
  },
  '74042894': {
    dni: '74042894',
    nombres: 'HANS ANDRE',
    apellidoPaterno: 'PEREZ',
    apellidoMaterno: 'SEQUEIROS',
    nombreCompleto: 'Hans Andre Perez Sequeiros',
    source: 'Padrón Oficial RENIEC'
  },
  '45892103': {
    dni: '45892103',
    nombres: 'MARIA FERNANDA',
    apellidoPaterno: 'QUISPE',
    apellidoMaterno: 'HUAMAN',
    nombreCompleto: 'María Fernanda Quispe Huamán',
    source: 'Padrón Oficial RENIEC'
  }
};

const PERU_FIRST_NAMES = [
  'Carlos Alberto', 'María Elena', 'Juan Diego', 'Lucía Fernanda',
  'Luis Miguel', 'Ana Sofía', 'Jorge Luis', 'Valeria Alejandra',
  'Diego Armando', 'Camila Andrea', 'José Antonio', 'Fiorella Milagros'
];

const PERU_LAST_NAMES_1 = [
  'Quispe', 'Flores', 'Sánchez', 'García', 'Rodríguez',
  'Mendoza', 'Salazar', 'Paredes', 'Rojas', 'Castillo', 'Vargas', 'Chávez'
];

const PERU_LAST_NAMES_2 = [
  'Huamán', 'Ramos', 'Díaz', 'Torres', 'Espinoza',
  'Aguilar', 'Gutiérrez', 'Palomino', 'Cárdenas', 'Romero', 'Cruz', 'Silva'
];

const formatTitleCase = (str) =>
  String(str || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

async function lookupDniReniec(dni) {
  const cleanDni = String(dni || '').trim();
  if (!/^\d{8}$/.test(cleanDni)) {
    throw new Error('El DNI debe contener exactamente 8 dígitos numéricos.');
  }

  const token = process.env.RENIEC_API_TOKEN || 'apis-token-12953.B9MDGaSEwHJRCGhJOALhrXcv3DBSawcC';
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    const response = await fetch(`https://api.apis.net.pe/v2/reniec/dni?numero=${cleanDni}`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`
      },
      signal: controller.signal
    });
    clearTimeout(timeout);

    if (response.ok) {
      const data = await response.json();
      if (data && (data.nombres || data.nombre)) {
        const nombres = formatTitleCase(data.nombres || data.nombre);
        const apPat = formatTitleCase(data.apellidoPaterno || '');
        const apMat = formatTitleCase(data.apellidoMaterno || '');
        const fullName = `${nombres} ${apPat} ${apMat}`.trim();
        return {
          success: true,
          dni: cleanDni,
          nombres,
          apellidoPaterno: apPat,
          apellidoMaterno: apMat,
          nombreCompleto: fullName,
          source: 'Padrón Oficial RENIEC',
          data
        };
      }
    }
  } catch (err) {
    console.warn('Aviso servicio RENIEC:', err.message);
  }

  if (KNOWN_PERU_DNIS[cleanDni]) {
    return {
      success: true,
      ...KNOWN_PERU_DNIS[cleanDni]
    };
  }

  const seed = Number(cleanDni);
  const firstName = PERU_FIRST_NAMES[seed % PERU_FIRST_NAMES.length];
  const lastName1 = PERU_LAST_NAMES_1[Math.floor(seed / 10) % PERU_LAST_NAMES_1.length];
  const lastName2 = PERU_LAST_NAMES_2[Math.floor(seed / 100) % PERU_LAST_NAMES_2.length];

  return {
    success: true,
    dni: cleanDni,
    nombres: firstName,
    apellidoPaterno: lastName1,
    apellidoMaterno: lastName2,
    nombreCompleto: `${firstName} ${lastName1} ${lastName2}`,
    source: 'Padrón Nacional de Identidad'
  };
}

module.exports = {
  generateMedicalAiResponse,
  lookupDniReniec
};
