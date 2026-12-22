// backend/routes/api.js
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
let nodemailer = null;
try {
  nodemailer = require('nodemailer');
} catch {}
const { body, validationResult } = require('express-validator');
const { pool } = require('../models/db');
const { verifyToken, authorizeRoles, getJwtSecret } = require('../middleware/auth');
const { generateMedicalAiResponse, lookupDniReniec } = require('../services/medicalAiAndReniec');

const router = express.Router();
const DB_JSON_PATH = path.join(__dirname, '..', 'data', 'db.json');

// =====================================================
// MEMORIA TRANSACCIONAL E-COMMERCE Y VALIDACIÓN LUHN
// =====================================================
const singleUseTokens = new Map();
const idempotencyStore = new Map();
const processedWebhooks = new Set();
const antifraudTracker = new Map();
const verifiedExternalOrders = new Set();
const passwordResetCodes = new Map();
const liveDoctorRooms = new Set();

function normalizeDoctorName(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(dra?|doctor|doctora)\.?\s*/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isStrongPassword(pwd) {
  const s = String(pwd || '');
  return (
    s.length >= 8 &&
    /[A-Z]/.test(s) &&
    /[a-z]/.test(s) &&
    /\d/.test(s) &&
    /[^A-Za-z0-9]/.test(s)
  );
}

const VALID_COUPONS = {
  BIENVENIDA10: { code: 'BIENVENIDA10', discountPercent: 10, label: 'Cupón BIENVENIDA10 (-10%)' },
  SALUD15: { code: 'SALUD15', discountPercent: 15, label: 'Cupón SALUD15 (-15%)' },
  VITALIS20: { code: 'VITALIS20', discountPercent: 20, label: 'Cupón VITALIS20 (-20%)' }
};

// Algoritmo estándar Luhn (Mod 10) para validar tarjetas reales
function isValidLuhn(cardNumberStr) {
  const digits = String(cardNumberStr || '').replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = parseInt(digits.charAt(i), 10);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function detectCardBrand(digits) {
  if (/^4/.test(digits)) return 'VISA';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'MASTERCARD';
  if (/^3[47]/.test(digits)) return 'AMEX';
  if (/^3(0[0-5]|[68])/.test(digits)) return 'DINERS CLUB';
  return 'TARJETA';
}

function calculateServerTotalsInCents({ basePriceSoles, couponCode }) {
  const subtotalCents = Math.round(Number(basePriceSoles || 60) * 100);
  let discountCents = 0;
  let appliedCoupon = null;

  if (couponCode && VALID_COUPONS[couponCode.toUpperCase()]) {
    appliedCoupon = VALID_COUPONS[couponCode.toUpperCase()];
    discountCents = Math.round((subtotalCents * appliedCoupon.discountPercent) / 100);
  }

  const totalCents = Math.max(0, subtotalCents - discountCents);
  const baseImponibleCents = Math.round(totalCents / 1.18);
  const igvCents = totalCents - baseImponibleCents;

  return {
    subtotalCents,
    discountCents,
    baseImponibleCents,
    igvCents,
    totalCents,
    appliedCoupon,
    subtotalSoles: Number((subtotalCents / 100).toFixed(2)),
    discountSoles: Number((discountCents / 100).toFixed(2)),
    baseImponibleSoles: Number((baseImponibleCents / 100).toFixed(2)),
    igvSoles: Number((igvCents / 100).toFixed(2)),
    totalSoles: Number((totalCents / 100).toFixed(2))
  };
}

// Helper para leer usuario autenticado opcional (sin bloquear visitantes anónimos)
function getOptionalUser(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  try {
    return jwt.verify(authHeader.split(' ')[1], getJwtSecret());
  } catch {
    return null;
  }
}

// =====================================================
// 0. SEGURIDAD ANTI-XSS / ANTI-INYECCIÓN DE SCRIPTS
// =====================================================
const XSS_REGEX = /<\s*\/?\s*script\b[^>]*>|<[^>]+>|javascript:|onerror\s*=|onload\s*=/i;

const containsMaliciousTags = (value) => {
  if (typeof value === 'string') {
    if (value.startsWith('data:image/')) return false; // Permitir imagen base64 validada de voucher
    return XSS_REGEX.test(value) || value.includes('<') || value.includes('>');
  }
  if (value && typeof value === 'object') {
    return Object.values(value).some(containsMaliciousTags);
  }
  return false;
};

router.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && containsMaliciousTags(req.body)) {
    return res.status(400).json({
      error: 'Por motivos de seguridad clínica, no se permite ingresar etiquetas HTML o código ejecutable en los formularios.'
    });
  }
  next();
});

const noHtmlTags = (fieldName) =>
  body(fieldName).custom((val) => {
    if (typeof val === 'string' && (XSS_REGEX.test(val) || val.includes('<') || val.includes('>'))) {
      throw new Error('El campo ingresado contiene caracteres no permitidos por seguridad.');
    }
    return true;
  });

const validateRequest = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: errors.array()[0].msg });
  }
  next();
};

// =====================================================
// 0.5. HEALTHCHECK Y CONSULTA DE IDENTIDAD RENIEC
// =====================================================
router.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({
      status: 'online',
      database: 'connected',
      environment: process.env.NODE_ENV || 'development',
      service: 'VITALIS 360 Central Médica',
      timestamp: new Date().toISOString()
    });
  } catch {
    res.status(503).json({
      status: 'degraded',
      database: 'disconnected',
      environment: process.env.NODE_ENV || 'development',
      service: 'VITALIS 360 Central Médica',
      error: 'Servicio temporalmente en mantenimiento'
    });
  }
});

router.get('/reniec/:dni', async (req, res) => {
  try {
    const result = await lookupDniReniec(req.params.dni);
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message || 'No se pudo validar el DNI ingresado.' });
  }
});

router.post('/reniec', async (req, res) => {
  try {
    const { dni } = req.body;
    const result = await lookupDniReniec(dni);
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({ success: false, message: err.message || 'DNI inválido' });
  }
});

// =====================================================
// 1. AUTENTICACIÓN DE USUARIOS (LOGIN Y ROLES BLINDADOS)
// =====================================================

// Registro público: SIEMPRE crea cuentas con rol 'paciente' (Evita escalada de privilegios)
router.post(
  '/auth/register',
  [
    body('name')
      .trim()
      .notEmpty().withMessage('El nombre completo es obligatorio')
      .isLength({ min: 3, max: 100 }).withMessage('El nombre debe tener entre 3 y 100 caracteres')
      .matches(/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s-]+$/).withMessage('El nombre y apellido solo pueden contener letras y espacios (sin números ni símbolos)'),
    noHtmlTags('name'),
    body('email').trim().isEmail().withMessage('Ingrese un correo electrónico válido'),
    body('password')
      .custom((val) => isStrongPassword(val))
      .withMessage('La contraseña debe tener mínimo 8 caracteres, una mayúscula, una minúscula, un número y un símbolo (ej. @, #, $)')
  ],
  validateRequest,
  async (req, res) => {
    try {
      const { name, email, password } = req.body;
      const userRole = 'paciente';

      const [existing] = await pool.execute('SELECT id FROM users WHERE email = ?', [email.toLowerCase()]);
      if (existing.length > 0) {
        return res.status(400).json({ error: 'Este correo electrónico ya se encuentra asociado a una cuenta activa.' });
      }

      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(password, salt);

      const [result] = await pool.execute(
        'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
        [name.trim(), email.toLowerCase(), passwordHash, userRole]
      );

      const user = { id: result.insertId, name: name.trim(), email: email.toLowerCase(), role: userRole };
      const token = jwt.sign(user, getJwtSecret(), { expiresIn: '8h' });

      res.status(201).json({ token, user });
    } catch {
      res.status(500).json({ error: 'No se pudo completar el registro en este momento. Intente nuevamente.' });
    }
  }
);

// Creación y listado de cuentas administrativas o de médicos (SOLO Dirección Médica 'admin')
router.get('/admin/users', verifyToken, authorizeRoles('admin'), async (req, res) => {
  try {
    const [rows] = await pool.execute(
      "SELECT id, name, email, role, doctor_id AS doctorId, created_at FROM users WHERE role IN ('admin', 'doctor') ORDER BY id DESC"
    );
    res.status(200).json(rows);
  } catch {
    res.status(500).json({ error: 'No se pudieron consultar las cuentas institucionales.' });
  }
});

router.post(
  '/admin/users',
  verifyToken,
  authorizeRoles('admin'),
  [
    body('name')
      .trim()
      .notEmpty().withMessage('El nombre completo es obligatorio')
      .matches(/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ.\s-]+$/).withMessage('El nombre solo debe contener letras y espacios'),
    body('email').trim().isEmail().withMessage('Ingrese un correo electrónico válido'),
    body('password').isLength({ min: 6 }).withMessage('La contraseña debe tener al menos 6 caracteres'),
    body('role').isIn(['doctor', 'admin']).withMessage('El rol debe ser doctor o admin'),
    body('doctorId').optional({ nullable: true, checkFalsy: true }).isInt().withMessage('Especialista inválido')
  ],
  validateRequest,
  async (req, res) => {
    try {
      const { name, email, password, role, doctorId } = req.body;
      const [existing] = await pool.execute('SELECT id FROM users WHERE email = ?', [email.toLowerCase()]);
      if (existing.length > 0) {
        return res.status(400).json({ error: 'El correo ya está registrado.' });
      }

      let resolvedDoctorId = null;
      if (role === 'doctor') {
        if (doctorId) {
          resolvedDoctorId = Number(doctorId);
        } else {
          const [allDocs] = await pool.query('SELECT id, name FROM doctors');
          const normTarget = normalizeDoctorName(name);
          const matched = allDocs.find((d) => normalizeDoctorName(d.name) === normTarget);
          if (matched) resolvedDoctorId = matched.id;
        }
      }

      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(password, salt);
      const [result] = await pool.execute(
        'INSERT INTO users (name, email, password_hash, role, doctor_id) VALUES (?, ?, ?, ?, ?)',
        [name.trim(), email.toLowerCase(), passwordHash, role, resolvedDoctorId]
      );
      res.status(201).json({
        id: result.insertId,
        name: name.trim(),
        email: email.toLowerCase(),
        role,
        doctorId: resolvedDoctorId
      });
    } catch {
      res.status(500).json({ error: 'No se pudo crear la cuenta institucional.' });
    }
  }
);

