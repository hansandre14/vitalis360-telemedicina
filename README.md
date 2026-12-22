# VITALIS 360 — Plataforma de Clínica Digital, Telemedicina & E-Commerce

**VITALIS 360** es una plataforma integral de telemedicina y comercio electrónico médico orientada al mercado peruano e internacional. Conecta pacientes con médicos especialistas colegiados (CMP), valida identidad en tiempo real mediante **RENIEC (`apis.net.pe`)**, ofrece pre-triaje clínico inteligente con **Google Gemini**, gestiona recetas médicas electrónicas firmadas por médicos y procesa pagos reales y seguros con **Tarjeta (Luhn + Tokenización)**, **Yape / Plin (`951 131 970` + comprobante adjunto)**, **Mercado Pago Checkout Pro** y **PayPal Orders API v2**.

---

## 1. Arquitectura Tecnológica en la Nube

```text
┌────────────────────────────┐       HTTPS + VITE_API_URL       ┌──────────────────────────────┐
│  Frontend SPA (React 19)   │ ───────────────────────────────▶ │  Backend REST API (Express)  │
│  Vercel / Netlify + CDN    │                                  │  Render / Railway            │
│  Dominio Propio + SSL TLS  │ ◀─────────────────────────────── │  Node.js + JWT + Anti-XSS    │
└────────────────────────────┘                                  └──────────────┬───────────────┘
                                                                               │ MySQL SSL/TLS
                                                                               ▼
                                                                ┌──────────────────────────────┐
                                                                │  Base de Datos en la Nube    │
                                                                │  Aiven MySQL / TiDB / Railway│
                                                                └──────────────────────────────┘
```

### Integraciones Externas
* **Identidad Civil:** API RENIEC v2 (`apis.net.pe`) para autocompletado automático por DNI (con soporte para CE y Pasaporte).
* **Inteligencia Artificial Clínica:** Google Gemini (`gemini-2.0-flash`) con memoria conversacional por sesión y motor de respaldo clínico local. *Cumplimiento MINSA/DIGEMID: la IA realiza pre-triaje orientativo y nunca prescribe medicamentos restringidos de forma autónoma.*
* **Pasarelas de Pago:**
  * **PayPal Orders API v2** (OAuth2 + `create-order` + `capture-order` en Sandbox/Live).
  * **Mercado Pago Checkout Pro** (Preferencias PEN + verificación por `payments/search` y `merchant_orders/search`).
  * **Tarjeta Crédito/Débito** (Validación Luhn Mod-10 + tokenización de un solo uso + cálculo IGV 18% en centavos en el servidor).
  * **Yape / Plin (`951 131 970`)** con carga real de imagen de comprobante (`/uploads/vouchers`) y notificación por WhatsApp.

---

## 2. Controles de Seguridad Implementados (Auditoría OWASP)

| Control | Implementación |
| :--- | :--- |
| **Protección Anti-XSS** | Middleware global en `backend/routes/api.js` que bloquea etiquetas HTML/scripts en `POST`, `PUT` y `PATCH`, más validación en formularios React. |
| **Prevención IDOR (OWASP API1)** | `GET /appointments`, `PUT /appointments/:id` y `DELETE /appointments/:id` validan propiedad por `user_id` (JWT), `x-client-session` o rol `doctor`/`admin`. |
| **RBAC y Privilegios** | `/api/auth/register` fuerza el rol `paciente`. La creación de médicos/admins (`/api/admin/users`) y emisión de recetas (`/api/prescriptions`) exige JWT válido y rol autorizado. |
| **Rate Limiting & Headers** | Limitador de peticiones en `/api/auth/login`, `/api/auth/register` y `/api/payments`. Cabeceras `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` y `HSTS` en producción. |
| **CORS Estricto** | Lista blanca dinámica mediante `FRONTEND_URL` (soporta múltiples orígenes y variantes `www`). |
| **Integridad Financiera** | Cálculo de tarifas, cupones e IGV (18%) ejecutado exclusivamente en servidor (`calculateServerTotalsInCents`) + llave de idempotencia y detección de doble reserva de horario. |
| **Secretos Protegidos** | `.gitignore` excluye `.env`, `backend/.env` y comprobantes subidos (`backend/uploads/vouchers/*`). |

---

## 3. Variables de Entorno

