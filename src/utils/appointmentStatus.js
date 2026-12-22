// src/utils/appointmentStatus.js
// Clasifica el ciclo de vida de una cita médica sin eliminar registros clínicos ni contables

export function getAppointmentLifecycle(apt) {
  const status = String(apt?.paymentStatus || '').trim().toUpperCase();
  if (status === 'ATENDIDA') {
    return { code: 'ATENDIDA', label: 'ATENDIDA', isHistory: true };
  }

  const raw = String(apt?.dateTime || '').trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/);
  if (match) {
    const [, y, m, d, hh, mm] = match;
    const startMs = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0, 0).getTime();
    if (!Number.isNaN(startMs) && Date.now() > startMs + 30 * 60 * 1000) {
      return { code: 'VENCIDA', label: 'VENCIDA / NO ASISTIÓ', isHistory: true };
    }
  }

  return { code: 'ACTIVA', label: 'PROGRAMADA', isHistory: false };
}