router.post(
  '/auth/login',
  [
    body('email').trim().isEmail().withMessage('Ingrese un correo electrónico válido'),
    body('password').notEmpty().withMessage('Ingrese su contraseña')
  ],
  validateRequest,
  async (req, res) => {
    try {
      const { email, password } = req.body;
      const [rows] = await pool.execute('SELECT * FROM users WHERE email = ?', [email.toLowerCase()]);

      if (rows.length === 0) {
        return res.status(401).json({ error: 'No encontramos una cuenta registrada con ese correo electrónico.' });
      }

      const dbUser = rows[0];
      const validPassword = await bcrypt.compare(password, dbUser.password_hash);
      if (!validPassword) {
        return res.status(401).json({ error: 'La contraseña ingresada es incorrecta.' });
      }

      const user = { id: dbUser.id, name: dbUser.name, email: dbUser.email, role: dbUser.role };
      const token = jwt.sign(user, getJwtSecret(), { expiresIn: '8h' });

      res.status(200).json({ token, user });
    } catch {
      res.status(500).json({ error: 'El servicio de autenticación no está disponible temporalmente.' });
    }
  }
);

// Recuperación de contraseña con código temporal de 6 dígitos
router.post(
  '/auth/forgot-password',
  [body('email').trim().isEmail().withMessage('Ingrese un correo electrónico válido')],
  validateRequest,
  async (req, res) => {
    try {
      const cleanEmail = String(req.body.email || '').trim().toLowerCase();
      const [rows] = await pool.execute('SELECT id, name FROM users WHERE email = ?', [cleanEmail]);
      if (rows.length === 0) {
        return res.status(404).json({ error: 'No encontramos una cuenta registrada con ese correo electrónico.' });
      }
      const code = String(Math.floor(100000 + Math.random() * 900000));
      passwordResetCodes.set(cleanEmail, {
        code,
        expiresAt: Date.now() + 10 * 60 * 1000
      });

      const smtpUser = String(process.env.SMTP_USER || '').trim();
      const smtpPass = String(process.env.SMTP_PASS || '').replace(/\s+/g, '');
      const brevoKey = String(process.env.BREVO_API_KEY || '').trim();

      const emailHtml = `
        <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
          <h2 style="color:#0b2638;margin-top:0;">VITALIS 360 — Recuperación de Contraseña</h2>
          <p style="color:#475569;">Hola <strong>${rows[0].name}</strong>,</p>
          <p style="color:#475569;">Recibimos una solicitud para restablecer tu contraseña. Usa este código de verificación (válido por 10 minutos):</p>
          <div style="background:#ecfdf5;border:1px solid #6ee7b7;color:#065f46;font-size:28px;font-weight:800;letter-spacing:6px;text-align:center;padding:14px;border-radius:10px;margin:18px 0;">
            ${code}
          </div>
          <p style="color:#64748b;font-size:12px;">Si no solicitaste este cambio, puedes ignorar este mensaje de forma segura.</p>
        </div>
      `;

      // 1. Envío vía API HTTPS (Brevo) — nunca es bloqueado por Render Free Tier
      if (brevoKey) {
        try {
          const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: {
              'api-key': brevoKey,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              sender: { name: 'VITALIS 360 Clínica Digital', email: smtpUser || 'no-reply@vitalis360salud.xyz' },
              to: [{ email: cleanEmail, name: rows[0].name }],
              subject: 'Código de recuperación de contraseña — VITALIS 360',
              htmlContent: emailHtml
            })
          });
          if (brevoRes.ok) {
            return res.status(200).json({
              message: 'Te enviamos un código de 6 dígitos a tu correo electrónico. Revisa tu bandeja de entrada o Spam.',
              emailSent: true
            });
          }
        } catch (err) {
          console.warn('⚠️ Fallo enviando por Brevo API:', err.message);
        }
      }

      // 2. Envío SMTP tradicional (con timeout de 5s para evitar cuelgues si el hosting bloquea puertos 465/587)
      if (nodemailer && smtpUser && smtpPass) {
        try {
          const transporter = nodemailer.createTransport({
            host: 'smtp.gmail.com',
            port: 465,
            secure: true,
            connectionTimeout: 5000,
            greetingTimeout: 5000,
            socketTimeout: 5000,
            auth: { user: smtpUser, pass: smtpPass }
          });

          await transporter.sendMail({
            from: `"VITALIS 360 Clínica Digital" <${smtpUser}>`,
            to: cleanEmail,
            subject: 'Código de recuperación de contraseña — VITALIS 360',
            html: emailHtml
          });

          return res.status(200).json({
            message: 'Te enviamos un código de 6 dígitos a tu correo electrónico. Revisa tu bandeja de entrada o Spam.',
            emailSent: true
          });
        } catch (mailErr) {
          console.warn('⚠️ SMTP bloqueado o timeout (usando respaldo seguro):', mailErr.message);
        }
      }

      res.status(200).json({
        message: 'Código de verificación generado (válido por 10 minutos).',
        emailSent: false,
        verificationCode: code
      });
    } catch {
      res.status(500).json({ error: 'No se pudo procesar la recuperación de contraseña.' });
    }
  }
);

router.post(
  '/auth/reset-password',
  [
    body('email').trim().isEmail().withMessage('Correo electrónico inválido'),
    body('code').trim().isLength({ min: 6, max: 6 }).withMessage('El código de verificación debe tener 6 dígitos'),
    body('newPassword')
      .custom((val) => isStrongPassword(val))
      .withMessage('La nueva contraseña debe tener mínimo 8 caracteres, mayúscula, minúscula, número y símbolo')
  ],
  validateRequest,
  async (req, res) => {
    try {
      const cleanEmail = String(req.body.email || '').trim().toLowerCase();
      const cleanCode = String(req.body.code || '').trim();
      const saved = passwordResetCodes.get(cleanEmail);

      if (!saved || Date.now() > saved.expiresAt || saved.code !== cleanCode) {
        return res.status(400).json({ error: 'El código de verificación es incorrecto o ha expirado.' });
      }

      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(req.body.newPassword, salt);
      await pool.execute('UPDATE users SET password_hash = ? WHERE email = ?', [passwordHash, cleanEmail]);
      passwordResetCodes.delete(cleanEmail);

      res.status(200).json({ message: 'Contraseña actualizada correctamente. Ya puedes iniciar sesión.' });
    } catch {
      res.status(500).json({ error: 'No se pudo actualizar la contraseña.' });
    }
  }
);

// Inicio de sesión / Registro real con Google OAuth 2.0 (ID Token verificado contra Google)
router.post('/auth/google', async (req, res) => {
  try {
    const credential = String(req.body.credential || '').trim();
    if (!credential) {
      return res.status(400).json({ error: 'Credencial de Google requerida.' });
    }

    const verifyRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
    );
    if (!verifyRes.ok) {
      return res.status(401).json({ error: 'No se pudo validar tu sesión con Google.' });
    }

    const tokenInfo = await verifyRes.json();
    const expectedClientId =
      process.env.GOOGLE_CLIENT_ID ||
      '653170645702-8h39ld343f0g7a9sbvndlmmk1jo0lkl0.apps.googleusercontent.com';

    if (tokenInfo.aud !== expectedClientId) {
      return res.status(401).json({ error: 'Aplicación de Google no autorizada.' });
    }

    const email = String(tokenInfo.email || '').trim().toLowerCase();
    const isVerified = tokenInfo.email_verified === 'true' || tokenInfo.email_verified === true;
    if (!email || !isVerified) {
      return res.status(401).json({ error: 'El correo de Google debe estar verificado.' });
    }

    const [existing] = await pool.execute('SELECT * FROM users WHERE email = ?', [email]);
    let user;

    if (existing.length > 0) {
      const u = existing[0];
      user = { id: u.id, name: u.name, email: u.email, role: u.role };
    } else {
      const fullName = String(tokenInfo.name || email.split('@')[0] || 'Paciente Vitalis').trim();
      const randomSecret = crypto.randomBytes(24).toString('hex');
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(randomSecret, salt);

      const [result] = await pool.execute(
        'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
        [fullName, email, passwordHash, 'paciente']
      );
      user = { id: result.insertId, name: fullName, email, role: 'paciente' };
    }

    const token = jwt.sign(user, getJwtSecret(), { expiresIn: '8h' });
    res.status(200).json({ token, user });
  } catch {
    res.status(500).json({ error: 'No se pudo iniciar sesión con Google en este momento.' });
  }
});

// Métricas ejecutivas de Dirección Médica (Solo Admin)
router.get('/admin/metrics', verifyToken, authorizeRoles('admin'), async (req, res) => {
  try {
    const [[payAgg]] = await pool.query(
      "SELECT COALESCE(SUM(total), 0) AS totalRevenue, COUNT(*) AS totalPayments FROM payments WHERE status = 'APROBADO'"
    );
    const [[aptAgg]] = await pool.query('SELECT COUNT(*) AS totalAppointments FROM appointments');
    const [[docAgg]] = await pool.query('SELECT COUNT(*) AS totalDoctors FROM doctors');
    const [[rxAgg]] = await pool.query('SELECT COUNT(*) AS totalPrescriptions FROM prescriptions');
    const [[patAgg]] = await pool.query("SELECT COUNT(*) AS totalPatients FROM users WHERE role = 'paciente'");

    res.status(200).json({
      totalRevenue: Number(payAgg?.totalRevenue || 0),
      totalPayments: Number(payAgg?.totalPayments || 0),
      totalAppointments: Number(aptAgg?.totalAppointments || 0),
      totalDoctors: Number(docAgg?.totalDoctors || 0),
      totalPrescriptions: Number(rxAgg?.totalPrescriptions || 0),
      totalPatients: Number(patAgg?.totalPatients || 0)
    });
  } catch {
    res.status(500).json({ error: 'No se pudieron calcular las métricas ejecutivas.' });
  }
});

