// src/utils/printDocument.js
// Generador de impresión PDF limpia en 1 sola página A4 mediante iframe aislado

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function printCleanHtml(title, bodyHtml) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(`<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
      color: #0f172a;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .doc-sheet {
      border: 1.5px solid #cbd5e1;
      border-radius: 12px;
      padding: 22px 26px;
      max-width: 720px;
      margin: 0 auto;
    }
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0b2638;
      padding-bottom: 14px;
      margin-bottom: 16px;
    }
    .brand-title {
      font-size: 20px;
      font-weight: 800;
      color: #0b2638;
      margin: 0 0 4px 0;
    }
    .brand-sub {
      font-size: 11px;
      color: #475569;
      margin: 0;
    }
    .badge-box {
      text-align: right;
      background: #ecfdf5;
      border: 1px solid #6ee7b7;
      color: #065f46;
      padding: 8px 12px;
      border-radius: 8px;
    }
    .badge-box .badge-label {
      display: block;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.5px;
      text-transform: uppercase;
    }
    .badge-box .badge-code {
      display: block;
      font-size: 14px;
      font-weight: 800;
      margin-top: 2px;
    }
    .info-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 16px;
      font-size: 12.5px;
    }
    .info-table td {
      padding: 7px 10px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
    }
    .info-table td.label {
      width: 34%;
      color: #475569;
      font-weight: 600;
      background: #f8fafc;
    }
    .info-table td.val {
      color: #0f172a;
      font-weight: 700;
    }
    .totals-box {
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 12px 16px;
      margin-top: 8px;
    }
    .total-row {
      display: flex;
      justify-content: space-between;
      font-size: 12.5px;
      padding: 4px 0;
      color: #334155;
    }
    .total-row.grand {
      border-top: 1.5px solid #0b2638;
      margin-top: 6px;
      padding-top: 8px;
      font-size: 15px;
      font-weight: 800;
      color: #0b2638;
    }
    .rx-block {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 12px 14px;
      margin-bottom: 12px;
      background: #f8fafc;
    }
    .rx-block h4 {
      margin: 0 0 6px 0;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      color: #0b2638;
    }
    .rx-block p {
      margin: 0;
      font-size: 13px;
      line-height: 1.5;
      white-space: pre-wrap;
    }
    .doc-footer {
      margin-top: 18px;
      padding-top: 12px;
      border-top: 1px dashed #cbd5e1;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      color: #64748b;
    }
    .sign-box {
      text-align: right;
      color: #0b2638;
      font-size: 12px;
    }
  </style>
</head>
<body>
  ${bodyHtml}
</body>
</html>`);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1000);
    }
  };

  if (iframe.contentWindow?.document?.readyState === 'complete') {
    setTimeout(triggerPrint, 120);
  } else {
    iframe.onload = () => setTimeout(triggerPrint, 120);
  }
}

