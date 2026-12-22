// backend/server.js
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
require('dotenv').config();
const { initMySQL } = require('./models/db');
const apiRoutes = require('./routes/api');

const app = express();
const PORT = process.env.PORT || 4000;
const isProduction = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');
app.set('trust proxy', 1);

const vouchersDir = path.join(__dirname, 'uploads', 'vouchers');
if (!fs.existsSync(vouchersDir)) {
  fs.mkdirSync(vouchersDir, { recursive: true });
}

// Cabeceras de seguridad HTTP (equivalente a Helmet)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Rate limiter nativo en memoria para proteger endpoints sensibles contra fuerza bruta
function createRateLimiter({ windowMs, max, message }) {
  const hits = new Map();
  return (req, res, next) => {
    const ip = String(req.ip || req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();
    const now = Date.now();
    const record = hits.get(ip);

    if (!record || now > record.resetAt) {
      hits.set(ip, { count: 1, resetAt: now + windowMs });
      return next();
    }

    record.count += 1;
    if (record.count > max) {
      return res.status(429).json({
        error: message || 'Demasiadas solicitudes desde esta red. Intente nuevamente en unos minutos.'
      });
    }
    return next();
  };
}

const rawExtraOrigins = String(process.env.FRONTEND_URL || '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

const expandedExtraOrigins = [];
for (const originUrl of rawExtraOrigins) {
  expandedExtraOrigins.push(originUrl);
  if (originUrl.startsWith('https://www.')) {
    expandedExtraOrigins.push(originUrl.replace('https://www.', 'https://'));
  } else if (originUrl.startsWith('https://')) {
    expandedExtraOrigins.push(originUrl.replace('https://', 'https://www.'));
  }
}

const allowedOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://vitalis360salud.xyz',
  'https://www.vitalis360salud.xyz',
  ...expandedExtraOrigins
]);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/$/, '');
      if (
        allowedOrigins.has(normalized) ||
        /^https:\/\/vitalis360-[a-z0-9-]+\.vercel\.app$/i.test(normalized)
      ) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-client-session']
  })
);

app.use(express.json({ limit: '6mb' }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.get('/', (req, res) => {
  res.status(200).json({
    service: 'VITALIS 360 API',
    status: 'online',
    version: '4.0.0',
    health: '/api/health'
  });
});

app.use(
  '/api/auth/login',
  createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: 'Demasiados intentos de inicio de sesión. Espera 15 minutos antes de volver a intentar.'
  })
);
app.use(
  '/api/auth/register',
  createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: 'Demasiados registros desde esta red. Intenta nuevamente más tarde.'
  })
);
app.use(
  '/api/payments',
  createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 60,
    message: 'Límite de operaciones de pago alcanzado temporalmente. Intenta en unos minutos.'
  })
);

app.use('/api', apiRoutes);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Servidor Backend VITALIS 360 activo en el puerto ${PORT}`);
  initMySQL();
});