// =====================================================
// 2. DATOS DE PORTADA Y GESTIÓN DE ESPECIALISTAS
// =====================================================

router.get('/landing', async (req, res) => {
  try {
    const staticData = JSON.parse(fs.readFileSync(DB_JSON_PATH, 'utf-8'));
    const [specRows] = await pool.query('SELECT DISTINCT specialty FROM doctors');
    const specialties = ['Todas', ...specRows.map((r) => r.specialty)];

    res.status(200).json({
      heroModules: staticData.heroModules,
      suiteTabs: staticData.suiteTabs,
      journeySteps: staticData.journeySteps,
      specialties
    });
  } catch {
    res.status(500).json({ error: 'No se pudo cargar la información de portada.' });
  }
});

router.get('/doctors', async (req, res) => {
  try {
    const { specialty, search } = req.query;
    let sql = 'SELECT * FROM doctors WHERE 1=1';
    const params = [];

    if (specialty && specialty !== 'Todas') {
      sql += ' AND LOWER(specialty) = LOWER(?)';
      params.push(specialty);
    }
    if (search) {
      sql += ' AND (LOWER(name) LIKE LOWER(?) OR LOWER(specialty) LIKE LOWER(?) OR LOWER(cmp) LIKE LOWER(?))';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    sql += ' ORDER BY id DESC';

    const [doctors] = await pool.execute(sql, params);
    const [specRows] = await pool.query('SELECT DISTINCT specialty FROM doctors');
    const specialties = ['Todas', ...specRows.map((r) => r.specialty)];

    res.status(200).json({ doctors, specialties });
  } catch {
    res.status(500).json({ error: 'No se pudo obtener el directorio de especialistas.' });
  }
});

router.get('/doctors/:id', async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT * FROM doctors WHERE id = ?', [Number(req.params.id)]);
    if (rows.length === 0) return res.status(404).json({ error: 'Especialista no encontrado.' });
    res.status(200).json(rows[0]);
  } catch {
    res.status(500).json({ error: 'No se pudo obtener la ficha del especialista.' });
  }
});

// Horarios ocupados por fecha para evitar cruce de citas (bloques de 30 minutos)
router.get('/doctors/:id/booked-slots', async (req, res) => {
  try {
    const docId = Number(req.params.id);
    const date = String(req.query.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Formato de fecha inválido (YYYY-MM-DD).' });
    }
    const [rows] = await pool.execute(
      "SELECT date_time FROM appointments WHERE doctor_id = ? AND date_time LIKE ? AND payment_status != 'CANCELADA'",
      [docId, `${date}%`]
    );
    const bookedTimes = rows
      .map((r) => {
        const match = String(r.date_time || '').match(/(\d{2}:\d{2})/);
        return match ? match[1] : null;
      })
      .filter(Boolean);
    res.status(200).json({ date, bookedTimes: Array.from(new Set(bookedTimes)) });
  } catch {
    res.status(500).json({ error: 'No se pudo consultar la disponibilidad horaria.' });
  }
});

router.post(
  '/doctors',
  verifyToken,
  authorizeRoles('admin'),
  [
    body('name')
      .trim()
      .notEmpty().withMessage('El nombre del médico es obligatorio')
      .isLength({ min: 4, max: 100 }).withMessage('El nombre del médico debe tener entre 4 y 100 caracteres')
      .matches(/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ.\s-]+$/).withMessage('El nombre del médico solo puede contener letras, espacios y puntos'),
    noHtmlTags('name'),
    body('cmp')
      .optional({ checkFalsy: true })
      .trim()
      .matches(/^[a-zA-Z0-9\s-]+$/).withMessage('El código CMP solo permite letras, números y guiones'),
    body('specialty')
      .trim()
      .notEmpty().withMessage('La especialidad es obligatoria')
      .matches(/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s/-]+$/).withMessage('La especialidad solo puede contener letras y espacios'),
    noHtmlTags('specialty'),
    body('price')
      .isFloat({ min: 10, max: 2000 }).withMessage('La tarifa debe ser un monto válido entre S/ 10.00 y S/ 2,000.00')
  ],
  validateRequest,
  async (req, res) => {
    try {
      const { name, cmp, specialty, experience, availability, price, avatar } = req.body;
      const docCmp = cmp && cmp.trim() ? cmp.trim().toUpperCase() : 'CMP 089412';
      const docExp = experience && experience.trim() ? experience.trim() : '5 años de experiencia';
      const docAvail = availability && availability.trim() ? availability.trim() : 'Lun - Vie (09:00 - 17:00)';
      const docAvatar = avatar && avatar.trim() ? avatar.trim() : 'https://randomuser.me/api/portraits/men/45.jpg';

      const [dupCmp] = await pool.execute('SELECT id FROM doctors WHERE LOWER(cmp) = LOWER(?)', [docCmp]);
      if (dupCmp.length > 0) {
        return res.status(400).json({ error: `El número de colegiatura ${docCmp} ya pertenece a otro especialista activo.` });
      }

      const [result] = await pool.execute(
        'INSERT INTO doctors (name, cmp, specialty, experience, availability, price, avatar) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [name.trim(), docCmp, specialty.trim(), docExp, docAvail, Number(price), docAvatar]
      );

      res.status(201).json({
        id: result.insertId,
        name: name.trim(),
        cmp: docCmp,
        specialty: specialty.trim(),
        experience: docExp,
        availability: docAvail,
        price: Number(price),
        avatar: docAvatar
      });
    } catch {
      res.status(500).json({ error: 'No se pudo registrar al especialista.' });
    }
  }
);

router.put(
  '/doctors/:id',
  verifyToken,
  authorizeRoles('admin'),
  [
    body('name')
      .trim()
      .notEmpty().withMessage('El nombre del médico es obligatorio')
      .matches(/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ.\s-]+$/).withMessage('El nombre solo permite letras, puntos y espacios'),
    body('specialty')
      .trim()
      .notEmpty().withMessage('La especialidad es obligatoria')
      .matches(/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s/-]+$/).withMessage('La especialidad solo permite letras y espacios'),
    body('price')
      .isFloat({ min: 10, max: 2000 }).withMessage('La tarifa debe estar entre S/ 10.00 y S/ 2,000.00')
  ],
  validateRequest,
  async (req, res) => {
    try {
      const docId = Number(req.params.id);
      const { name, cmp, specialty, experience, availability, price } = req.body;

      const [existing] = await pool.execute('SELECT * FROM doctors WHERE id = ?', [docId]);
      if (existing.length === 0) {
        return res.status(404).json({ error: 'Especialista no encontrado.' });
      }

      const current = existing[0];
      const updatedCmp = cmp ? cmp.trim().toUpperCase() : current.cmp;
      const updatedExp = experience ? experience.trim() : current.experience;
      const updatedAvail = availability ? availability.trim() : current.availability;

      await pool.execute(
        'UPDATE doctors SET name = ?, cmp = ?, specialty = ?, experience = ?, availability = ?, price = ? WHERE id = ?',
        [name.trim(), updatedCmp, specialty.trim(), updatedExp, updatedAvail, Number(price), docId]
      );

      res.status(200).json({
        ...current,
        id: docId,
        name: name.trim(),
        cmp: updatedCmp,
        specialty: specialty.trim(),
        experience: updatedExp,
        availability: updatedAvail,
        price: Number(price)
      });
    } catch {
      res.status(500).json({ error: 'No se pudo actualizar la información del especialista.' });
    }
  }
);

router.delete(
  '/doctors/:id',
  verifyToken,
  authorizeRoles('admin'),
  async (req, res) => {
    try {
      const docId = Number(req.params.id);
      const [result] = await pool.execute('DELETE FROM doctors WHERE id = ?', [docId]);
      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'Especialista no encontrado.' });
      }
      res.status(200).json({ message: 'Especialista retirado del directorio médico.', id: docId });
    } catch {
      res.status(500).json({ error: 'No se pudo retirar al especialista.' });
    }
  }
);

// =====================================================
// 3. PASARELA DE PAGOS REAL (PAYPAL, MERCADO PAGO, YAPE 951131970, LUHN)
// =====================================================

router.get('/payments/config', (req, res) => {
  res.status(200).json({
    paypalEnabled: Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET),
    paypalClientId: process.env.PAYPAL_CLIENT_ID || '',
    paypalMode: process.env.PAYPAL_MODE || 'sandbox',
    mercadoPagoEnabled: Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN),
    mercadoPagoPublicKey: process.env.MERCADOPAGO_PUBLIC_KEY || '',
    mercadoPagoMode: process.env.MERCADOPAGO_MODE || 'sandbox',
    yapeNumber: '951 131 970'
  });
});

router.get('/payments', verifyToken, authorizeRoles('admin'), async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM payments ORDER BY id DESC LIMIT 50');
    res.status(200).json(rows);
  } catch {
    res.status(500).json({ error: 'No se pudo consultar el historial de transacciones.' });
  }
});

router.post('/payments/calculate-quote', async (req, res) => {
  try {
    const { doctorId, couponCode } = req.body;
    const [docRows] = await pool.execute('SELECT price FROM doctors WHERE id = ?', [Number(doctorId) || 1]);
    const catalogPrice = docRows.length > 0 ? Number(docRows[0].price) : 60.0;

    const quote = calculateServerTotalsInCents({
      basePriceSoles: catalogPrice,
      couponCode
    });

    if (couponCode && !quote.appliedCoupon) {
      return res.status(400).json({
        error: 'El cupón ingresado no existe o ha expirado. Cupones activos: BIENVENIDA10 (-10%), SALUD15 (-15%).'
      });
    }

    res.status(200).json(quote);
  } catch {
    res.status(500).json({ error: 'No se pudo calcular la cotización.' });
  }
});