### Frontend (`/.env` o Vercel/Netlify Environment Variables)
| Variable | Descripción | Ejemplo |
| :--- | :--- | :--- |
| `VITE_API_URL` | URL pública HTTPS del backend desplegado (sin `/` final). En local se deja vacío para usar proxy de Vite. | `https://vitalis360-backend.onrender.com` |
| `VITE_GOOGLE_CLIENT_ID` | Client ID público de Google OAuth 2.0 para inicio de sesión en un clic. | `653170...apps.googleusercontent.com` |

### Backend (`/backend/.env` o Render/Railway Environment Variables)
| Variable | Descripción | Ejemplo |
| :--- | :--- | :--- |
| `NODE_ENV` | Entorno de ejecución | `production` |
| `PORT` | Puerto HTTP del servidor (Render lo asigna automáticamente) | `4000` |
| `FRONTEND_URL` | Orígenes permitidos por CORS (separados por coma) | `https://www.vitalis360salud.xyz,https://vitalis360-salud2.vercel.app` |
| `DATABASE_URL` | URI completa MySQL Cloud (opcional si usas variables `DB_*`) | `mysql://user:pass@host:port/defaultdb` |
| `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` | Credenciales individuales MySQL | `mysql-xxx.aivencloud.com` |
| `DB_SSL` | Habilita TLS/SSL hacia MySQL en la nube | `true` |
| `JWT_SECRET` | Clave secreta para firmar tokens JWT | `<clave_larga_aleatoria>` |
| `WEBHOOK_SECRET` | Clave HMAC-SHA256 para webhooks de pago | `<secreto_aleatorio>` |
| `RENIEC_API_TOKEN` | Token de `apis.net.pe` para consultas DNI | `apis-token-...` |
| `GEMINI_API_KEY` | API Key de Google AI Studio (Gemini) | `AIza...` |
| `GOOGLE_CLIENT_ID` | Client ID de Google OAuth 2.0 para validar ID tokens en el servidor | `653170...apps.googleusercontent.com` |
| `BREVO_API_KEY` / `SMTP_USER` | Envío real de códigos OTP de recuperación por API HTTPS (puerto 443) | `xkeysib-...` |
| `PAYPAL_CLIENT_ID` / `PAYPAL_CLIENT_SECRET` / `PAYPAL_MODE` | Credenciales PayPal REST (`sandbox` o `live`) | `sandbox` |
| `MERCADOPAGO_PUBLIC_KEY` / `MERCADOPAGO_ACCESS_TOKEN` / `MERCADOPAGO_MODE` | Credenciales Mercado Pago (`sandbox` o `live`) | `sandbox` |

---

## 4. Endpoints Principales de la API REST (`/api`)

| Método | Ruta | Acceso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Público | Verifica estado del servidor y conexión MySQL. |
| `GET` | `/api/reniec/:dni` | Público | Consulta nombres completos por DNI en RENIEC. |
| `POST` | `/api/auth/register` | Público | Registro seguro de nuevos pacientes (`role: paciente`, clave fuerte). |
| `POST` | `/api/auth/login` | Público | Autenticación JWT con `bcryptjs`. |
| `POST` | `/api/auth/google` | Público | Inicio de sesión / registro real con Google OAuth 2.0. |
| `POST` | `/api/auth/forgot-password` / `reset-password` | Público | Recuperación de contraseña con código OTP de 6 dígitos enviado por correo. |
| `GET` | `/api/admin/metrics` | Admin | Métricas ejecutivas en tiempo real (ingresos, citas, staff, recetas). |
| `GET/POST` | `/api/admin/users` | Admin | Lista y crea cuentas institucionales (`doctor` vinculado a `doctor_id` o `admin`). |
| `GET` | `/api/doctors` | Público | Lista especialistas con filtro por especialidad o búsqueda. |
| `GET` | `/api/doctors/:id/booked-slots` | Público | Consulta bloques horarios de 30 min ocupados por fecha para evitar cruces. |
| `POST/PUT/DELETE` | `/api/doctors/:id` | Admin | Gestión CRUD del staff médico colegiado. |
| `GET` | `/api/payments/config` | Público | Estado de pasarelas configuradas y número Yape oficial. |
| `POST` | `/api/payments/paypal/create-order` / `capture-order` | Público | Crea y captura órdenes reales en PayPal Orders API v2. |
| `POST` | `/api/payments/mercadopago/preference` / `verify-order` | Público | Genera y verifica pagos Checkout Pro en Mercado Pago. |
| `POST` | `/api/payments/checkout` | Público | Valida pago, anti-cruce de horario, registra cita, pago y comprobante electrónico. |
| `GET/PUT/DELETE` | `/api/appointments` | Propietario / Staff | Consulta (filtrada por `doctor_id` para médicos), reprogramación y cancelación anti-IDOR. |
| `PUT` | `/api/appointments/:id/complete` | Doctor / Admin | Finaliza la teleconsulta, cierra el chat y conserva el historial clínico. |
| `GET` | `/api/appointments/status/:dni` | Público | Consulta citas y recetas electrónicas por documento. |
| `GET/POST` | `/api/prescriptions` | Doctor / Admin | Emite y consulta recetas electrónicas filtradas por médico firmante (CMP). |
| `GET/POST` | `/api/messages` | Sesión / Cita | Historial persistente en sala privada (`apt_<id>`), Bot Pre-Triaje IA y chat en vivo. |
| `POST` | `/api/messages/mode` | Sesión / Staff | Alterna entre Pre-Triaje IA (Bot) y Médico en Vivo en la sala de consulta. |

