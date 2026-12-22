// backend/models/db.js
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
require('dotenv').config();

function resolveDbConfig() {
  const rawUri = String(process.env.DATABASE_URL || process.env.MYSQL_URL || '').trim();
  let host = process.env.DB_HOST || '127.0.0.1';
  let user = process.env.DB_USER || 'root';
  let password = process.env.DB_PASSWORD || '';
  let port = Number(process.env.DB_PORT) || 3306;
  let database = process.env.DB_NAME || 'vitalis_db';

  if (rawUri) {
    try {
      const parsed = new URL(rawUri);
      host = parsed.hostname || host;
      user = decodeURIComponent(parsed.username || user);
      password = decodeURIComponent(parsed.password || password);
      port = parsed.port ? Number(parsed.port) : port;
      const pathDb = parsed.pathname.replace(/^\//, '');
      if (pathDb) database = pathDb;
    } catch (err) {
      console.warn('⚠️ DATABASE_URL inválida, usando variables DB_*:', err.message);
    }
  }

  const isLocalHost = host === '127.0.0.1' || host === 'localhost';
  const useSsl =
    process.env.DB_SSL === 'true' || (!isLocalHost && process.env.DB_SSL !== 'false');

  const config = { host, user, password, port };
  if (useSsl) {
    config.ssl = { rejectUnauthorized: false };
  }

  return { config, database };
}

const { config: dbConfig, database: DB_NAME } = resolveDbConfig();

// Pool de conexiones MySQL para las consultas de la API
const pool = mysql.createPool({
  ...dbConfig,
  database: DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// Función que inicializa la BD, las tablas y los datos iniciales automáticamente
const initMySQL = async () => {
  try {
    // 1. Crear la base de datos si no existe (en proveedores cloud como Aiven/TiDB la BD ya viene creada)
    try {
      const tempConn = await mysql.createConnection(dbConfig);
      await tempConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
      );
      await tempConn.end();
    } catch {
      // Continuar usando la base de datos ya provista por el proveedor cloud
    }

    // 2. Crear tabla de Usuarios (Autenticación y Roles)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        email VARCHAR(120) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        role ENUM('paciente', 'doctor', 'admin') DEFAULT 'paciente',
        doctor_id INT DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    try { await pool.query(`ALTER TABLE users ADD COLUMN doctor_id INT DEFAULT NULL`); } catch {}

    // 3. Crear tabla de Doctores
    await pool.query(`
      CREATE TABLE IF NOT EXISTS doctors (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        cmp VARCHAR(40) NOT NULL,
        specialty VARCHAR(80) NOT NULL,
        experience VARCHAR(80) NOT NULL,
        availability VARCHAR(120) NOT NULL,
        price DECIMAL(10,2) NOT NULL,
        avatar VARCHAR(255) NOT NULL
      );
    `);

    // 4. Crear tabla de Citas Médicas (Relacionada con doctors)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS appointments (
        id BIGINT PRIMARY KEY,
        doctor_id INT NOT NULL,
        patient_name VARCHAR(150) NOT NULL,
        date_time VARCHAR(80) NOT NULL,
        reason VARCHAR(255) NOT NULL,
        payment_method VARCHAR(60) NOT NULL,
        transaction_id VARCHAR(80) DEFAULT NULL,
        amount DECIMAL(10,2) DEFAULT 60.00,
        payment_status VARCHAR(40) DEFAULT 'PAGADO',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE
      );
    `);

    // Asegurar columnas nuevas en caso la tabla appointments ya existiera de antes
    try {
      await pool.query(`ALTER TABLE appointments ADD COLUMN transaction_id VARCHAR(80) DEFAULT NULL`);
    } catch {}
    try {
      await pool.query(`ALTER TABLE appointments ADD COLUMN amount DECIMAL(10,2) DEFAULT 60.00`);
    } catch {}
    try {
      await pool.query(`ALTER TABLE appointments ADD COLUMN payment_status VARCHAR(40) DEFAULT 'PAGADO'`);
    } catch {}
    try {
      await pool.query(`ALTER TABLE appointments ADD COLUMN user_id INT DEFAULT NULL`);
    } catch {}
    try {
      await pool.query(`ALTER TABLE appointments ADD COLUMN session_id VARCHAR(80) DEFAULT NULL`);
    } catch {}
    try {
      await pool.query(`ALTER TABLE appointments ADD COLUMN eps_reimbursement VARCHAR(60) DEFAULT NULL`);
    } catch {}
    try {
      await pool.query(`ALTER TABLE appointments ADD COLUMN clinical_history TEXT DEFAULT NULL`);
    } catch {}

    // 4.5. Crear tabla de Transacciones de Pasarela de Pagos (E-Commerce Semana 8 y 9)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS payments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        transaction_id VARCHAR(80) NOT NULL UNIQUE,
        appointment_id BIGINT DEFAULT NULL,
        patient_name VARCHAR(150) NOT NULL,
        patient_dni VARCHAR(20) NOT NULL,
        doctor_name VARCHAR(120) NOT NULL,
        payment_method VARCHAR(60) NOT NULL,
        card_last4 VARCHAR(10) DEFAULT NULL,
        token_id VARCHAR(100) DEFAULT NULL,
        idempotency_key VARCHAR(100) DEFAULT NULL,
        coupon_code VARCHAR(40) DEFAULT NULL,
        discount DECIMAL(10,2) DEFAULT 0.00,
        subtotal DECIMAL(10,2) NOT NULL,
        igv DECIMAL(10,2) NOT NULL,
        total DECIMAL(10,2) NOT NULL,
        status ENUM('PENDIENTE', 'APROBADO', 'FALLIDA', 'RECHAZADO', 'REEMBOLSADO') DEFAULT 'APROBADO',
        webhook_event_id VARCHAR(100) DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    try { await pool.query(`ALTER TABLE payments MODIFY COLUMN status VARCHAR(40) DEFAULT 'APROBADO'`); } catch {}
    try { await pool.query(`ALTER TABLE payments ADD COLUMN token_id VARCHAR(100) DEFAULT NULL`); } catch {}
    try { await pool.query(`ALTER TABLE payments ADD COLUMN idempotency_key VARCHAR(100) DEFAULT NULL`); } catch {}
    try { await pool.query(`ALTER TABLE payments ADD COLUMN coupon_code VARCHAR(40) DEFAULT NULL`); } catch {}
    try { await pool.query(`ALTER TABLE payments ADD COLUMN discount DECIMAL(10,2) DEFAULT 0.00`); } catch {}
    try { await pool.query(`ALTER TABLE payments ADD COLUMN webhook_event_id VARCHAR(100) DEFAULT NULL`); } catch {}
    try { await pool.query(`ALTER TABLE payments ADD COLUMN voucher_url VARCHAR(255) DEFAULT NULL`); } catch {}

    // 4.6. Crear tabla de Recetas Médicas Electrónicas (Solo emitidas por Médicos CMP)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS prescriptions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        prescription_code VARCHAR(40) NOT NULL UNIQUE,
        appointment_id BIGINT DEFAULT NULL,
        patient_name VARCHAR(150) NOT NULL,
        patient_dni VARCHAR(20) NOT NULL,
        doctor_name VARCHAR(120) NOT NULL,
        doctor_cmp VARCHAR(40) NOT NULL,
        specialty VARCHAR(80) NOT NULL,
        diagnosis VARCHAR(255) NOT NULL,
        medications TEXT NOT NULL,
        indications TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 5. Crear tabla de Mensajes del Chat
    await pool.query(`
      CREATE TABLE IF NOT EXISTS messages (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        doctor_id INT NOT NULL,
        session_id VARCHAR(80) DEFAULT 'default',
        sender ENUM('user', 'doctor') NOT NULL,
        text TEXT NOT NULL,
        time VARCHAR(30) NOT NULL
      );
    `);
    try { await pool.query(`ALTER TABLE messages ADD COLUMN session_id VARCHAR(80) DEFAULT 'default'`); } catch {}

    // 6. Poblar Usuarios iniciales y cuentas individuales para los 6 especialistas (bcrypt)
    const salt = await bcrypt.genSalt(10);
    const seedUsers = [
      ['Admin Vitalis', 'admin@vitalis.pe', 'admin123', 'admin', null],
      ['Dra. Elena Vargas', 'elena@vitalis.pe', 'doctor123', 'doctor', 1],
      ['Dr. Carlos Ruiz', 'carlos@vitalis.pe', 'doctor123', 'doctor', 2],
      ['Dra. Sofía Mendoza', 'sofia@vitalis.pe', 'doctor123', 'doctor', 3],
      ['Dr. Jorge Cárdenas', 'jorge@vitalis.pe', 'doctor123', 'doctor', 4],
      ['Dra. Valeria Quispe', 'valeria@vitalis.pe', 'doctor123', 'doctor', 5],
      ['Dr. Martín Salazar', 'martin@vitalis.pe', 'doctor123', 'doctor', 6],
      ['Hans Pérez', 'paciente@vitalis.pe', 'paciente123', 'paciente', null]
    ];
    for (const [uName, uEmail, uPass, uRole, uDocId] of seedUsers) {
      const [exists] = await pool.execute('SELECT id, doctor_id FROM users WHERE email = ?', [uEmail]);
      if (exists.length === 0) {
        await pool.execute(
          'INSERT INTO users (name, email, password_hash, role, doctor_id) VALUES (?, ?, ?, ?, ?)',
          [uName, uEmail, await bcrypt.hash(uPass, salt), uRole, uDocId]
        );
      } else if (uDocId && !exists[0].doctor_id) {
        await pool.execute('UPDATE users SET doctor_id = ? WHERE id = ?', [uDocId, exists[0].id]);
      }
    }

    // 7. Poblar Doctores iniciales si está vacía
    const [docRows] = await pool.query('SELECT COUNT(*) AS count FROM doctors');
    if (docRows[0].count === 0) {
      await pool.query(`
        INSERT INTO doctors (id, name, cmp, specialty, experience, availability, price, avatar) VALUES
        (1, 'Dra. Elena Vargas', 'CMP 064821', 'Medicina General', '10 años de experiencia', 'Lun - Vie (08:00 - 16:00)', 60.00, 'https://randomuser.me/api/portraits/women/44.jpg'),
        (2, 'Dr. Carlos Ruiz', 'CMP 058392', 'Pediatría', '8 años de experiencia', 'Mar - Jue (09:00 - 13:00)', 85.00, 'https://randomuser.me/api/portraits/men/32.jpg'),
        (3, 'Dra. Sofía Mendoza', 'CMP 071204', 'Dermatología', '6 años de experiencia', 'Lun, Mié y Vie (14:00 - 18:00)', 110.00, 'https://randomuser.me/api/portraits/women/68.jpg'),
        (4, 'Dr. Jorge Cárdenas', 'CMP 049110', 'Cardiología', '15 años de experiencia', 'Lun - Vie (10:00 - 14:00)', 130.00, 'https://randomuser.me/api/portraits/men/67.jpg'),
        (5, 'Dra. Valeria Quispe', 'CMP 078931', 'Psicología', '7 años de experiencia', 'Lun - Sáb (09:00 - 19:00)', 90.00, 'https://randomuser.me/api/portraits/women/33.jpg'),
        (6, 'Dr. Martín Salazar', 'CMP 062190', 'Nutrición', '9 años de experiencia', 'Mar, Jue y Sáb (08:00 - 14:00)', 75.00, 'https://randomuser.me/api/portraits/men/52.jpg');
      `);
    }

    // 8. Poblar 1 cita inicial y 1 mensaje inicial si están vacías
    const [aptRows] = await pool.query('SELECT COUNT(*) AS count FROM appointments');
    if (aptRows[0].count === 0) {
      await pool.query(
        'INSERT INTO appointments (id, doctor_id, patient_name, date_time, reason, payment_method) VALUES (?, ?, ?, ?, ?, ?)',
        [101, 1, 'Paciente Titular (DNI: 74859612)', '2026-11-05 16:30', 'Control general y lectura de exámenes', 'Yape / Plin']
      );
    }

    const [msgRows] = await pool.query('SELECT COUNT(*) AS count FROM messages');
    if (msgRows[0].count === 0) {
      await pool.query(
        'INSERT INTO messages (doctor_id, sender, text, time) VALUES (?, ?, ?, ?)',
        [1, 'doctor', 'Hola, soy la Dra. Elena Vargas, especialista en Medicina General. Bienvenida(o) a la Sala de Teleconsulta de VITALIS 360. ¿Qué síntomas o consulta de salud deseas evaluar hoy?', 'En línea']
      );
    }

    console.log(`✅ Base de datos MySQL (${DB_NAME}) conectada y tablas verificadas.`);
  } catch (error) {
    console.error(
      '⚠️ Error conectando a MySQL. Verifica tu servidor MySQL local o las credenciales DB_*/DATABASE_URL en la nube:',
      error.message
    );
  }
};

module.exports = { pool, initMySQL };