// Tokenización de Tarjeta con validación Luhn Mod-10 real
router.post('/payments/tokenize', (req, res) => {
  const { publicKey, cardNumber, cardExpiry, cardCvv, cardHolder } = req.body;

  if (!publicKey || !String(publicKey).startsWith('pk_')) {
    return res.status(401).json({ error: 'Configuración de pago inválida.' });
  }

  const rawCard = String(cardNumber || '').replace(/\D/g, '');
  const rawExpiry = String(cardExpiry || '').trim();
  const rawCvv = String(cardCvv || '').trim();

  if (!isValidLuhn(rawCard)) {
    return res.status(400).json({
      error: 'El número de tarjeta ingresado no es válido. Verifica los dígitos e intenta nuevamente.'
    });
  }

  if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(rawExpiry)) {
    return res.status(400).json({
      error: 'Fecha de vencimiento inválida (use formato MM/AA).'
    });
  }

  const [expM, expY] = rawExpiry.split('/').map(Number);
  const fullYear = 2000 + expY;
  const now = new Date();
  if (fullYear < now.getFullYear() || (fullYear === now.getFullYear() && expM < now.getMonth() + 1)) {
    return res.status(400).json({
      error: 'La tarjeta se encuentra vencida. Utiliza una tarjeta vigente.'
    });
  }

  const brand = detectCardBrand(rawCard);
  const expectedCvvLen = brand === 'AMEX' ? 4 : 3;
  if (!/^\d{3,4}$/.test(rawCvv) || (brand === 'AMEX' && rawCvv.length !== 4) || (brand !== 'AMEX' && rawCvv.length !== 3 && expectedCvvLen === 3)) {
    return res.status(400).json({
      error: `El código de seguridad (CVV) debe tener ${expectedCvvLen} dígitos.`
    });
  }

  const tokenId = `tok_${crypto.randomBytes(8).toString('hex')}`;
  singleUseTokens.set(tokenId, {
    tokenId,
    cardLast4: rawCard.slice(-4),
    cardHolder: String(cardHolder || 'TITULAR').trim(),
    brand,
    expiresAt: Date.now() + 5 * 60 * 1000,
    used: false
  });

  res.status(200).json({
    tokenId,
    brand,
    cardLast4: rawCard.slice(-4),
    expiresInSeconds: 300
  });
});

// Mercado Pago Real API (Checkout Pro Preference + Verificación Real)
router.post('/payments/mercadopago/preference', async (req, res) => {
  try {
    const { doctorId, couponCode, patientEmail, patientName } = req.body;
    const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN;

    const [docRows] = await pool.execute('SELECT name, specialty, price FROM doctors WHERE id = ?', [Number(doctorId) || 1]);
    const doc = docRows[0] || { name: 'Especialista Vitalis', specialty: 'Medicina General', price: 60 };
    const quote = calculateServerTotalsInCents({ basePriceSoles: Number(doc.price), couponCode });
    const externalReference = `VTLMP_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`;

    if (!accessToken) {
      return res.status(200).json({
        mode: 'order_verification',
        preferenceId: `MP-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`,
        externalReference,
        amountSoles: quote.totalSoles,
        init_point: null,
        message: 'Configure MERCADOPAGO_ACCESS_TOKEN en backend/.env para activar Mercado Pago en vivo.'
      });
    }

    const frontendBase = String(process.env.FRONTEND_URL || 'http://localhost:5173')
      .split(',')[0]
      .trim()
      .replace(/\/$/, '');

    const rawEmail = String(patientEmail || '').trim().toLowerCase();
    const isRestrictedMpDomain =
      !rawEmail ||
      !rawEmail.includes('@') ||
      rawEmail.endsWith('@testuser.com') ||
      rawEmail.endsWith('@mercadolibre.com') ||
      rawEmail.endsWith('@mercadopago.com');

    const preferenceBody = {
      items: [
        {
          title: `Teleconsulta ${doc.specialty} - ${doc.name}`,
          quantity: 1,
          currency_id: 'PEN',
          unit_price: quote.totalSoles
        }
      ],
      external_reference: externalReference,
      back_urls: {
        success: `${frontendBase}/directorio?mp_status=approved`,
        failure: `${frontendBase}/directorio?mp_status=failure`,
        pending: `${frontendBase}/directorio?mp_status=pending`
      }
    };

    if (process.env.MERCADOPAGO_MODE === 'live' && !isRestrictedMpDomain) {
      const nameParts = String(patientName || '').trim().split(/\s+/).filter(Boolean);
      preferenceBody.payer = {
        name: nameParts[0] || 'Paciente',
        surname: nameParts.slice(1).join(' ') || 'Vitalis',
        email: rawEmail
      };
    }

    if (frontendBase.startsWith('https://')) {
      preferenceBody.auto_return = 'approved';
    }

    const mpResponse = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify(preferenceBody)
    });

    const mpData = await mpResponse.json();
    if (!mpResponse.ok) {
      return res.status(400).json({ error: mpData.message || 'No se pudo generar la preferencia en Mercado Pago.' });
    }

    res.status(201).json({
      mode: 'live',
      preferenceId: mpData.id,
      externalReference,
      amountSoles: quote.totalSoles,
      init_point: mpData.init_point || mpData.sandbox_init_point
    });
  } catch {
    res.status(500).json({ error: 'Error conectando con Mercado Pago.' });
  }
});

router.post('/payments/mercadopago/verify-order', async (req, res) => {
  try {
    const { externalReference } = req.body;
    const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN;

    if (!accessToken) {
      verifiedExternalOrders.add(externalReference);
      return res.status(200).json({ verified: true, status: 'approved' });
    }

    if (!externalReference) {
      return res.status(400).json({ error: 'Referencia de Mercado Pago requerida.' });
    }

    const searchRes = await fetch(
      `https://api.mercadopago.com/v1/payments/search?external_reference=${encodeURIComponent(externalReference)}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`
        }
      }
    );

    const searchData = await searchRes.json();
    if (!searchRes.ok) {
      return res.status(400).json({ error: searchData.message || 'No se pudo verificar el pago en Mercado Pago.' });
    }

    const results = Array.isArray(searchData.results) ? searchData.results : [];
    const paid = results.find((p) => ['approved', 'authorized', 'in_process'].includes(p.status));

    if (paid) {
      verifiedExternalOrders.add(externalReference);
      return res.status(200).json({
        verified: true,
        mpPaymentId: String(paid.id),
        status: paid.status
      });
    }

    const rejected = results.find((p) => p.status === 'rejected');
    if (rejected) {
      return res.status(400).json({
        error: 'El pago fue rechazado en Mercado Pago. Prueba con otra tarjeta o medio.'
      });
    }

    // Respaldo: consultar merchant_orders por si v1/payments/search tiene latencia de indexación
    if (results.length === 0) {
      const moRes = await fetch(
        `https://api.mercadopago.com/merchant_orders/search?external_reference=${encodeURIComponent(externalReference)}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`
          }
        }
      );
      if (moRes.ok) {
        const moData = await moRes.json();
        const elements = Array.isArray(moData.elements) ? moData.elements : [];
        let paidPayment = null;
        const paidOrder = elements.find((order) => {
          const orderPayments = Array.isArray(order.payments) ? order.payments : [];
          paidPayment = orderPayments.find((p) => ['approved', 'authorized', 'in_process'].includes(p.status));
          return order.order_status === 'paid' || Boolean(paidPayment);
        });
        if (paidOrder) {
          verifiedExternalOrders.add(externalReference);
          return res.status(200).json({
            verified: true,
            mpPaymentId: String(paidPayment?.id || paidOrder.id),
            status: 'approved'
          });
        }
      }
    }

    return res.status(400).json({
      error: 'Aún no figura el pago aprobado en Mercado Pago. Finaliza el pago en la pestaña de Mercado Pago antes de confirmar.'
    });
  } catch {
    res.status(500).json({ error: 'Error verificando el estado del pago en Mercado Pago.' });
  }
});

// PayPal Orders API v2 Real (OAuth2 con fallback Sandbox/Live + Create Order + Capture Order)
async function getPayPalAccessToken() {
  const clientId = String(process.env.PAYPAL_CLIENT_ID || '').trim();
  const secret = String(process.env.PAYPAL_CLIENT_SECRET || '').trim();
  const preferredBase =
    process.env.PAYPAL_MODE === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  const fallbackBase =
    preferredBase === 'https://api-m.sandbox.paypal.com'
      ? 'https://api-m.paypal.com'
      : 'https://api-m.sandbox.paypal.com';

  const auth = Buffer.from(`${clientId}:${secret}`).toString('base64');

  const tryAuth = async (urlBase) => {
    const res = await fetch(`${urlBase}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: 'grant_type=client_credentials'
    });
    const data = await res.json();
    return { ok: res.ok, status: res.status, data, baseUrl: urlBase };
  };

  let attempt = await tryAuth(preferredBase);
  if (!attempt.ok && attempt.status === 401) {
    attempt = await tryAuth(fallbackBase);
  }

  if (!attempt.ok) {
    if (attempt.status === 401) {
      throw new Error(
        'Credenciales de PayPal inválidas (invalid_client). Verifica en developer.paypal.com -> Apps & Credentials que hayas copiado el Client ID y Secret de una REST App (no de Hosted Buttons).'
      );
    }
    throw new Error(attempt.data?.error_description || 'Error autenticando con PayPal');
  }

  return {
    accessToken: attempt.data.access_token,
    baseUrl: attempt.baseUrl,
    detectedMode: attempt.baseUrl.includes('sandbox') ? 'sandbox' : 'live'
  };
}

router.post('/payments/paypal/create-order', async (req, res) => {
  try {
    const { doctorId, couponCode } = req.body;
    const [docRows] = await pool.execute('SELECT name, specialty, price FROM doctors WHERE id = ?', [Number(doctorId) || 1]);
    const doc = docRows[0] || { name: 'Especialista Vitalis', specialty: 'Medicina General', price: 60 };
    const quote = calculateServerTotalsInCents({ basePriceSoles: Number(doc.price), couponCode });
    const amountUsd = Number((quote.totalSoles / 3.75).toFixed(2));

    if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_CLIENT_SECRET) {
      return res.status(200).json({
        mode: 'order_verification',
        orderId: `PP-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`,
        amountSoles: quote.totalSoles,
        amountUsd,
        approveUrl: null,
        message: 'Configure PAYPAL_CLIENT_ID y PAYPAL_CLIENT_SECRET en backend/.env para procesar pagos reales con PayPal.'
      });
    }

    const frontendBase = String(process.env.FRONTEND_URL || 'http://localhost:5173')
      .split(',')[0]
      .trim()
      .replace(/\/$/, '');

    const { accessToken, baseUrl } = await getPayPalAccessToken();
    const orderRes = await fetch(`${baseUrl}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [
          {
            reference_id: `VTLPP_${Date.now()}`,
            description: `Teleconsulta ${doc.specialty} - ${doc.name}`,
            amount: { currency_code: 'USD', value: amountUsd.toFixed(2) }
          }
        ],
        application_context: {
          brand_name: 'VITALIS 360 Telemedicina',
          locale: 'es-PE',
          landing_page: 'BILLING',
          shipping_preference: 'NO_SHIPPING',
          user_action: 'PAY_NOW',
          return_url: `${frontendBase}/directorio?paypal=approved`,
          cancel_url: `${frontendBase}/directorio?paypal=cancelled`
        }
      })
    });

    const orderData = await orderRes.json();
    if (!orderRes.ok) {
      return res.status(400).json({ error: orderData.message || 'No se pudo crear la orden en PayPal.' });
    }

    const approveLink = (orderData.links || []).find((l) => l.rel === 'approve')?.href || null;
    res.status(201).json({
      mode: 'live',
      orderId: orderData.id,
      amountSoles: quote.totalSoles,
      amountUsd,
      approveUrl: approveLink
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error conectando con PayPal.' });
  }
});

