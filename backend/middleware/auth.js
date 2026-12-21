// backend/middleware/auth.js
const jwt = require('jsonwebtoken');

const getJwtSecret = () => {
  if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
    console.warn('⚠️ ADVERTENCIA DE SEGURIDAD: Configure JWT_SECRET en las variables de entorno de producción.');
  }
  return process.env.JWT_SECRET || 'vitalis_360_clave_secreta_jwt_2026';
};

const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Acceso denegado. Token JWT requerido.' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, getJwtSecret());
    req.user = decoded;
    next();
  } catch {
    return res.status(403).json({ error: 'Token inválido o expirado.' });
  }
};

const authorizeRoles = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Acceso restringido. Requiere rol: ${allowedRoles.join(' o ')}`
      });
    }
    next();
  };
};

module.exports = { verifyToken, authorizeRoles, getJwtSecret };