---

## 5. Flujos Clínicos y E-Commerce Implementados

* **Agenda sin cruces y ciclo de vida:** Bloques de 30 minutos validados en frontend y backend (`< 30 min`), campo de **Antecedentes Clínicos** y clasificación automática de citas en **Próximas / Activas (`PROGRAMADA`)** vs **Historial (`ATENDIDA` / `VENCIDA / NO ASISTIÓ`)** sin borrar registros médicos ni contables.
* **Sala de Teleconsulta en Vivo (Médico ↔ Paciente):** Zona dedicada para alternar entre **Pre-Triaje IA (Bot)** y **Médico en Vivo**, sincronización cada 2.5s con historial completo persistente en MySQL, temporizador de 30:00 y botón **`Finalizar Consulta`** para el especialista.
* **Comprobantes y Recetas PDF en 1 Página:** Generador aislado (`src/utils/printDocument.js`) para descargar Boletas/Facturas Electrónicas (en todos los medios de pago) y Recetas Médicas Electrónicas firmadas con CMP en una sola hoja A4 limpia.

---

## 5. Ejecución Local

```bash
# 1. Instalar dependencias del Frontend y Backend
npm install
cd backend && npm install

# 2. Configurar variables de entorno
# Copiar backend/.env.example a backend/.env y completar credenciales MySQL/APIs

# 3. Iniciar Backend (puerto 4000)
cd backend
npm start

# 4. Iniciar Frontend (puerto 5173) en otra terminal
npm run dev
```

---

## 6. Despliegue en Producción (Hosting + Base de Datos + Dominio Propio)

* **Dominio Propio con HTTPS (Vercel + Porkbun):** `https://www.vitalis360salud.xyz` *(mirror Vercel: `https://vitalis360-salud2.vercel.app`)*
* **Backend REST API HTTPS (Render):** `https://vitalis360-backend.onrender.com` *(Healthcheck: `/api/health`)*
* **Base de Datos Cloud (Aiven MySQL 8.4):** Conexión cifrada `DB_SSL=true` con creación automática de esquema y datos semilla.
* **Disponibilidad Continua:** Monitor HTTP en **UptimeRobot** consultando `/api/health` cada 5 minutos.

### Checklist de Verificación ante Cliente / Institución (Evaluación)
1. **Variables de Entorno:** Todos los secretos (`JWT_SECRET`, `GEMINI_API_KEY`, `RENIEC_API_TOKEN`, `BREVO_API_KEY`, `PAYPAL_*`, `MERCADOPAGO_*`, `DB_*`) residen exclusivamente en **Render Environment** y **Vercel Environment Variables** (nunca en GitHub).
2. **HTTPS End-to-End:** Certificado SSL activo en `https://www.vitalis360salud.xyz`, API en `https://vitalis360-backend.onrender.com` y conexión MySQL con `DB_SSL=true` más cabeceras HSTS.
3. **Documentación Técnica:** Arquitectura, controles OWASP, tabla de variables, endpoints REST y guía operativa documentados en `README.md` y `GUIA_SUSTENTACION_VITALIS360.md`.
4. **Funcionamiento Real:** Registro/login con Google o correo, recuperación OTP real por email, autocompletado RENIEC, reserva sin cruce de horarios, pago con boleta PDF en 1 hoja, chat en vivo Médico ↔ Paciente y emisión de receta electrónica CMP.