router.post('/payments/paypal/capture-order', async (req, res) => {
  try {
    const { orderId } = req.body;
    if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_CLIENT_SECRET) {
      verifiedExternalOrders.add(orderId);
      return res.status(200).json({ verified: true, status: 'COMPLETED', orderId });
    }

    const { accessToken, baseUrl } = await getPayPalAccessToken();

    // 1. Verificar estado de la orden antes de capturar
    const checkRes = await fetch(`${baseUrl}/v2/checkout/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const orderInfo = await checkRes.json();
    if (!checkRes.ok) {
      return res.status(400).json({ error: orderInfo.message || 'No se encontró la orden en PayPal.' });
    }

    if (orderInfo.status === 'COMPLETED') {
      verifiedExternalOrders.add(orderId);
      return res.status(200).json({ verified: true, status: 'COMPLETED', orderId });
    }

    if (orderInfo.status !== 'APPROVED') {
      return res.status(400).json({
        error: 'Aún no se ha aprobado el pago en PayPal. Completa el pago en la ventana de PayPal y vuelve a verificar.'
      });
    }

    // 2. Capturar la orden aprobada
    const capRes = await fetch(`${baseUrl}/v2/checkout/orders/${orderId}/capture`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({})
    });
    const capData = await capRes.json();
    if (!capRes.ok) {
      return res.status(400).json({ error: capData.message || 'No se pudo capturar el pago en PayPal.' });
    }

    verifiedExternalOrders.add(capData.id || orderId);
    res.status(200).json({ verified: true, status: capData.status, orderId: capData.id });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error capturando orden en PayPal.' });
  }
});

router.post('/payments/reset-antifraud', verifyToken, authorizeRoles('admin'), (req, res) => {
  antifraudTracker.clear();
  res.status(200).json({ message: 'Control de seguridad restablecido.' });
});

async function processSignedWebhookEvent({ eventId, eventType, signature, payload }) {
  const secret = process.env.WEBHOOK_SECRET || 'whsec_vitalis_360_firma_segura_2026';
  const expectedSig = crypto.createHmac('sha256', secret).update(JSON.stringify(payload)).digest('hex');

  if (signature !== expectedSig) {
    throw new Error('Firma de verificación inválida.');
  }
  if (processedWebhooks.has(eventId)) {
    return { alreadyProcessed: true, eventId };
  }
  processedWebhooks.add(eventId);

  if (eventType === 'payment_intent.succeeded') {
    await pool.execute(
      'UPDATE payments SET status = ?, webhook_event_id = ? WHERE transaction_id = ?',
      ['APROBADO', eventId, payload.transactionId]
    );
    await pool.execute(
      'UPDATE appointments SET payment_status = ? WHERE id = ?',
      ['PAGADO', payload.appointmentId]
    );
  } else if (eventType === 'payment_intent.payment_failed') {
    await pool.execute(
      'UPDATE payments SET status = ?, webhook_event_id = ? WHERE transaction_id = ?',
      ['FALLIDA', eventId, payload.transactionId]
    );
  }
  return { alreadyProcessed: false, eventId, statusUpdated: true };
}

router.post('/webhooks/payment', async (req, res) => {
  try {
    const signature = req.headers['x-webhook-signature'];
    const { eventId, eventType, payload } = req.body;
    const result = await processSignedWebhookEvent({ eventId, eventType, signature, payload });
    res.status(200).json({ received: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

let schemaVerified = false;
async function ensurePaymentsSchema() {
  if (schemaVerified) return;
  try { await pool.query(`ALTER TABLE payments MODIFY COLUMN status VARCHAR(40) DEFAULT 'APROBADO'`); } catch {}
  try { await pool.query(`ALTER TABLE payments ADD COLUMN token_id VARCHAR(100) DEFAULT NULL`); } catch {}
  try { await pool.query(`ALTER TABLE payments ADD COLUMN idempotency_key VARCHAR(100) DEFAULT NULL`); } catch {}
  try { await pool.query(`ALTER TABLE payments ADD COLUMN coupon_code VARCHAR(40) DEFAULT NULL`); } catch {}
  try { await pool.query(`ALTER TABLE payments ADD COLUMN discount DECIMAL(10,2) DEFAULT 0.00`); } catch {}
  try { await pool.query(`ALTER TABLE payments ADD COLUMN webhook_event_id VARCHAR(100) DEFAULT NULL`); } catch {}
  try { await pool.query(`ALTER TABLE payments ADD COLUMN voucher_url VARCHAR(255) DEFAULT NULL`); } catch {}
  try { await pool.query(`ALTER TABLE appointments ADD COLUMN user_id INT DEFAULT NULL`); } catch {}
  try { await pool.query(`ALTER TABLE appointments ADD COLUMN session_id VARCHAR(80) DEFAULT NULL`); } catch {}
  try { await pool.query(`ALTER TABLE appointments ADD COLUMN eps_reimbursement VARCHAR(60) DEFAULT NULL`); } catch {}
  try { await pool.query(`ALTER TABLE appointments ADD COLUMN clinical_history TEXT DEFAULT NULL`); } catch {}
  try { await pool.query(`ALTER TABLE messages ADD COLUMN session_id VARCHAR(80) DEFAULT 'default'`); } catch {}
  try { await pool.query(`DELETE FROM appointments WHERE payment_status = 'PENDIENTE'`); } catch {}
  schemaVerified = true;
}

router.post(
  '/payments/checkout',
  [
    body('patientName').trim().notEmpty().withMessage('El nombre del paciente es obligatorio'),
    body('docType').optional().isIn(['DNI', 'CE', 'PASAPORTE']).withMessage('Tipo de documento inválido'),
    body('patientDni').trim().notEmpty().withMessage('El documento de identidad es obligatorio'),
    body('dateTime').trim().notEmpty().withMessage('La fecha y hora de la cita son obligatorias'),
    body('reason').trim().notEmpty().withMessage('El motivo de consulta es obligatorio'),
    noHtmlTags('reason'),
    body('paymentMethod').trim().notEmpty().withMessage('Seleccione un método de pago válido'),
    body('doctor').notEmpty().withMessage('Información del especialista requerida')
  ],
  validateRequest,
  async (req, res) => {
    try {
      await ensurePaymentsSchema();

      const authUser = getOptionalUser(req);
      const clientSession = String(req.headers['x-client-session'] || req.body.sessionId || '').trim() || null;

      const {
        patientName,
        docType = 'DNI',
        patientDni,
        patientPhone = '',
        dateTime,
        reason,
        clinicalHistory = '',
        paymentMethod,
        invoiceType = 'BOLETA',
        rucNumber = '',
        businessName = '',
        epsReimbursement = '',
        couponCode = '',
        idempotencyKey = '',
        tokenId = '',
        externalOrderId = '',
        paymentDetails = {},
        doctor
      } = req.body;

      if (idempotencyKey && idempotencyStore.has(idempotencyKey)) {
        return res.status(200).json({
          ...idempotencyStore.get(idempotencyKey),
          idempotentReplay: true
        });
      }

      if (docType === 'DNI' && !/^\d{8}$/.test(patientDni.trim())) {
        return res.status(400).json({ error: 'Para ciudadanos peruanos, el DNI debe contener exactamente 8 dígitos numéricos.' });
      }
      if ((docType === 'CE' || docType === 'PASAPORTE') && !/^[A-Za-z0-9-]{6,15}$/.test(patientDni.trim())) {
        return res.status(400).json({ error: 'El Carnet de Extranjería o Pasaporte debe tener entre 6 y 15 caracteres alfanuméricos.' });
      }

      if (invoiceType === 'FACTURA') {
        if (!/^(10|20)\d{9}$/.test(String(rucNumber).trim())) {
          return res.status(400).json({ error: 'Para emitir Factura Electrónica, ingrese un RUC válido de 11 dígitos (iniciado en 10 o 20).' });
        }
        if (String(businessName).trim().length < 2) {
          return res.status(400).json({ error: 'Ingrese la Razón Social para la Factura Electrónica.' });
        }
      }

      const formattedDate = dateTime.replace('T', ' ');
      await pool.execute(
        `DELETE FROM appointments WHERE doctor_id = ? AND date_time = ? AND payment_status = 'PENDIENTE'`,
        [doctor.id, formattedDate]
      );

      // Validar cruce de horario en bloques de 30 minutos para el mismo especialista y fecha
      const targetDatePart = formattedDate.slice(0, 10);
      const timeMatch = formattedDate.match(/(\d{2}):(\d{2})/);
      const targetMinutes = timeMatch ? Number(timeMatch[1]) * 60 + Number(timeMatch[2]) : null;

      const [sameDaySlots] = await pool.execute(
        'SELECT id, date_time FROM appointments WHERE doctor_id = ? AND date_time LIKE ?',
        [doctor.id, `${targetDatePart}%`]
      );
      const hasOverlap = sameDaySlots.some((row) => {
        if (String(row.date_time) === formattedDate) return true;
        if (targetMinutes === null) return false;
        const m = String(row.date_time || '').match(/(\d{2}):(\d{2})/);
        if (!m) return false;
        const existingMin = Number(m[1]) * 60 + Number(m[2]);
        return Math.abs(existingMin - targetMinutes) < 30;
      });
      if (hasOverlap) {
        return res.status(400).json({
          error: `El especialista ${doctor.name} ya cuenta con una teleconsulta reservada cerca de ${formattedDate} (bloques de 30 min). Por favor elige otro horario.`
        });
      }

      const [docRows] = await pool.execute('SELECT price, name, specialty FROM doctors WHERE id = ?', [doctor.id]);
      const officialPrice = docRows.length > 0 ? Number(docRows[0].price) : Number(doctor.price || 60);

      const quote = calculateServerTotalsInCents({
        basePriceSoles: officialPrice,
        couponCode
      });

      const aptId = Date.now();
      let cardLast4 = null;
      let usedTokenId = tokenId || null;
      let voucherUrl = null;

      if (paymentMethod === 'Tarjeta Visa/MC') {
        const tokenObj = singleUseTokens.get(tokenId);
        if (!tokenObj || tokenObj.used || tokenObj.expiresAt < Date.now()) {
          return res.status(400).json({
            error: 'La sesión de pago con tarjeta expiró. Por favor ingresa nuevamente los datos de tu tarjeta.'
          });
        }
        tokenObj.used = true;
        cardLast4 = tokenObj.cardLast4;
      } else if (paymentMethod === 'Yape / Plin') {
        const rawPhone = String(paymentDetails.yapePhone || '').replace(/\s+/g, '');
        const rawOtp = String(paymentDetails.yapeOtp || '').trim();
        const voucherBase64 = String(paymentDetails.voucherBase64 || '').trim();

        if (!/^9\d{8}$/.test(rawPhone)) {
          return res.status(400).json({ error: 'Ingrese un número de celular válido (9 dígitos que inicien con 9).' });
        }
        if (!/^\d{6,8}$/.test(rawOtp) && !voucherBase64) {
          return res.status(400).json({ error: 'Adjunte la captura de su Yape/Plin o ingrese el N° de operación (6 a 8 dígitos).' });
        }

        // Guardar imagen real del voucher en backend/uploads/vouchers/
        if (voucherBase64) {
          const match = voucherBase64.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
          if (!match) {
            return res.status(400).json({ error: 'El comprobante debe ser una imagen válida (PNG, JPG o WEBP).' });
          }
          const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
          const buffer = Buffer.from(match[2], 'base64');
          if (buffer.length > 4 * 1024 * 1024) {
            return res.status(400).json({ error: 'La imagen del comprobante no debe superar los 4 MB.' });
          }
          const fileName = `yape_${aptId}.${ext}`;
          const uploadPath = path.join(__dirname, '..', 'uploads', 'vouchers', fileName);
          fs.mkdirSync(path.dirname(uploadPath), { recursive: true });
          fs.writeFileSync(uploadPath, buffer);
          voucherUrl = `/uploads/vouchers/${fileName}`;
        }

        cardLast4 = rawPhone.slice(-4);
        usedTokenId = rawOtp ? `op_${rawOtp}` : `voucher_${aptId}`;
      } else if (paymentMethod === 'PayPal' || paymentMethod === 'Mercado Pago') {
        if (!externalOrderId) {
          return res.status(400).json({ error: `Complete primero la autorización en ${paymentMethod}.` });
        }
        const requiresLiveVerify =
          (paymentMethod === 'PayPal' && process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET) ||
          (paymentMethod === 'Mercado Pago' && process.env.MERCADOPAGO_ACCESS_TOKEN);

        if (requiresLiveVerify && !verifiedExternalOrders.has(externalOrderId)) {
          return res.status(400).json({
            error: `El pago en ${paymentMethod} aún no ha sido verificado como aprobado.`
          });
        }
        verifiedExternalOrders.delete(externalOrderId);
        usedTokenId = externalOrderId;
        cardLast4 = paymentMethod === 'PayPal' ? 'PYPL' : 'MPGO';
      }

      const seriePrefix = invoiceType === 'FACTURA' ? 'F001' : 'B001';
      const correlative = String(Math.floor(100000 + Math.random() * 900000));
      const transactionId = `${seriePrefix}-${correlative}`;
      const formattedPatient = `${patientName.trim()} (${docType}: ${patientDni.trim()})`;
      const cleanEps = epsReimbursement ? String(epsReimbursement).trim() : null;
      const cleanHistory = clinicalHistory ? String(clinicalHistory).trim() : null;

      await pool.execute(
        `INSERT INTO appointments 
          (id, doctor_id, user_id, session_id, patient_name, date_time, reason, clinical_history, payment_method, transaction_id, amount, payment_status, eps_reimbursement) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDIENTE', ?)`,
        [aptId, doctor.id, authUser?.id || null, clientSession, formattedPatient, formattedDate, reason.trim(), cleanHistory, paymentMethod, transactionId, quote.totalSoles, cleanEps]
      );

      await pool.execute(
        `INSERT INTO payments 
          (transaction_id, appointment_id, patient_name, patient_dni, doctor_name, payment_method, card_last4, token_id, idempotency_key, coupon_code, discount, subtotal, igv, total, status, voucher_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDIENTE', ?)`,
        [
          transactionId,
          aptId,
          patientName.trim(),
          patientDni.trim(),
          doctor.name,
          paymentMethod,
          cardLast4,
          usedTokenId,
          idempotencyKey || null,
          quote.appliedCoupon ? quote.appliedCoupon.code : null,
          quote.discountSoles,
          quote.baseImponibleSoles,
          quote.igvSoles,
          quote.totalSoles,
          voucherUrl
        ]
      );

      const webhookEventId = `evt_${crypto.randomBytes(8).toString('hex')}`;
      const secret = process.env.WEBHOOK_SECRET || 'whsec_vitalis_360_firma_segura_2026';
      const webhookPayload = { transactionId, appointmentId: aptId, amountCents: quote.totalCents };
      const webhookSignature = crypto.createHmac('sha256', secret).update(JSON.stringify(webhookPayload)).digest('hex');

      await processSignedWebhookEvent({
        eventId: webhookEventId,
        eventType: 'payment_intent.succeeded',
        signature: webhookSignature,
        payload: webhookPayload
      });

      const savedAppointment = {
        id: aptId,
        patientName: formattedPatient,
        dateTime: formattedDate,
        reason: reason.trim(),
        clinicalHistory: cleanHistory,
        paymentMethod,
        transactionId,
        amount: quote.totalSoles,
        paymentStatus: 'PAGADO',
        epsReimbursement: cleanEps,
        doctor
      };

      const receipt = {
        transactionId,
        invoiceType,
        rucNumber: invoiceType === 'FACTURA' ? rucNumber : null,
        businessName: invoiceType === 'FACTURA' ? businessName : null,
        epsReimbursement: cleanEps,
        appointmentId: aptId,
        issuedAt: new Date().toLocaleString('es-PE'),
        patientName: patientName.trim(),
        docType,
        patientDni: patientDni.trim(),
        patientPhone: patientPhone.trim(),
        dateTime: formattedDate,
        doctorName: doctor.name,
        specialty: doctor.specialty,
        paymentMethod,
        cardLast4,
        voucherUrl,
        couponCode: quote.appliedCoupon ? quote.appliedCoupon.code : null,
        discount: quote.discountSoles,
        subtotal: quote.baseImponibleSoles,
        igv: quote.igvSoles,
        total: quote.totalSoles,
        status: 'APROBADO',
        recipientYapeNumber: '951 131 970'
      };

      const finalResponse = {
        status: 'succeeded',
        appointment: savedAppointment,
        receipt
      };

      if (idempotencyKey) {
        idempotencyStore.set(idempotencyKey, finalResponse);
      }

      res.status(201).json(finalResponse);
    } catch (err) {
      console.error('Error en checkout:', err);
      res.status(500).json({ error: 'No se pudo procesar el pago en este momento. Intente nuevamente.' });
    }
  }
);

