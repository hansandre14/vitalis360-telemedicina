// src/pages/DoctorDirectory.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import DoctorCard from '../components/DoctorCard';
import { getRequestHeaders } from '../utils/session';
import { apiUrl } from '../utils/api';
import { printPaymentReceipt } from '../utils/printDocument';
import './DoctorDirectory.css';

const XSS_PATTERN = /<\s*\/?\s*script|</i;
const PUBLIC_GATEWAY_KEY = 'pk_live_vitalis_360_checkout';

const TIME_SLOTS_30M = [
  '08:00', '08:30', '09:00', '09:30', '10:00', '10:30',
  '11:00', '11:30', '12:00', '12:30', '14:00', '14:30',
  '15:00', '15:30', '16:00', '16:30', '17:00', '17:30',
  '18:00', '18:30', '19:00', '19:30'
];

function getLocalTodayIso() {
  const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 10);
}

function isValidCardLuhn(cardStr) {
  const digits = String(cardStr || '').replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = parseInt(digits.charAt(i), 10);
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

const DoctorDirectory = ({
  currentUser = null,
  onAddAppointment,
  onOpenDrawer,
  onServerError,
  onServerOnline
}) => {
  const isClinicalStaff = Boolean(currentUser && (currentUser.role === 'admin' || currentUser.role === 'doctor'));
  const [staffBlockNotice, setStaffBlockNotice] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const filterSectionRef = useRef(null);

  const [doctorList, setDoctorList] = useState([]);
  const [specialtyList, setSpecialtyList] = useState(['Todas']);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSpecialty, setSelectedSpecialty] = useState('Todas');

  // Configuración real de pasarelas desde el servidor
  const [gatewayConfig, setGatewayConfig] = useState({
    paypalEnabled: false,
    mercadoPagoEnabled: false,
    yapeNumber: '951 131 970'
  });

  // Modal de Consulta de Citas y Recetas por DNI
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [statusQueryDni, setStatusQueryDni] = useState('');
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusResults, setStatusResults] = useState(null);
  const [prescriptionResults, setPrescriptionResults] = useState([]);
  const [statusError, setStatusError] = useState('');

  // Estados del Modal de Reserva y Pasarela E-Commerce
  const [bookingDoc, setBookingDoc] = useState(null);
  const [checkoutStep, setCheckoutStep] = useState(1); // 1: Datos del Paciente, 2: Medio de Pago, 3: Comprobante
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [processingText, setProcessingText] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [receiptData, setReceiptData] = useState(null);
  const [lastBookedAppointment, setLastBookedAppointment] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');

  // Paso 1: Identificación del Paciente
  const [docType, setDocType] = useState('DNI');
  const [patientDni, setPatientDni] = useState('');
  const [patientName, setPatientName] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [confirmPhone, setConfirmPhone] = useState('');
  const [reniecStatus, setReniecStatus] = useState('idle');
  const [selectedDate, setSelectedDate] = useState(() => getLocalTodayIso());
  const [selectedSlot, setSelectedSlot] = useState('');
  const [bookedSlots, setBookedSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [dateTime, setDateTime] = useState('');
  const [reason, setReason] = useState('');
  const [clinicalHistory, setClinicalHistory] = useState('');

  // Paso 2: Cupón, Comprobante SUNAT, Reembolso EPS y Pasarelas
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponFeedback, setCouponFeedback] = useState('');

  const [invoiceType, setInvoiceType] = useState('BOLETA');
  const [rucNumber, setRucNumber] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [wantsEpsReimbursement, setWantsEpsReimbursement] = useState(false);
  const [epsProvider, setEpsProvider] = useState('Rímac EPS');

  const [paymentMethod, setPaymentMethod] = useState('Tarjeta Visa/MC');
  const [cardNumber, setCardNumber] = useState('');
  const [cardHolder, setCardHolder] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [installments, setInstallments] = useState('1');

  // Yape / Plin 951 131 970 + Voucher real
  const [yapePhone, setYapePhone] = useState('');
  const [yapeOtp, setYapeOtp] = useState('');
  const [voucherFileName, setVoucherFileName] = useState('');
  const [voucherBase64, setVoucherBase64] = useState('');

  // PayPal / Mercado Pago reales
  const [externalOrder, setExternalOrder] = useState(null);
  const [creatingExtOrder, setCreatingExtOrder] = useState(false);
  const [copiedExtLink, setCopiedExtLink] = useState(false);

  const minDate = getLocalTodayIso();

  useEffect(() => {
    if (!bookingDoc?.id || !selectedDate) return;
    let active = true;
    setLoadingSlots(true);
    setSelectedSlot('');
    fetch(apiUrl(`/api/doctors/${bookingDoc.id}/booked-slots?date=${encodeURIComponent(selectedDate)}`))
      .then((res) => (res.ok ? res.json() : { bookedTimes: [] }))
      .then((data) => {
        if (active) {
          setBookedSlots(Array.isArray(data.bookedTimes) ? data.bookedTimes : []);
          setLoadingSlots(false);
        }
      })
      .catch(() => {
        if (active) {
          setBookedSlots([]);
          setLoadingSlots(false);
        }
      });
    return () => {
      active = false;
    };
  }, [bookingDoc, selectedDate]);

  useEffect(() => {
    if (location.state?.preselectedSpecialty) {
      setSelectedSpecialty(location.state.preselectedSpecialty);
    }
  }, [location.state]);

  useEffect(() => {
    fetch(apiUrl('/api/payments/config'))
      .then((res) => (res.ok ? res.json() : null))
      .then((cfg) => {
        if (cfg) setGatewayConfig(cfg);
      })
      .catch(() => {});
  }, []);

  const fetchDoctors = useCallback(async () => {
    setLoading(true);
    setFetchError(false);

    const params = new URLSearchParams();
    if (selectedSpecialty !== 'Todas') params.append('specialty', selectedSpecialty);
    if (searchTerm.trim()) params.append('search', searchTerm.trim());

    try {
      const res = await fetch(apiUrl(`/api/doctors?${params.toString()}`));
      if (!res.ok) throw new Error('Sincronizando directorio');
      const data = await res.json();
      setDoctorList(data.doctors || []);
      if (data.specialties) setSpecialtyList(data.specialties);
      setLoading(false);
      setFetchError(false);
      if (onServerOnline) onServerOnline();
    } catch {
      setLoading(false);
      setFetchError(true);
      if (onServerError) onServerError();
    }
  }, [selectedSpecialty, searchTerm, onServerError, onServerOnline]);

  useEffect(() => {
    fetchDoctors();
  }, [fetchDoctors]);

  const triggerReniecLookup = useCallback(async (dniToQuery) => {
    if (!/^\d{8}$/.test(dniToQuery)) return;
    setReniecStatus('loading');
    setCheckoutError('');
    try {
      const res = await fetch(apiUrl(`/api/reniec/${dniToQuery}`));
      if (res.ok) {
        const data = await res.json();
        if (data.nombreCompleto) {
          setPatientName(data.nombreCompleto);
          setCardHolder(data.nombreCompleto.toUpperCase());
          setReniecStatus('verified');
          return;
        }
      }
      setReniecStatus('manual');
    } catch {
      setReniecStatus('manual');
    }
  }, []);

  const handleDocumentChange = (rawVal) => {
    if (docType === 'DNI') {
      const cleanDigits = rawVal.replace(/\D/g, '').slice(0, 8);
      setPatientDni(cleanDigits);
      if (cleanDigits.length === 8) {
        triggerReniecLookup(cleanDigits);
      } else {
        setReniecStatus('idle');
      }
    } else {
      const cleanAlpha = rawVal.replace(/[^a-zA-Z0-9-]/g, '').toUpperCase().slice(0, 15);
      setPatientDni(cleanAlpha);
      setReniecStatus('manual');
    }
  };

  const clearDniField = () => {
    setPatientDni('');
    setPatientName('');
    setReniecStatus('idle');
  };

  const handleDocTypeSwitch = (newType) => {
    setDocType(newType);
    setPatientDni('');
    setReniecStatus(newType === 'DNI' ? 'idle' : 'manual');
    setCheckoutError('');
  };

  const handleSearchAppointmentByDni = async (e) => {
    e.preventDefault();
    setStatusError('');
    setStatusResults(null);
    setPrescriptionResults([]);
    if (statusQueryDni.trim().length < 6) {
      setStatusError('Ingresa un número de DNI o documento válido.');
      return;
    }
    setStatusLoading(true);
    try {
      const res = await fetch(apiUrl(`/api/appointments/status/${statusQueryDni.trim()}`));
      const data = await res.json();
      setStatusLoading(false);
      if (!res.ok || !data.success) {
        setStatusError(data.message || 'No encontramos citas ni recetas registradas con este documento.');
        return;
      }
      setStatusResults(data.citas || []);
      setPrescriptionResults(data.recetas || []);
    } catch {
      setStatusLoading(false);
      setStatusError('Estamos sincronizando la conexión con la central médica.');
    }
  };

  const handleApplyCoupon = async () => {
    setCouponFeedback('');
    if (!couponInput.trim()) return;
    try {
      const res = await fetch(apiUrl('/api/payments/calculate-quote'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doctorId: bookingDoc?.id,
          couponCode: couponInput.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setAppliedCoupon(null);
        setCouponFeedback(data.error || 'Cupón no válido.');
        return;
      }
      if (data.appliedCoupon) {
        setAppliedCoupon(data.appliedCoupon);
        setCouponFeedback(`✓ ${data.appliedCoupon.label} aplicado correctamente.`);
      }
    } catch {
      setCouponFeedback('No se pudo validar el cupón en este momento.');
    }
  };

  const handleCardNumberChange = (val) => {
    const digits = val.replace(/\D/g, '').slice(0, 16);
    const grouped = digits.replace(/(\d{4})(?=\d)/g, '$1 ');
    setCardNumber(grouped);
  };

  const handleExpiryChange = (val) => {
    const digits = val.replace(/\D/g, '').slice(0, 4);
    if (digits.length >= 3) {
      setCardExpiry(`${digits.slice(0, 2)}/${digits.slice(2)}`);
    } else {
      setCardExpiry(digits);
    }
  };

  const handleVoucherFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) {
      setVoucherFileName('');
      setVoucherBase64('');
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      setCheckoutError('El comprobante debe ser una imagen PNG, JPG o WEBP.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setCheckoutError('La captura no debe superar los 4 MB.');
      return;
    }
    setCheckoutError('');
    setVoucherFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => setVoucherBase64(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleCreateExternalOrder = async (providerName) => {
    setCreatingExtOrder(true);
    setCheckoutError('');
    try {
      const endpoint =
        providerName === 'PAYPAL'
          ? '/api/payments/paypal/create-order'
          : '/api/payments/mercadopago/preference';

      const res = await fetch(apiUrl(endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doctorId: bookingDoc?.id,
          couponCode: appliedCoupon?.code || '',
          patientName: patientName.trim()
        })
      });
      const data = await res.json();
      setCreatingExtOrder(false);

      if (!res.ok) {
        setCheckoutError(data.error || `No se pudo iniciar la orden en ${providerName}.`);
        return;
      }

      const orderId =
        providerName === 'PAYPAL'
          ? data.orderId
          : data.externalReference || data.preferenceId;
      const checkoutUrl = data.approveUrl || data.init_point || null;
      setExternalOrder({ ...data, externalOrderId: orderId, checkoutUrl });
      setCopiedExtLink(false);

      if (checkoutUrl) {
        window.open(checkoutUrl, '_blank', 'noopener,noreferrer');
      }
    } catch {
      setCreatingExtOrder(false);
      setCheckoutError('No se pudo conectar con el servicio de pagos.');
    }
  };

  const baseCents = Math.round(Number(bookingDoc?.price || 60) * 100);
  const discountCents = appliedCoupon
    ? Math.round((baseCents * appliedCoupon.discountPercent) / 100)
    : 0;
  const totalCents = Math.max(0, baseCents - discountCents);
  const baseImponibleCents = Math.round(totalCents / 1.18);
  const igvCents = totalCents - baseImponibleCents;

  const basePrice = baseCents / 100;
  const discountAmount = discountCents / 100;
  const totalPayable = totalCents / 100;
  const subtotalAmount = baseImponibleCents / 100;
  const igvAmount = igvCents / 100;

  const cleanCardDigits = cardNumber.replace(/\D/g, '');
  const cardBrandLabel = cleanCardDigits.startsWith('5')
    ? 'MASTERCARD'
    : /^3[47]/.test(cleanCardDigits)
      ? 'AMEX'
      : /^3[068]/.test(cleanCardDigits)
        ? 'DINERS'
        : 'VISA';

  const handleContinueToGateway = (e) => {
    e.preventDefault();
    setCheckoutError('');

    if (XSS_PATTERN.test(patientName) || XSS_PATTERN.test(reason) || /[<>]/.test(patientName) || /[<>]/.test(reason)) {
      setCheckoutError('Por seguridad, no se permite ingresar etiquetas o símbolos especiales en el formulario.');
      return;
    }

    if (docType === 'DNI' && !/^\d{8}$/.test(patientDni.trim())) {
      setCheckoutError('Por favor, revisa tu documento e ingresa exactamente los 8 números del DNI.');
      return;
    }

    if ((docType === 'CE' || docType === 'PASAPORTE') && !/^[A-Za-z0-9-]{6,15}$/.test(patientDni.trim())) {
      setCheckoutError('Ingrese un número de Carnet de Extranjería o Pasaporte válido (6 a 15 caracteres).');
      return;
    }

    if (!/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ.\s-]+$/.test(patientName.trim()) || patientName.trim().length < 4) {
      setCheckoutError('Necesitamos tu nombre completo para registrar tu atención.');
      return;
    }

    if (!/^9\d{8}$/.test(patientPhone.trim())) {
      setCheckoutError('Ingresa un número celular válido de 9 dígitos para contactarte.');
      return;
    }

    if (patientPhone.trim() !== confirmPhone.trim()) {
      setCheckoutError('Los números de teléfono/WhatsApp no coinciden. Revisa que estén bien escritos.');
      return;
    }

    if (!selectedDate || !selectedSlot) {
      setCheckoutError('Seleccione una fecha y un bloque horario de 30 minutos disponible.');
      return;
    }

    const combinedDateTime = `${selectedDate} ${selectedSlot}`;
    setDateTime(combinedDateTime);

    if (XSS_PATTERN.test(clinicalHistory) || /[<>]/.test(clinicalHistory)) {
      setCheckoutError('Por seguridad, no se permite ingresar etiquetas especiales en antecedentes clínicos.');
      return;
    }

    if (!cardHolder) {
      setCardHolder(patientName.trim().toUpperCase());
    }
    if (!yapePhone) {
      setYapePhone(patientPhone.trim());
    }

    setIdempotencyKey(`idem_${bookingDoc.id}_${patientDni.trim()}_${Date.now()}`);
    setCheckoutStep(2);
  };

  const handleProcessGatewayPayment = async (e) => {
    e.preventDefault();
    setCheckoutError('');

    if (invoiceType === 'FACTURA') {
      if (!/^(10|20)\d{9}$/.test(rucNumber.trim())) {
        setCheckoutError('Para emitir Factura Electrónica, ingrese un RUC válido de 11 dígitos (iniciado en 10 o 20).');
        return;
      }
      if (businessName.trim().length < 3 || /[<>]/.test(businessName)) {
        setCheckoutError('Ingrese la Razón Social válida para la Factura Electrónica.');
        return;
      }
    }

    setIsProcessingPayment(true);

    try {
      let activeTokenId = '';

      if (paymentMethod === 'Tarjeta Visa/MC') {
        if (!isValidCardLuhn(cleanCardDigits)) {
          setIsProcessingPayment(false);
          setCheckoutError('El número de tarjeta ingresado no es válido. Verifica los dígitos.');
          return;
        }
        setProcessingText('Validando datos de tarjeta con la entidad financiera...');
        const tokRes = await fetch(apiUrl('/api/payments/tokenize'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            publicKey: PUBLIC_GATEWAY_KEY,
            cardNumber,
            cardExpiry,
            cardCvv,
            cardHolder
          })
        });
        const tokData = await tokRes.json();
        if (!tokRes.ok) {
          setIsProcessingPayment(false);
          setCheckoutError(tokData.error || 'Datos de tarjeta inválidos.');
          return;
        }
        activeTokenId = tokData.tokenId;
      } else if (paymentMethod === 'Yape / Plin') {
        if (!/^9\d{8}$/.test(yapePhone.replace(/\s+/g, ''))) {
          setIsProcessingPayment(false);
          setCheckoutError('Ingrese su número de celular de 9 dígitos desde el cual realizó el Yape / Plin.');
          return;
        }
        if (!/^\d{6,8}$/.test(yapeOtp.trim()) && !voucherBase64) {
          setIsProcessingPayment(false);
          setCheckoutError('Adjunte la captura de su Yape/Plin o ingrese el N° de operación (6 a 8 dígitos).');
          return;
        }
        setProcessingText('Registrando comprobante de transferencia Yape / Plin...');
      } else if (paymentMethod === 'PayPal' || paymentMethod === 'Mercado Pago') {
        if (!externalOrder?.externalOrderId) {
          setIsProcessingPayment(false);
          setCheckoutError(`Primero haz clic en "Pagar en ${paymentMethod}" para abrir la pasarela oficial.`);
          return;
        }
        if (paymentMethod === 'PayPal') {
          setProcessingText('Verificando y capturando el pago en PayPal...');
          const capRes = await fetch(apiUrl('/api/payments/paypal/capture-order'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId: externalOrder.externalOrderId })
          });
          if (!capRes.ok) {
            const capErr = await capRes.json().catch(() => ({}));
            setIsProcessingPayment(false);
            setCheckoutError(capErr.error || 'No se pudo verificar el pago en PayPal.');
            return;
          }
        } else if (paymentMethod === 'Mercado Pago') {
          setProcessingText('Verificando el pago aprobado en Mercado Pago...');
          const verRes = await fetch(apiUrl('/api/payments/mercadopago/verify-order'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ externalReference: externalOrder.externalOrderId })
          });
          if (!verRes.ok) {
            const verErr = await verRes.json().catch(() => ({}));
            setIsProcessingPayment(false);
            setCheckoutError(verErr.error || 'Aún no se confirma el pago en Mercado Pago.');
            return;
          }
        }
      }

      setProcessingText('Confirmando reserva y emitiendo comprobante electrónico...');

      const response = await fetch(apiUrl('/api/payments/checkout'), {
        method: 'POST',
        headers: getRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          patientName: patientName.trim(),
          docType,
          patientDni: patientDni.trim(),
          patientPhone: patientPhone.trim(),
          dateTime: dateTime || `${selectedDate} ${selectedSlot}`,
          reason: reason.trim(),
          clinicalHistory: clinicalHistory.trim(),
          paymentMethod,
          invoiceType,
          rucNumber: rucNumber.trim(),
          businessName: businessName.trim(),
          epsReimbursement: wantsEpsReimbursement ? epsProvider : '',
          couponCode: appliedCoupon?.code || '',
          idempotencyKey,
          tokenId: activeTokenId,
          externalOrderId: externalOrder?.externalOrderId || '',
          paymentDetails: {
            installments,
            yapePhone,
            yapeOtp,
            voucherFileName,
            voucherBase64
          },
          doctor: bookingDoc
        })
      });

      const data = await response.json();

      if (!response.ok) {
        setIsProcessingPayment(false);
        setIdempotencyKey(`idem_${bookingDoc.id}_${patientDni.trim()}_${Date.now()}`);
        setCheckoutError(data.error || 'No pudimos procesar el pago. Inténtalo de nuevo.');
        return;
      }

      if (onAddAppointment && data.appointment) {
        await onAddAppointment(data.appointment);
      }

      setLastBookedAppointment(data.appointment || null);
      setReceiptData(data.receipt);
      setIsProcessingPayment(false);
      setCheckoutStep(3);
      if (onServerOnline) onServerOnline();
    } catch {
      setIsProcessingPayment(false);
      setCheckoutError(
        'Estamos verificando tu pago. Consulta el estado de tu reserva por DNI antes de reintentar.'
      );
      if (onServerError) onServerError();
    }
  };

  const notifyViaWhatsApp = () => {
    if (!receiptData) return;
    const numeroReceptor = '51951131970';
    const msg =
      `Hola Central *VITALIS 360*, soy *${receiptData.patientName}* (${receiptData.docType}: ${receiptData.patientDni}).%0A` +
      `Acabo de confirmar mi teleconsulta con *${receiptData.doctorName}* (${receiptData.specialty}) para el *${receiptData.dateTime}*.%0A` +
      `Comprobante: *${receiptData.transactionId}* (${receiptData.paymentMethod} - S/ ${Number(receiptData.total).toFixed(2)}).%0A` +
      `Quedo atento(a) a la validación. Gracias.`;
    window.open(`https://wa.me/${numeroReceptor}?text=${msg}`, '_blank');
  };

  const openModalForDoctor = (doc) => {
    if (isClinicalStaff) {
      setStaffBlockNotice(true);
      setTimeout(() => setStaffBlockNotice(false), 5000);
      return;
    }
    setBookingDoc(doc);
    setCheckoutStep(1);
    setCheckoutError('');
    setReceiptData(null);
    setLastBookedAppointment(null);
    setExternalOrder(null);
    setCopiedExtLink(false);
  };

  const resetAndCloseModal = () => {
    if (isProcessingPayment) return;
    setBookingDoc(null);
    setCheckoutStep(1);
    setCheckoutError('');
    setReceiptData(null);
    setLastBookedAppointment(null);
    setDocType('DNI');
    setPatientName('');
    setPatientDni('');
    setPatientPhone('');
    setConfirmPhone('');
    setReniecStatus('idle');
    setSelectedDate(getLocalTodayIso());
    setSelectedSlot('');
    setBookedSlots([]);
    setDateTime('');
    setReason('');
    setClinicalHistory('');
    setCardNumber('');
    setCardHolder('');
    setCardExpiry('');
    setCardCvv('');
    setYapePhone('');
    setYapeOtp('');
    setVoucherFileName('');
    setVoucherBase64('');
    setExternalOrder(null);
    setCopiedExtLink(false);
    setCouponInput('');
    setAppliedCoupon(null);
    setCouponFeedback('');
    setInvoiceType('BOLETA');
    setRucNumber('');
    setBusinessName('');
    setWantsEpsReimbursement(false);
  };

  return (
    <section className="directory-section">
      <div className="directory-container">
        <div className="directory-left-col">
          <span className="badge-teal">STAFF MÉDICO COLEGIADO Y VERIFICADO</span>
          <h1 className="directory-title">
            El Directorio Médico<br />(Especialistas + Reserva)<br />con Atención 360
          </h1>
          <p className="directory-description">
            Agenda tu teleconsulta en línea con médicos especialistas acreditados. Identificación rápida con RENIEC y pago seguro con emisión de comprobante electrónico.
          </p>
          <div className="directory-hero-buttons">
            {!isClinicalStaff && (
              <button
                type="button"
                className="btn-solid-teal"
                disabled={loading || fetchError || doctorList.length === 0}
                onClick={() => {
                  if (doctorList[0]) openModalForDoctor(doctorList[0]);
                }}
              >
                Solicitar Cita Rápida
              </button>
            )}
            <button
              type="button"
              className="btn-outline-navy"
              onClick={() => {
                setIsStatusModalOpen(true);
                setStatusResults(null);
                setPrescriptionResults([]);
                setStatusError('');
              }}
            >
              <i className="fas fa-search"></i> Consultar Cita / Receta por DNI
            </button>
          </div>
          {staffBlockNotice && (
            <div className="alert-error" style={{ marginTop: '0.85rem' }}>
              <i className="fas fa-user-md"></i> Estás conectado como personal clínico ({currentUser?.role}). Las reservas de citas son exclusivas para cuentas de pacientes.
            </div>
          )}

          <div ref={filterSectionRef} className="search-filter-card">
            <input
              type="text"
              placeholder="🔍 Buscar por nombre del médico, especialidad o CMP..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="search-input"
            />
            <div className="filter-buttons">
              {specialtyList.map((spec) => (
                <button
                  key={spec}
                  type="button"
                  onClick={() => setSelectedSpecialty(spec)}
                  className={`btn-filter ${selectedSpecialty === spec ? 'active' : ''}`}
                >
                  {spec}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="directory-right-grid">
          {loading ? (
            <>
              <div className="directory-loading-banner">
                <i className="fas fa-circle-notch fa-spin"></i>
                <span>Consultando disponibilidad de médicos especialistas en tiempo real...</span>
              </div>
              {[1, 2, 3, 4].map((item) => (
                <div key={item} className="premium-doctor-card skeleton-doc-card">
                  <div className="card-header-flex">
                    <div className="skeleton-circle"></div>
                    <div className="skeleton-col">
                      <div className="skeleton-bar w-80"></div>
                      <div className="skeleton-bar w-50"></div>
                    </div>
                  </div>
                  <div className="card-divider"></div>
                  <div className="skeleton-bar w-90"></div>
                  <div className="skeleton-bar w-75"></div>
                  <div className="skeleton-bar w-85"></div>
                  <div className="skeleton-btn-bar"></div>
                </div>
              ))}
            </>
          ) : fetchError ? (
            <div className="clinical-sync-card">
              <div className="clinical-sync-icon">
                <i className="fas fa-user-md"></i>
              </div>
              <span className="clinical-sync-pill">SINCRONIZACIÓN DE CONSULTORIOS DIGITALES</span>
              <h3>Estamos actualizando la disponibilidad de nuestros especialistas</h3>
              <p>
                En este momento estamos sincronizando los turnos médicos con nuestra Central de Admisión para mostrarte los horarios actualizados. Este proceso tarda solo unos instantes.
              </p>

              <div className="sync-steps-preview">
                <div className="sync-step-chip">
                  <i className="fas fa-check-circle"></i> Red Clínica VITALIS 360 verificada
                </div>
                <div className="sync-step-chip active">
                  <i className="fas fa-sync-alt fa-spin"></i> Actualizando agenda de consultorios...
                </div>
              </div>

              <div className="sync-card-actions">
                <button type="button" className="btn-solid-teal" onClick={fetchDoctors}>
                  <i className="fas fa-sync-alt"></i> Actualizar disponibilidad ahora
                </button>
              </div>

              <div className="sync-support-footer">
                <span>
                  <i className="fas fa-phone-alt"></i> ¿Urgencia médica o reserva telefónica? Central 24/7:{' '}
                  <strong>+(51) 951 131 970</strong>
                </span>
              </div>
            </div>
          ) : doctorList.length === 0 ? (
            <div className="no-results-box">
              <i className="fas fa-user-md fa-2x"></i>
              <p>No encontramos especialistas disponibles con ese criterio de búsqueda.</p>
              <button
                type="button"
                className="btn-solid-teal"
                onClick={() => {
                  setSearchTerm('');
                  setSelectedSpecialty('Todas');
                }}
              >
                Ver todos los especialistas
              </button>
            </div>
          ) : (
            doctorList.map((doc) => (
              <DoctorCard key={doc.id} doctor={doc} onBook={(d) => openModalForDoctor(d)} />
            ))
          )}
        </div>
      </div>

      {/* MODAL 1: CONSULTAR CITAS Y RECETAS ELECTRÓNICAS POR DNI */}
      {isStatusModalOpen && (
        <div className="modal-overlay" onClick={() => setIsStatusModalOpen(false)}>
          <div className="modal-content status-query-modal" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="modal-close-x" onClick={() => setIsStatusModalOpen(false)}>✕</button>
            <div className="status-modal-header">
              <div className="status-id-circle"><i className="fas fa-id-card"></i></div>
              <h3>Consultar Cita y Receta Médica</h3>
              <p>Ingresa tu número de DNI o documento para verificar tus reservas y recetas electrónicas firmadas.</p>
            </div>

            <form onSubmit={handleSearchAppointmentByDni} className="status-search-bar">
              <input
                type="text"
                maxLength="15"
                placeholder="Ingresa tu DNI (Ej. 74042894)"
                value={statusQueryDni}
                onChange={(e) => setStatusQueryDni(e.target.value)}
              />
              <button type="submit" className="btn-solid-teal" disabled={statusLoading}>
                {statusLoading ? <i className="fas fa-spinner fa-spin"></i> : <><i className="fas fa-search"></i> Buscar</>}
              </button>
            </form>

            {statusError && (
              <div className="gateway-error-banner">
                <i className="fas fa-info-circle"></i>
                <span>{statusError}</span>
              </div>
            )}

            {statusResults && statusResults.length > 0 && (
              <div className="status-tickets-list">
                <h4 className="status-section-title">Citas Programadas ({statusResults.length})</h4>
                {statusResults.map((cita) => (
                  <div key={cita.id} className="status-ticket-card">
                    <div className="status-ticket-top">
                      <span><i className="fas fa-ticket-alt"></i> Comprobante: <code>{cita.transactionId || `B001-${cita.id}`}</code></span>
                      <span className="paid-pill-mini">{cita.paymentStatus || 'CONFIRMADA'}</span>
                    </div>
                    <div className="status-ticket-body">
                      <div><strong>Paciente:</strong> {cita.patientName}</div>
                      <div><strong>Especialista:</strong> {cita.docName} ({cita.docSpecialty})</div>
                      <div><strong>Fecha y Hora:</strong> {cita.dateTime}</div>
                      <div><strong>Medio de Pago:</strong> {cita.paymentMethod} (S/ {Number(cita.amount || 60).toFixed(2)})</div>
                      {cita.epsReimbursement && (
                        <div><strong>Reembolso EPS:</strong> Hoja de liquidación solicitada para {cita.epsReimbursement}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {prescriptionResults && prescriptionResults.length > 0 && (
              <div className="status-tickets-list" style={{ marginTop: 12 }}>
                <h4 className="status-section-title">Recetas Médicas Electrónicas ({prescriptionResults.length})</h4>
                {prescriptionResults.map((rx) => (
                  <div key={rx.id} className="status-ticket-card rx-ticket-card">
                    <div className="status-ticket-top">
                      <span><i className="fas fa-file-prescription"></i> Receta: <code>{rx.prescription_code}</code></span>
                      <button type="button" className="btn-print-mini" onClick={() => window.print()}>
                        <i className="fas fa-print"></i> Imprimir
                      </button>
                    </div>
                    <div className="status-ticket-body">
                      <div><strong>Médico:</strong> {rx.doctor_name} ({rx.doctor_cmp})</div>
                      <div><strong>Diagnóstico:</strong> {rx.diagnosis}</div>
                      <div><strong>Prescripción:</strong> {rx.medications}</div>
                      <div><strong>Indicaciones:</strong> {rx.indications}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 2: RESERVA, VALIDACIÓN RENIEC Y CHECKOUT COMERCIAL */}
      {bookingDoc && (
        <div className="modal-overlay" onClick={resetAndCloseModal}>
          <div className="modal-content gateway-modal" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="modal-close-x" onClick={resetAndCloseModal}>✕</button>

            <div className="checkout-stepper">
              <div className={`stepper-item ${checkoutStep >= 1 ? 'active' : ''} ${checkoutStep > 1 ? 'done' : ''}`}>
                <span className="step-num">{checkoutStep > 1 ? '✓' : '1'}</span>
                <span>1. Datos del Paciente</span>
              </div>
              <div className="stepper-line"></div>
              <div className={`stepper-item ${checkoutStep >= 2 ? 'active' : ''} ${checkoutStep > 2 ? 'done' : ''}`}>
                <span className="step-num">{checkoutStep > 2 ? '✓' : '2'}</span>
                <span>2. Medio de Pago</span>
              </div>
              <div className="stepper-line"></div>
              <div className={`stepper-item ${checkoutStep === 3 ? 'active done' : ''}`}>
                <span className="step-num">3</span>
                <span>3. Comprobante</span>
              </div>
            </div>

            {checkoutError && (
              <div className="gateway-error-banner">
                <i className="fas fa-exclamation-circle"></i>
                <span>{checkoutError}</span>
              </div>
            )}

            {/* PASO 1: IDENTIFICACIÓN DEL PACIENTE */}
            {checkoutStep === 1 && (
              <form onSubmit={handleContinueToGateway}>
                <div className="modal-doc-summary">
                  <img src={bookingDoc.avatar} alt={bookingDoc.name} />
                  <div>
                    <span className="modal-badge">PASO 1 • DATOS DEL PACIENTE Y HORARIO</span>
                    <h2>{bookingDoc.name}</h2>
                    <p>
                      {bookingDoc.specialty} ({bookingDoc.cmp}) • Tarifa:{' '}
                      <strong>S/ {Number(bookingDoc.price || 60).toFixed(2)}</strong>
                    </p>
                  </div>
                </div>

                <div className="doc-type-tabs">
                  {[
                    { id: 'DNI', label: '🇵🇪 DNI (Perú - RENIEC)' },
                    { id: 'CE', label: '🌎 Carnet Extranjería' },
                    { id: 'PASAPORTE', label: '✈️ Pasaporte' }
                  ].map((dt) => (
                    <button
                      key={dt.id}
                      type="button"
                      className={`doc-type-btn ${docType === dt.id ? 'active' : ''}`}
                      onClick={() => handleDocTypeSwitch(dt.id)}
                    >
                      {dt.label}
                    </button>
                  ))}
                </div>

                <div className="form-row-2">
                  <div className="form-group">
                    <label>
                      {docType === 'DNI'
                        ? 'DNI (8 dígitos):'
                        : `N° de ${docType === 'CE' ? 'Carnet de Extranjería' : 'Pasaporte'}:`}
                    </label>
                    <div className="dni-lookup-input-group">
                      <input
                        type="text"
                        required
                        maxLength={docType === 'DNI' ? 8 : 15}
                        placeholder={docType === 'DNI' ? 'Ingresa 8 dígitos' : 'Ej. E00492819'}
                        value={patientDni}
                        onChange={(e) => handleDocumentChange(e.target.value)}
                      />
                      {patientDni && (
                        <button
                          type="button"
                          className="btn-clear-dni"
                          onClick={clearDniField}
                          title="Limpiar documento"
                        >
                          ✕
                        </button>
                      )}
                      {docType === 'DNI' && (
                        <button
                          type="button"
                          className="btn-reniec-search"
                          onClick={() => triggerReniecLookup(patientDni)}
                          disabled={patientDni.length !== 8 || reniecStatus === 'loading'}
                          title="Validar identidad en RENIEC"
                        >
                          {reniecStatus === 'loading' ? (
                            <i className="fas fa-spinner fa-spin"></i>
                          ) : (
                            <i className="fas fa-search"></i>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="form-group">
                    <label>Nombre Completo:</label>
                    <input
                      type="text"
                      required
                      readOnly={docType === 'DNI' && reniecStatus === 'verified'}
                      placeholder={
                        reniecStatus === 'loading'
                          ? 'Verificando identidad...'
                          : 'Nombre completo del paciente'
                      }
                      value={patientName}
                      onChange={(e) => setPatientName(e.target.value.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ.\s-]/g, ''))}
                    />
                  </div>
                </div>

                {docType === 'DNI' && reniecStatus === 'verified' && (
                  <div className="reniec-verified-banner">
                    <i className="fas fa-check-circle"></i>
                    <span>Identidad confirmada automáticamente con el Padrón Oficial RENIEC.</span>
                  </div>
                )}

                {docType !== 'DNI' && (
                  <div className="foreign-doc-banner">
                    <i className="fas fa-globe-americas"></i>
                    <span>
                      <strong>Paciente Extranjero:</strong> Ingrese manualmente su número de documento y nombre completo.
                    </span>
                  </div>
                )}

                <div className="form-row-2">
                  <div className="form-group">
                    <label>Teléfono / WhatsApp (9 dígitos):</label>
                    <input
                      type="tel"
                      required
                      maxLength="9"
                      placeholder="Ej. 951131970"
                      value={patientPhone}
                      onChange={(e) => setPatientPhone(e.target.value.replace(/\D/g, '').slice(0, 9))}
                    />
                  </div>
                  <div className="form-group">
                    <label>Confirmar Teléfono / WhatsApp:</label>
                    <input
                      type="tel"
                      required
                      maxLength="9"
                      placeholder="Repite tu celular"
                      value={confirmPhone}
                      onChange={(e) => setConfirmPhone(e.target.value.replace(/\D/g, '').slice(0, 9))}
                    />
                  </div>
                </div>
                {confirmPhone && patientPhone !== confirmPhone && (
                  <div className="phone-mismatch-warning">
                    <i className="fas fa-exclamation-triangle"></i> Los números de teléfono no coinciden. Revisa que estén bien escritos.
                  </div>
                )}

                <div className="form-row-2">
                  <div className="form-group">
                    <label>Fecha de Teleconsulta:</label>
                    <input
                      type="date"
                      required
                      min={minDate}
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label>Síntomas o Motivo de Consulta:</label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. Fiebre, control general..."
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label>
                    Horario Disponible (Bloques de 30 min — {bookingDoc.name}):
                  </label>
                  {loadingSlots ? (
                    <div className="slots-loading">
                      <i className="fas fa-circle-notch fa-spin"></i> Consultando horarios disponibles...
                    </div>
                  ) : (
                    <div className="slots-grid">
                      {TIME_SLOTS_30M.map((slot) => {
                        const isOccupied = bookedSlots.includes(slot);
                        const isPastToday =
                          selectedDate === minDate &&
                          new Date(`${selectedDate}T${slot}:00`) < new Date();
                        const disabled = isOccupied || isPastToday;
                        return (
                          <button
                            key={slot}
                            type="button"
                            disabled={disabled}
                            className={`slot-btn ${selectedSlot === slot ? 'selected' : ''} ${isOccupied ? 'occupied' : ''}`}
                            onClick={() => setSelectedSlot(slot)}
                            title={isOccupied ? 'Horario ya reservado' : `Reservar ${slot} (30 min)`}
                          >
                            {slot}
                            {isOccupied && <small>Ocupado</small>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="form-group">
                  <label>Antecedentes Clínicos (Opcional — Alergias, enfermedades o medicación actual):</label>
                  <textarea
                    rows="2"
                    className="clinical-textarea"
                    placeholder="Ej. Alergia a penicilina, hipertensión controlada, toma losartán 50mg..."
                    value={clinicalHistory}
                    onChange={(e) => setClinicalHistory(e.target.value)}
                  />
                </div>

                <div className="modal-actions">
                  <button type="button" className="btn-cancel" onClick={resetAndCloseModal}>
                    Cancelar
                  </button>
                  <button type="submit" className="btn-confirm">
                    Continuar al Pago <i className="fas fa-lock"></i>
                  </button>
                </div>
              </form>
            )}

            {/* PASO 2: CHECKOUT COMERCIAL LIMPIO */}
            {checkoutStep === 2 && (
              <form onSubmit={handleProcessGatewayPayment} className="gateway-form">
                <div className="gateway-header-strip">
                  <div>
                    <span className="gateway-secure-badge">
                      <i className="fas fa-lock"></i> PAGO SEGURO EN LÍNEA VITALIS 360
                    </span>
                    <h4>Selecciona tu Medio de Pago</h4>
                  </div>
                  <div className="gateway-total-chip">
                    <span>Total a Pagar</span>
                    <strong>S/ {totalPayable.toFixed(2)}</strong>
                  </div>
                </div>

                <div className="coupon-and-invoice-bar">
                  <div className="coupon-input-group">
                    <input
                      type="text"
                      placeholder="Código promocional (Opcional)"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    />
                    <button type="button" onClick={handleApplyCoupon}>Aplicar</button>
                  </div>
                  <div className="sunat-toggle-btns">
                    <button
                      type="button"
                      className={invoiceType === 'BOLETA' ? 'active' : ''}
                      onClick={() => setInvoiceType('BOLETA')}
                    >
                      Boleta
                    </button>
                    <button
                      type="button"
                      className={invoiceType === 'FACTURA' ? 'active' : ''}
                      onClick={() => setInvoiceType('FACTURA')}
                    >
                      Factura RUC
                    </button>
                  </div>
                </div>
                {couponFeedback && <div className="coupon-feedback-msg">{couponFeedback}</div>}

                {invoiceType === 'FACTURA' && (
                  <div className="form-row-2 factura-fields-box">
                    <div className="form-group">
                      <label>N° de RUC (11 dígitos):</label>
                      <input
                        type="text"
                        required
                        maxLength="11"
                        placeholder="Ej. 20554891231"
                        value={rucNumber}
                        onChange={(e) => setRucNumber(e.target.value.replace(/\D/g, '').slice(0, 11))}
                      />
                    </div>
                    <div className="form-group">
                      <label>Razón Social:</label>
                      <input
                        type="text"
                        required
                        placeholder="Ej. CLÍNICA EMPRESARIAL S.A.C."
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {/* 4 MEDIOS DE PAGO COMERCIALES REALES */}
                <div className="payment-selector four-methods">
                  {[
                    { id: 'Tarjeta Visa/MC', icon: 'fa-credit-card', label: 'Tarjeta Crédito / Débito' },
                    { id: 'Yape / Plin', icon: 'fa-qrcode', label: 'Yape / Plin' },
                    { id: 'Mercado Pago', icon: 'fa-handshake', label: 'Mercado Pago' },
                    { id: 'PayPal', icon: 'fa-globe', label: 'PayPal' }
                  ].map((m) => (
                    <button
                      type="button"
                      key={m.id}
                      className={`payment-option ${paymentMethod === m.id ? 'selected' : ''}`}
                      onClick={() => {
                        setPaymentMethod(m.id);
                        setCheckoutError('');
                        if (m.id === 'PayPal' || m.id === 'Mercado Pago') {
                          setExternalOrder(null);
                          setCopiedExtLink(false);
                        }
                      }}
                    >
                      <i className={`fas ${m.icon}`}></i>
                      <span>{m.label}</span>
                    </button>
                  ))}
                </div>

                {/* 1. TARJETA DE CRÉDITO / DÉBITO (VALIDACIÓN LUHN REAL) */}
                {paymentMethod === 'Tarjeta Visa/MC' && (
                  <div className="gateway-method-panel">
                    <div className="visual-credit-card">
                      <div className="vcc-top">
                        <span className="vcc-chip"></span>
                        <span className="vcc-brand">{cardBrandLabel}</span>
                      </div>
                      <div className="vcc-number">{cardNumber || '•••• •••• •••• ••••'}</div>
                      <div className="vcc-bottom">
                        <div>
                          <small>TITULAR</small>
                          <strong>{cardHolder || 'NOMBRE DEL TITULAR'}</strong>
                        </div>
                        <div>
                          <small>VENCE</small>
                          <strong>{cardExpiry || 'MM/AA'}</strong>
                        </div>
                      </div>
                    </div>

                    <div className="form-group">
                      <label>Número de Tarjeta:</label>
                      <input
                        type="text"
                        required
                        placeholder="Ingresa los 16 dígitos de tu tarjeta"
                        value={cardNumber}
                        onChange={(e) => handleCardNumberChange(e.target.value)}
                      />
                    </div>

                    <div className="form-row-3">
                      <div className="form-group">
                        <label>Vencimiento:</label>
                        <input
                          type="text"
                          required
                          placeholder="MM/AA"
                          maxLength="5"
                          value={cardExpiry}
                          onChange={(e) => handleExpiryChange(e.target.value)}
                        />
                      </div>
                      <div className="form-group">
                        <label>CVC / CVV:</label>
                        <input
                          type="password"
                          required
                          placeholder="•••"
                          maxLength="4"
                          value={cardCvv}
                          onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        />
                      </div>
                      <div className="form-group">
                        <label>Cuotas:</label>
                        <select value={installments} onChange={(e) => setInstallments(e.target.value)}>
                          <option value="1">Directo (Sin interés)</option>
                          <option value="3">3 cuotas</option>
                          <option value="6">6 cuotas</option>
                        </select>
                      </div>
                    </div>

                    <div className="form-group">
                      <label>Nombre impreso en la tarjeta:</label>
                      <input
                        type="text"
                        required
                        placeholder="COMO APARECE EN LA TARJETA"
                        value={cardHolder}
                        onChange={(e) => setCardHolder(e.target.value.toUpperCase())}
                      />
                    </div>
                  </div>
                )}

                {/* 2. YAPE / PLIN REAL (951 131 970 + SUBIDA REAL DE CAPTURA) */}
                {paymentMethod === 'Yape / Plin' && (
                  <div className="gateway-method-panel">
                    <div className="yape-qr-box">
                      <div className="qr-svg-wrapper">
                        <svg viewBox="0 0 100 100" className="qr-code-svg">
                          <rect width="100" height="100" fill="#ffffff" />
                          <rect x="8" y="8" width="26" height="26" fill="none" stroke="#7400b8" strokeWidth="6" />
                          <rect x="16" y="16" width="10" height="10" fill="#7400b8" />
                          <rect x="66" y="8" width="26" height="26" fill="none" stroke="#7400b8" strokeWidth="6" />
                          <rect x="74" y="16" width="10" height="10" fill="#7400b8" />
                          <rect x="8" y="66" width="26" height="26" fill="none" stroke="#7400b8" strokeWidth="6" />
                          <rect x="16" y="74" width="10" height="10" fill="#7400b8" />
                          <rect x="42" y="12" width="6" height="18" fill="#109b83" />
                          <rect x="52" y="20" width="8" height="8" fill="#7400b8" />
                          <rect x="40" y="40" width="20" height="20" rx="4" fill="#109b83" />
                          <rect x="14" y="44" width="18" height="6" fill="#7400b8" />
                          <rect x="68" y="44" width="22" height="6" fill="#7400b8" />
                          <rect x="44" y="68" width="12" height="22" fill="#7400b8" />
                          <rect x="66" y="66" width="10" height="10" fill="#109b83" />
                          <rect x="80" y="78" width="12" height="12" fill="#7400b8" />
                        </svg>
                      </div>
                      <div className="yape-instructions">
                        <span className="yape-tag">NÚMERO OFICIAL YAPE / PLIN</span>
                        <h4 className="yape-official-phone">
                          <i className="fas fa-mobile-alt"></i> {gatewayConfig.yapeNumber || '951 131 970'}
                        </h4>
                        <p>
                          <strong>Titular: VITALIS 360 / Admisión Clínica</strong><br />
                          Realiza el pago de <strong>S/ {totalPayable.toFixed(2)}</strong> al número <strong>951 131 970</strong> y adjunta la captura de pantalla de tu constancia.
                        </p>
                      </div>
                    </div>

                    <div className="form-row-2">
                      <div className="form-group">
                        <label>Tu Celular Yape / Plin (9 dígitos):</label>
                        <input
                          type="text"
                          required
                          maxLength="9"
                          placeholder="Ej. 987654321"
                          value={yapePhone}
                          onChange={(e) => setYapePhone(e.target.value.replace(/\D/g, '').slice(0, 9))}
                        />
                      </div>
                      <div className="form-group">
                        <label>N° de Operación (Opcional si subes captura):</label>
                        <input
                          type="text"
                          maxLength="8"
                          placeholder="6 a 8 dígitos"
                          value={yapeOtp}
                          onChange={(e) => setYapeOtp(e.target.value.replace(/\D/g, '').slice(0, 8))}
                        />
                      </div>
                    </div>

                    <div className="form-group">
                      <label><i className="fas fa-paperclip"></i> Adjuntar Captura de Pago (PNG / JPG):</label>
                      <input
                        type="file"
                        accept="image/png, image/jpeg, image/jpg, image/webp"
                        onChange={handleVoucherFileChange}
                      />
                      {voucherBase64 && (
                        <div className="voucher-preview-row">
                          <img src={voucherBase64} alt="Vista previa comprobante" className="voucher-thumb-img" />
                          <small className="voucher-attached-ok">
                            <i className="fas fa-check-circle"></i> Captura lista para verificación: <strong>{voucherFileName}</strong>
                          </small>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 3. MERCADO PAGO Y 4. PAYPAL */}
                {(paymentMethod === 'PayPal' || paymentMethod === 'Mercado Pago') && (
                  <div className="gateway-method-panel">
                    <div className="external-gateway-card">
                      <div className="ext-gw-header">
                        <strong>
                          {paymentMethod === 'PayPal' ? 'Pago Seguro con PayPal' : 'Mercado Pago Checkout Pro'}
                        </strong>
                        <span>
                          {paymentMethod === 'PayPal'
                            ? gatewayConfig.paypalEnabled ? 'Conectado en Vivo' : 'Orden de Pago'
                            : gatewayConfig.mercadoPagoEnabled ? 'Conectado en Vivo' : 'Orden de Pago'}
                        </span>
                      </div>
                      <p className="ext-gw-desc">
                        {paymentMethod === 'PayPal'
                          ? 'Paga de forma segura con tu cuenta PayPal o tarjeta internacional en Dólares (USD).'
                          : 'Paga con tu cuenta de Mercado Pago, tarjetas guardadas o saldo disponible en Mercado Libre Perú.'}
                      </p>

                      <div className="ext-steps-flow">
                        <button
                          type="button"
                          className={`btn-ext-step ${externalOrder ? 'done' : ''}`}
                          disabled={creatingExtOrder}
                          onClick={() =>
                            handleCreateExternalOrder(paymentMethod === 'PayPal' ? 'PAYPAL' : 'MERCADOPAGO')
                          }
                        >
                          {creatingExtOrder
                            ? 'Conectando con la pasarela...'
                            : externalOrder
                              ? `✓ Pasarela abierta (${externalOrder.externalOrderId})`
                              : `1. Pagar en ${paymentMethod} (Abrir Pasarela Oficial)`}
                        </button>

                        {externalOrder?.checkoutUrl && (
                          <div className="ext-link-actions">
                            <a
                              href={externalOrder.checkoutUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn-ext-link-secondary"
                            >
                              <i className="fas fa-external-link-alt"></i> Abrir pasarela de nuevo
                            </a>
                            <button
                              type="button"
                              className="btn-ext-link-secondary"
                              onClick={() => {
                                navigator.clipboard?.writeText(externalOrder.checkoutUrl);
                                setCopiedExtLink(true);
                                setTimeout(() => setCopiedExtLink(false), 2500);
                              }}
                            >
                              <i className="far fa-copy"></i>{' '}
                              {copiedExtLink ? '¡Enlace copiado!' : 'Copiar enlace (Incógnito)'}
                            </button>
                          </div>
                        )}

                        {externalOrder && (
                          <p className="ext-verify-hint">
                            <i className="fas fa-info-circle"></i> Completa el pago en la ventana de{' '}
                            <strong>{paymentMethod}</strong> y luego haz clic abajo en{' '}
                            <strong>"Verificar Pago Real y Confirmar Reserva"</strong>.
                          </p>
                        )}
                      </div>

                      {externalOrder && (
                        <div className="ext-order-meta">
                          <span>Referencia: <code>{externalOrder.externalOrderId}</code></span>
                          <span>
                            Importe: <strong>S/ {externalOrder.amountSoles} {externalOrder.amountUsd ? `(USD $${externalOrder.amountUsd})` : ''}</strong>
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* OPCIÓN PROFESIONAL REAL PARA SEGURO EPS (HOJA DE LIQUIDACIÓN PARA REEMBOLSO) */}
                <div className="eps-reimbursement-box">
                  <label className="eps-check-label">
                    <input
                      type="checkbox"
                      checked={wantsEpsReimbursement}
                      onChange={(e) => setWantsEpsReimbursement(e.target.checked)}
                    />
                    <span>Solicitar <strong>Hoja de Liquidación Médica</strong> para reembolso en mi Seguro / EPS</span>
                  </label>
                  {wantsEpsReimbursement && (
                    <div className="eps-select-inline">
                      <select value={epsProvider} onChange={(e) => setEpsProvider(e.target.value)}>
                        <option value="Rímac EPS">Rímac EPS</option>
                        <option value="Pacífico Salud">Pacífico Salud EPS</option>
                        <option value="Mapfre Perú">Mapfre Salud</option>
                        <option value="Sanitas EPS">Sanitas Perú</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="tax-breakdown-card">
                  <div className="tax-row">
                    <span>Consulta Médica ({bookingDoc.specialty}):</span>
                    <span>S/ {basePrice.toFixed(2)}</span>
                  </div>
                  {discountAmount > 0 && (
                    <div className="tax-row discount">
                      <span>{appliedCoupon?.label}:</span>
                      <span>- S/ {discountAmount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="tax-row">
                    <span>Op. Gravada (Subtotal):</span>
                    <span>S/ {subtotalAmount.toFixed(2)}</span>
                  </div>
                  <div className="tax-row">
                    <span>I.G.V. Incluido (18%):</span>
                    <span>S/ {igvAmount.toFixed(2)}</span>
                  </div>
                  <div className="tax-row total">
                    <strong>Total a Pagar:</strong>
                    <strong>S/ {totalPayable.toFixed(2)}</strong>
                  </div>
                </div>

                {isProcessingPayment ? (
                  <div className="gateway-processing-box">
                    <i className="fas fa-circle-notch fa-spin"></i>
                    <div>
                      <strong>Procesando tu pago...</strong>
                      <span>{processingText}</span>
                    </div>
                  </div>
                ) : (
                  <div className="modal-actions">
                    <button type="button" className="btn-cancel" onClick={() => setCheckoutStep(1)}>
                      <i className="fas fa-arrow-left"></i> Volver
                    </button>
                    <button type="submit" className="btn-confirm gateway-pay-btn">
                      <i className="fas fa-shield-alt"></i>{' '}
                      {paymentMethod === 'PayPal' || paymentMethod === 'Mercado Pago'
                        ? `Verificar Pago Real y Confirmar (S/ ${totalPayable.toFixed(2)})`
                        : `Pagar S/ ${totalPayable.toFixed(2)} y Confirmar`}
                    </button>
                  </div>
                )}
              </form>
            )}

            {/* PASO 3: COMPROBANTE ELECTRÓNICO LIMPIO */}
            {checkoutStep === 3 && receiptData && (
              <div className="success-message">
                <div id="printable-receipt-sheet" className="printable-document">
                <div className="success-icon-circle"><i className="fas fa-check"></i></div>
                <span className="voucher-pill">
                  {receiptData.invoiceType === 'FACTURA' ? 'FACTURA ELECTRÓNICA' : 'BOLETA ELECTRÓNICA'} •{' '}
                  {receiptData.transactionId}
                </span>
                <h2>¡Reserva Confirmada con Éxito!</h2>
                <p>
                  Tu teleconsulta con <strong>{bookingDoc.name}</strong> quedó programada para el{' '}
                  <strong>{receiptData.dateTime}</strong> (duración: <strong>30 minutos</strong>).
                </p>

                <div className="ticket-summary">
                  <div>
                    <span>N° de Comprobante:</span>
                    <strong><code>{receiptData.transactionId}</code></strong>
                  </div>
                  <div>
                    <span>Fecha de Emisión:</span>
                    <strong>{receiptData.issuedAt}</strong>
                  </div>
                  <div>
                    <span>Paciente:</span>
                    <strong>
                      {receiptData.patientName} ({receiptData.docType}: {receiptData.patientDni})
                    </strong>
                  </div>
                  {receiptData.invoiceType === 'FACTURA' && (
                    <div>
                      <span>RUC / Razón Social:</span>
                      <strong>{receiptData.rucNumber} - {receiptData.businessName}</strong>
                    </div>
                  )}
                  <div>
                    <span>Especialista:</span>
                    <strong>{receiptData.doctorName} ({receiptData.specialty})</strong>
                  </div>
                  <div>
                    <span>Medio de Pago:</span>
                    <strong>
                      {receiptData.paymentMethod}{' '}
                      {receiptData.cardLast4 ? `(•••• ${receiptData.cardLast4})` : ''}
                    </strong>
                  </div>
                  {receiptData.epsReimbursement && (
                    <div>
                      <span>Reembolso EPS:</span>
                      <strong>Liquidación adjunta para {receiptData.epsReimbursement}</strong>
                    </div>
                  )}
                  <div className="ticket-divider"></div>
                  {Number(receiptData.discount) > 0 && (
                    <div>
                      <span>Descuento Aplicado:</span>
                      <span className="paid-tag">- S/ {Number(receiptData.discount).toFixed(2)}</span>
                    </div>
                  )}
                  <div>
                    <span>Op. Gravada (Subtotal):</span>
                    <span>S/ {Number(receiptData.subtotal).toFixed(2)}</span>
                  </div>
                  <div>
                    <span>I.G.V. (18%):</span>
                    <span>S/ {Number(receiptData.igv).toFixed(2)}</span>
                  </div>
                  <div className="ticket-total-row">
                    <span>IMPORTE TOTAL PAGADO:</span>
                    <strong className="paid-tag">S/ {Number(receiptData.total).toFixed(2)}</strong>
                  </div>
                </div>
                </div>

                <div className="voucher-extra-buttons no-print">
                  <button
                    type="button"
                    className="btn-whatsapp-notify"
                    onClick={notifyViaWhatsApp}
                  >
                    <i className="fab fa-whatsapp"></i> Enviar Constancia por WhatsApp
                  </button>
                  <button
                    type="button"
                    className="btn-print-voucher"
                    onClick={() => printPaymentReceipt(receiptData)}
                  >
                    <i className="fas fa-print"></i> Imprimir PDF
                  </button>
                </div>

                <div className="success-actions no-print">
                  <button
                    type="button"
                    className="btn-cancel"
                    onClick={() => {
                      resetAndCloseModal();
                      if (onOpenDrawer) onOpenDrawer();
                    }}
                  >
                    Ver en Mis Citas
                  </button>
                  <button
                    type="button"
                    className="btn-confirm"
                    onClick={() => {
                      const d = bookingDoc;
                      const aptObj = lastBookedAppointment;
                      resetAndCloseModal();
                      navigate('/chat', { state: { activeDoctor: d, activeAppointment: aptObj } });
                    }}
                  >
                    Ingresar a Sala de Consulta <i className="fas fa-arrow-right"></i>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};

export default DoctorDirectory;