export function printPaymentReceipt(receiptData) {
  if (!receiptData) return;
  const docLabel = receiptData.invoiceType === 'FACTURA' ? 'FACTURA ELECTRÓNICA' : 'BOLETA ELECTRÓNICA';
  const discountRow =
    Number(receiptData.discount) > 0
      ? `<div class="total-row"><span>Descuento Aplicado:</span><span>- S/ ${Number(receiptData.discount).toFixed(2)}</span></div>`
      : '';

  const facturaRow =
    receiptData.invoiceType === 'FACTURA'
      ? `<tr><td class="label">RUC / Razón Social</td><td class="val">${escapeHtml(receiptData.rucNumber)} — ${escapeHtml(receiptData.businessName)}</td></tr>`
      : '';

  const epsRow = receiptData.epsReimbursement
    ? `<tr><td class="label">Reembolso EPS</td><td class="val">Hoja de Liquidación adjunta para ${escapeHtml(receiptData.epsReimbursement)}</td></tr>`
    : '';

  const paymentCard = receiptData.cardLast4 ? ` (•••• ${escapeHtml(receiptData.cardLast4)})` : '';

  const html = `
  <div class="doc-sheet">
    <div class="doc-header">
      <div>
        <h1 class="brand-title">VITALIS 360 — Clínica Digital</h1>
        <p class="brand-sub">Atención Médica Especializada &amp; Telemedicina • www.vitalis360salud.xyz</p>
      </div>
      <div class="badge-box">
        <span class="badge-label">${escapeHtml(docLabel)}</span>
        <span class="badge-code">${escapeHtml(receiptData.transactionId)}</span>
      </div>
    </div>

    <table class="info-table">
      <tr><td class="label">Fecha de Emisión</td><td class="val">${escapeHtml(receiptData.issuedAt)}</td></tr>
      <tr><td class="label">Paciente</td><td class="val">${escapeHtml(receiptData.patientName)} (${escapeHtml(receiptData.docType)}: ${escapeHtml(receiptData.patientDni)})</td></tr>
      ${facturaRow}
      <tr><td class="label">Especialista Tratante</td><td class="val">${escapeHtml(receiptData.doctorName)} (${escapeHtml(receiptData.specialty)})</td></tr>
      <tr><td class="label">Fecha y Hora de Cita</td><td class="val">${escapeHtml(receiptData.dateTime)} (Duración: 30 minutos)</td></tr>
      <tr><td class="label">Medio de Pago</td><td class="val">${escapeHtml(receiptData.paymentMethod)}${paymentCard}</td></tr>
      <tr><td class="label">Estado del Pago</td><td class="val">${escapeHtml(receiptData.status || 'APROBADO')}</td></tr>
      ${epsRow}
    </table>

    <div class="totals-box">
      ${discountRow}
      <div class="total-row"><span>Op. Gravada (Subtotal):</span><span>S/ ${Number(receiptData.subtotal).toFixed(2)}</span></div>
      <div class="total-row"><span>I.G.V. (18%):</span><span>S/ ${Number(receiptData.igv).toFixed(2)}</span></div>
      <div class="total-row grand"><span>IMPORTE TOTAL PAGADO:</span><span>S/ ${Number(receiptData.total).toFixed(2)}</span></div>
    </div>

    <div class="doc-footer">
      <span>Comprobante válido para atención en Sala de Teleconsulta (Cita #${escapeHtml(receiptData.appointmentId)})</span>
      <span>Central 24/7: +51 984 127 284</span>
    </div>
  </div>`;

  printCleanHtml(`${docLabel} ${receiptData.transactionId}`, html);
}

export function printMedicalPrescription(rx) {
  if (!rx) return;
  const issuedDate = rx.created_at
    ? new Date(rx.created_at).toLocaleString('es-PE')
    : new Date().toLocaleString('es-PE');

  const html = `
  <div class="doc-sheet">
    <div class="doc-header">
      <div>
        <h1 class="brand-title">VITALIS 360 — Receta Médica Electrónica</h1>
        <p class="brand-sub">Prescripción Oficial con Firma Digital CMP • www.vitalis360salud.xyz</p>
      </div>
      <div class="badge-box">
        <span class="badge-label">CÓDIGO OFICIAL</span>
        <span class="badge-code">${escapeHtml(rx.prescription_code)}</span>
      </div>
    </div>

    <table class="info-table">
      <tr><td class="label">Paciente</td><td class="val">${escapeHtml(rx.patient_name)}</td></tr>
      <tr><td class="label">DNI / Documento</td><td class="val">${escapeHtml(rx.patient_dni)}</td></tr>
      <tr><td class="label">Fecha de Emisión</td><td class="val">${escapeHtml(issuedDate)}</td></tr>
      <tr><td class="label">Diagnóstico (CIE-10)</td><td class="val">${escapeHtml(rx.diagnosis)}</td></tr>
    </table>

    <div class="rx-block">
      <h4>Prescripción Farmacológica (Rp)</h4>
      <p>${escapeHtml(rx.medications)}</p>
    </div>

    <div class="rx-block">
      <h4>Indicaciones Generales y Signos de Alarma</h4>
      <p>${escapeHtml(rx.indications)}</p>
    </div>

    <div class="doc-footer">
      <span>Documento emitido electrónicamente conforme a normativa clínica vigente.</span>
      <div class="sign-box">
        <strong>${escapeHtml(rx.doctor_name)}</strong><br />
        <span>${escapeHtml(rx.doctor_cmp)} • ${escapeHtml(rx.specialty)}</span>
      </div>
    </div>
  </div>`;

  printCleanHtml(`Receta ${rx.prescription_code}`, html);
}