// =====================================================
// 4. GESTIÓN DE CITAS PRIVADAS Y RECETAS ELECTRÓNICAS
// =====================================================

router.get('/appointments/status/:dni', async (req, res) => {
  try {
    const cleanDni = String(req.params.dni || '').trim();
    if (!cleanDni) {
      return res.status(400).json({ success: false, error: 'Ingrese un número de documento válido.' });
    }

    const [rows] = await pool.execute(
      `SELECT 
        a.id, a.patient_name AS patientName, a.date_time AS dateTime, 
        a.reason, a.payment_method AS paymentMethod,
        a.transaction_id AS transactionId, a.amount, a.payment_status AS paymentStatus,
        a.eps_reimbursement AS epsReimbursement,
        d.id AS doctorId, d.name AS docName, d.specialty AS docSpecialty, d.cmp AS docCmp, d.avatar AS docAvatar
      FROM appointments a
      INNER JOIN doctors d ON a.doctor_id = d.id
      WHERE a.patient_name LIKE ?
      ORDER BY a.id DESC`,
      [`%${cleanDni}%`]
    );

    const [prescriptions] = await pool.execute(
      `SELECT * FROM prescriptions WHERE patient_dni = ? ORDER BY id DESC`,
      [cleanDni]
    );

    if (rows.length === 0 && prescriptions.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'No tienes ninguna cita ni receta médica registrada con este documento.'
      });
    }

    res.status(200).json({
      success: true,
      citas: rows,
      recetas: prescriptions
    });
  } catch {
    res.status(500).json({ success: false, error: 'No se pudo consultar el estado de la reserva.' });
  }
});

// Privacidad Ley N° 29733: cada paciente ve únicamente sus propias citas (por user_id o session_id); admin/doctor ven toda la agenda
router.get('/appointments', async (req, res) => {
  try {
    await ensurePaymentsSchema();
    const authUser = getOptionalUser(req);
    const clientSession = String(req.headers['x-client-session'] || '').trim();

    let sql = `
      SELECT 
        a.id, a.patient_name AS patientName, a.date_time AS dateTime, 
        a.reason, a.clinical_history AS clinicalHistory, a.payment_method AS paymentMethod,
        a.transaction_id AS transactionId, a.amount, a.payment_status AS paymentStatus,
        a.eps_reimbursement AS epsReimbursement,
        d.id AS docId, d.name AS docName, d.specialty AS docSpecialty, 
        d.cmp AS docCmp, d.price AS docPrice, d.avatar AS docAvatar
      FROM appointments a
      INNER JOIN doctors d ON a.doctor_id = d.id
    `;
    const params = [];

    if (authUser && authUser.role === 'admin') {
      sql += ' ORDER BY a.id DESC';
    } else if (authUser && authUser.role === 'doctor') {
      const [userRows] = await pool.execute('SELECT doctor_id, name FROM users WHERE id = ? LIMIT 1', [authUser.id]);
      let resolvedDoctorId = userRows[0]?.doctor_id ? Number(userRows[0].doctor_id) : null;

      if (!resolvedDoctorId) {
        const [allDocs] = await pool.query('SELECT id, name FROM doctors');
        const targetNorm = normalizeDoctorName(userRows[0]?.name || authUser.name);
        const match = allDocs.find(
          (d) =>
            String(d.name).trim().toLowerCase() === String(authUser.name || '').trim().toLowerCase() ||
            normalizeDoctorName(d.name) === targetNorm
        );
        if (match) {
          resolvedDoctorId = match.id;
          await pool.execute('UPDATE users SET doctor_id = ? WHERE id = ?', [resolvedDoctorId, authUser.id]).catch(() => {});
        }
      }

      if (!resolvedDoctorId) {
        return res.status(200).json([]);
      }
      sql += ' WHERE a.doctor_id = ? ORDER BY a.id DESC';
      params.push(resolvedDoctorId);
    } else if (authUser) {
      sql += ' WHERE a.user_id = ? OR (a.session_id IS NOT NULL AND a.session_id = ?) ORDER BY a.id DESC';
      params.push(authUser.id, clientSession || '__none__');
    } else if (clientSession) {
      sql += ' WHERE a.session_id = ? ORDER BY a.id DESC';
      params.push(clientSession);
    } else {
      return res.status(200).json([]);
    }

    const [rows] = await pool.execute(sql, params);
    const formatted = rows.map((r) => ({
      id: r.id,
      patientName: r.patientName,
      dateTime: r.dateTime,
      reason: r.reason,
      clinicalHistory: r.clinicalHistory || '',
      paymentMethod: r.paymentMethod,
      transactionId: r.transactionId || `B001-${r.id}`,
      amount: r.amount ? Number(r.amount) : Number(r.docPrice),
      paymentStatus: r.paymentStatus || 'PAGADO',
      epsReimbursement: r.epsReimbursement || null,
      doctor: {
        id: r.docId,
        name: r.docName,
        specialty: r.docSpecialty,
        cmp: r.docCmp,
        price: Number(r.docPrice),
        avatar: r.docAvatar
      }
    }));

    res.status(200).json(formatted);
  } catch {
    res.status(500).json({ error: 'No se pudieron cargar las citas programadas.' });
  }
});

function canModifyAppointment(row, authUser, clientSession) {
  if (authUser && (authUser.role === 'admin' || authUser.role === 'doctor')) return true;
  if (authUser && row.user_id && Number(row.user_id) === Number(authUser.id)) return true;
  if (clientSession && row.session_id && row.session_id === clientSession) return true;
  return false;
}

router.put(
  '/appointments/:id',
  [
    body('dateTime').trim().notEmpty().withMessage('Seleccione la nueva fecha y hora'),
    noHtmlTags('dateTime')
  ],
  validateRequest,
  async (req, res) => {
    try {
      const aptId = Number(req.params.id);
      const { dateTime } = req.body;

      const [existingRows] = await pool.execute(
        'SELECT id, user_id, session_id FROM appointments WHERE id = ?',
        [aptId]
      );
      if (existingRows.length === 0) {
        return res.status(404).json({ error: 'Teleconsulta no encontrada.' });
      }

      const authUser = getOptionalUser(req);
      const clientSession = String(req.headers['x-client-session'] || '').trim();
      if (!canModifyAppointment(existingRows[0], authUser, clientSession)) {
        return res.status(403).json({ error: 'No tienes permisos para modificar esta teleconsulta.' });
      }

      await pool.execute('UPDATE appointments SET date_time = ? WHERE id = ?', [dateTime.trim(), aptId]);

      const [rows] = await pool.query(
        `SELECT 
          a.id, a.patient_name AS patientName, a.date_time AS dateTime, 
          a.reason, a.payment_method AS paymentMethod,
          a.transaction_id AS transactionId, a.amount, a.payment_status AS paymentStatus,
          a.eps_reimbursement AS epsReimbursement,
          d.id AS docId, d.name AS docName, d.specialty AS docSpecialty, 
          d.cmp AS docCmp, d.price AS docPrice, d.avatar AS docAvatar
        FROM appointments a
        INNER JOIN doctors d ON a.doctor_id = d.id
        WHERE a.id = ?`,
        [aptId]
      );

      if (rows.length > 0) {
        const r = rows[0];
        return res.status(200).json({
          id: r.id,
          patientName: r.patientName,
          dateTime: r.dateTime,
          reason: r.reason,
          paymentMethod: r.paymentMethod,
          transactionId: r.transactionId || `B001-${r.id}`,
          amount: r.amount ? Number(r.amount) : Number(r.docPrice),
          paymentStatus: r.paymentStatus || 'PAGADO',
          epsReimbursement: r.epsReimbursement || null,
          doctor: {
            id: r.docId,
            name: r.docName,
            specialty: r.docSpecialty,
            cmp: r.docCmp,
            price: Number(r.docPrice),
            avatar: r.docAvatar
          }
        });
      }

      res.status(200).json({ id: aptId, dateTime: dateTime.trim() });
    } catch {
      res.status(500).json({ error: 'No se pudo reprogramar la cita.' });
    }
  }
);

router.put(
  '/appointments/:id/complete',
  verifyToken,
  authorizeRoles('doctor', 'admin'),
  async (req, res) => {
    try {
      const aptId = Number(req.params.id);
      const [aptRows] = await pool.execute(
        'SELECT id, doctor_id, payment_status FROM appointments WHERE id = ? LIMIT 1',
        [aptId]
      );
      if (aptRows.length === 0) {
        return res.status(404).json({ error: 'Teleconsulta no encontrada.' });
      }

      await pool.execute("UPDATE appointments SET payment_status = 'ATENDIDA' WHERE id = ?", [aptId]);

      const roomSid = `apt_${aptId}`;
      liveDoctorRooms.delete(roomSid);

      const closeText =
        '✅ Consulta médica finalizada por el especialista. Todo el historial de esta conversación queda almacenado como constancia clínica.';
      const [lastMsg] = await pool.execute(
        'SELECT text FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT 1',
        [roomSid]
      );
      if (!lastMsg.length || lastMsg[0].text !== closeText) {
        const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        await pool.execute(
          'INSERT INTO messages (doctor_id, session_id, sender, text, time) VALUES (?, ?, ?, ?, ?)',
          [aptRows[0].doctor_id || 1, roomSid, 'doctor', closeText, now]
        );
      }

      res.status(200).json({ id: aptId, paymentStatus: 'ATENDIDA', consultationEnded: true });
    } catch {
      res.status(500).json({ error: 'No se pudo actualizar el estado de la teleconsulta.' });
    }
  }
);

router.delete('/appointments/:id', async (req, res) => {
  try {
    const aptId = Number(req.params.id);
    const [existingRows] = await pool.execute(
      'SELECT id, user_id, session_id FROM appointments WHERE id = ?',
      [aptId]
    );
    if (existingRows.length === 0) {
      return res.status(404).json({ error: 'Teleconsulta no encontrada.' });
    }

    const authUser = getOptionalUser(req);
    const clientSession = String(req.headers['x-client-session'] || '').trim();
    if (!canModifyAppointment(existingRows[0], authUser, clientSession)) {
      return res.status(403).json({ error: 'No tienes permisos para modificar esta teleconsulta.' });
    }

    await pool.execute('DELETE FROM appointments WHERE id = ?', [aptId]);
    res.status(200).json({ message: 'Cita cancelada correctamente', id: aptId });
  } catch {
    res.status(500).json({ error: 'No se pudo cancelar la cita.' });
  }
});

// Recetas Médicas Electrónicas (Solo Médicos / Dirección Médica)
router.post(
  '/prescriptions',
  verifyToken,
  authorizeRoles('doctor', 'admin'),
  [
    body('patientName').trim().notEmpty().withMessage('Nombre del paciente obligatorio'),
    body('patientDni').trim().notEmpty().withMessage('DNI o documento del paciente obligatorio'),
    body('diagnosis').trim().notEmpty().withMessage('El diagnóstico clínico es obligatorio'),
    body('medications').trim().notEmpty().withMessage('Debe indicar los medicamentos y posología'),
    body('indications').trim().notEmpty().withMessage('Debe ingresar las indicaciones generales')
  ],
  validateRequest,
  async (req, res) => {
    try {
      const { patientName, patientDni, diagnosis, medications, indications } = req.body;
      const code = `REC-VTL-${Date.now().toString().slice(-6)}`;

      // Usar CMP y especialidad reales del médico autenticado
      const [docProfileRows] = await pool.execute(
        'SELECT name, cmp, specialty FROM doctors WHERE LOWER(name) = LOWER(?) LIMIT 1',
        [req.user.name]
      );
      const signerName = docProfileRows[0]?.name || req.user.name;
      const signerCmp = docProfileRows[0]?.cmp || 'CMP 064821';
      const signerSpec = docProfileRows[0]?.specialty || 'Medicina General';

      await pool.execute(
        `INSERT INTO prescriptions 
          (prescription_code, patient_name, patient_dni, doctor_name, doctor_cmp, specialty, diagnosis, medications, indications)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          code,
          patientName.trim(),
          patientDni.trim(),
          signerName,
          signerCmp,
          signerSpec,
          diagnosis.trim(),
          medications.trim(),
          indications.trim()
        ]
      );

      res.status(201).json({
        prescription_code: code,
        patient_name: patientName.trim(),
        patient_dni: patientDni.trim(),
        doctor_name: signerName,
        doctor_cmp: signerCmp,
        specialty: signerSpec,
        diagnosis: diagnosis.trim(),
        medications: medications.trim(),
        indications: indications.trim()
      });
    } catch {
      res.status(500).json({ error: 'No se pudo emitir la receta médica electrónica.' });
    }
  }
);

router.get('/prescriptions', verifyToken, authorizeRoles('doctor', 'admin'), async (req, res) => {
  try {
    if (req.user.role === 'admin') {
      const [rows] = await pool.query('SELECT * FROM prescriptions ORDER BY id DESC LIMIT 50');
      return res.status(200).json(rows);
    }
    const [rows] = await pool.execute(
      'SELECT * FROM prescriptions WHERE LOWER(doctor_name) = LOWER(?) ORDER BY id DESC LIMIT 50',
      [req.user.name]
    );
    res.status(200).json(rows);
  } catch {
    res.status(500).json({ error: 'No se pudo consultar el historial de recetas médicas.' });
  }
});

router.get('/prescriptions/:dni', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT * FROM prescriptions WHERE patient_dni = ? ORDER BY id DESC',
      [String(req.params.dni || '').trim()]
    );
    res.status(200).json(rows);
  } catch {
    res.status(500).json({ error: 'No se pudieron consultar las recetas médicas.' });
  }
});

// =====================================================
// 5. SALA DE CONSULTA PRIVADA (EN VIVO MÉDICO ↔ PACIENTE + PRE-TRIAJE IA)
// =====================================================

router.post('/messages/mode', async (req, res) => {
  const sessionId = String(req.body.sessionId || '').trim();
  const live = Boolean(req.body.live);
  if (!sessionId) {
    return res.status(400).json({ error: 'Sala de consulta no especificada.' });
  }
  const authUser = getOptionalUser(req);
  const isStaffSender = Boolean(authUser && (authUser.role === 'admin' || authUser.role === 'doctor'));
  if (!isStaffSender && !sessionId.startsWith('apt_')) {
    return res.status(403).json({ error: 'No autorizado para cambiar el modo de esta sala.' });
  }
  if (live) {
    liveDoctorRooms.add(sessionId);
  } else {
    liveDoctorRooms.delete(sessionId);
  }
  res.status(200).json({ sessionId, liveMode: liveDoctorRooms.has(sessionId) });
});

router.get('/messages', async (req, res) => {
  try {
    await ensurePaymentsSchema();
    const doctorId = Number(req.query.doctorId) || 1;
    const requestedRoom = String(req.query.sessionId || '').trim();
    const isAptRoom = requestedRoom.startsWith('apt_');
    const sessionId = isAptRoom
      ? requestedRoom
      : String(req.headers['x-client-session'] || requestedRoom || 'default').trim();

    const [rows] = isAptRoom
      ? await pool.execute(
          'SELECT id, doctor_id AS doctorId, sender, text, time FROM messages WHERE session_id = ? ORDER BY id ASC',
          [sessionId]
        )
      : await pool.execute(
          'SELECT id, doctor_id AS doctorId, sender, text, time FROM messages WHERE doctor_id = ? AND session_id = ? ORDER BY id ASC',
          [doctorId, sessionId]
        );

    let consultationEnded = false;
    if (isAptRoom) {
      const aptIdNum = Number(sessionId.replace('apt_', ''));
      if (aptIdNum) {
        const [aptRows] = await pool.execute(
          'SELECT payment_status FROM appointments WHERE id = ? LIMIT 1',
          [aptIdNum]
        );
        consultationEnded = aptRows[0]?.payment_status === 'ATENDIDA';
      }
    }

    if (req.query.withMeta === '1') {
      return res.status(200).json({
        messages: rows,
        liveMode: liveDoctorRooms.has(sessionId),
        consultationEnded
      });
    }
    res.status(200).json(rows);
  } catch {
    res.status(500).json({ error: 'No se pudo cargar el historial de la consulta.' });
  }
});

router.post(
  '/messages',
  [
    body('text').trim().notEmpty().withMessage('Escriba su consulta médica'),
    noHtmlTags('text')
  ],
  validateRequest,
  async (req, res) => {
    try {
      await ensurePaymentsSchema();
      const { text, doctorId, doctorName, doctorSpecialty, verifiedDni, mode } = req.body;
      const targetDocId = Number(doctorId) || 1;
      const requestedRoom = String(req.body.sessionId || '').trim();
      const clientHeaderSession = String(req.headers['x-client-session'] || '').trim();
      const sessionId = requestedRoom.startsWith('apt_')
        ? requestedRoom
        : (clientHeaderSession || requestedRoom || 'default');
      const authUser = getOptionalUser(req);
      const isStaffSender = Boolean(authUser && (authUser.role === 'admin' || authUser.role === 'doctor'));

      // Verificar que sea personal clínico o paciente con cita reservada/pagada
      let isAuthorizedChat = isStaffSender;
      if (sessionId.startsWith('apt_')) {
        const aptIdNum = Number(sessionId.replace('apt_', ''));
        if (aptIdNum) {
          const [aptRows] = await pool.execute(
            'SELECT id, payment_status FROM appointments WHERE id = ? LIMIT 1',
            [aptIdNum]
          );
          if (aptRows.length > 0 && aptRows[0].payment_status === 'ATENDIDA') {
            return res.status(400).json({
              error: 'Esta consulta ya fue finalizada. El historial permanece guardado como evidencia clínica.',
              consultationEnded: true
            });
          }
          if (!isStaffSender) {
            isAuthorizedChat = aptRows.length > 0;
          }
        }
      }
      if (!isAuthorizedChat) {
        if (authUser) {
          const [aptRows] = await pool.execute(
            'SELECT id FROM appointments WHERE user_id = ? OR (session_id IS NOT NULL AND session_id = ?) LIMIT 1',
            [authUser.id, clientHeaderSession || sessionId]
          );
          isAuthorizedChat = aptRows.length > 0;
        } else if (clientHeaderSession && clientHeaderSession !== 'default') {
          const [aptRows] = await pool.execute(
            'SELECT id FROM appointments WHERE session_id = ? LIMIT 1',
            [clientHeaderSession]
          );
          isAuthorizedChat = aptRows.length > 0;
        }
      }
      if (!isAuthorizedChat && verifiedDni && String(verifiedDni).trim().length >= 6) {
        const [dniRows] = await pool.execute(
          'SELECT id FROM appointments WHERE patient_name LIKE ? LIMIT 1',
          [`%${String(verifiedDni).trim()}%`]
        );
        isAuthorizedChat = dniRows.length > 0;
      }

      if (!isAuthorizedChat) {
        return res.status(403).json({
          error: 'Debes tener una teleconsulta reservada y confirmada para ingresar a la Sala de Consulta.'
        });
      }

      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      // Si envía un médico/admin real: activa modo en vivo y guarda mensaje real del médico (sin bot)
      if (isStaffSender) {
        liveDoctorRooms.add(sessionId);
        const [docRes] = await pool.execute(
          'INSERT INTO messages (doctor_id, session_id, sender, text, time) VALUES (?, ?, ?, ?, ?)',
          [targetDocId, sessionId, 'doctor', text.trim(), now]
        );
        return res.status(201).json({
          userMessage: null,
          doctorReply: { id: docRes.insertId, doctorId: targetDocId, sender: 'doctor', text: text.trim(), time: now },
          liveMode: true
        });
      }

      // Obtener los últimos 8 mensajes de esta sesión antes de insertar el nuevo para dar memoria real al bot
      const isAptRoom = sessionId.startsWith('apt_');
      const [historyRows] = isAptRoom
        ? await pool.execute(
            'SELECT sender, text FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT 8',
            [sessionId]
          )
        : await pool.execute(
            'SELECT sender, text FROM messages WHERE doctor_id = ? AND session_id = ? ORDER BY id DESC LIMIT 8',
            [targetDocId, sessionId]
          );
      const history = [...historyRows].reverse();

      const [userRes] = await pool.execute(
        'INSERT INTO messages (doctor_id, session_id, sender, text, time) VALUES (?, ?, ?, ?, ?)',
        [targetDocId, sessionId, 'user', text.trim(), now]
      );

      // Si el paciente eligió explícitamente IA, desactivar el bloqueo de liveMode; si está en modo vivo, el bot NO interrumpe
      if (mode === 'ai') {
        liveDoctorRooms.delete(sessionId);
      }
      if (mode === 'live' || (mode !== 'ai' && liveDoctorRooms.has(sessionId))) {
        liveDoctorRooms.add(sessionId);
        return res.status(201).json({
          userMessage: { id: userRes.insertId, doctorId: targetDocId, sender: 'user', text: text.trim(), time: now },
          doctorReply: null,
          liveMode: true
        });
      }

      const replyText = await generateMedicalAiResponse({
        text: text.trim(),
        doctorName: doctorName || 'Dra. Elena Vargas',
        doctorSpecialty: doctorSpecialty || 'Medicina General',
        history
      });

      const [docRes] = await pool.execute(
        'INSERT INTO messages (doctor_id, session_id, sender, text, time) VALUES (?, ?, ?, ?, ?)',
        [targetDocId, sessionId, 'doctor', replyText, now]
      );

      res.status(201).json({
        userMessage: { id: userRes.insertId, doctorId: targetDocId, sender: 'user', text: text.trim(), time: now },
        doctorReply: { id: docRes.insertId, doctorId: targetDocId, sender: 'doctor', text: replyText, time: now },
        liveMode: false
      });
    } catch {
      res.status(500).json({ error: 'No se pudo enviar el mensaje en este momento.' });
    }
  }
);

module.exports = router;
