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

### Backend (`/backend/.env` o Render/Railway Environment Variables)
| Variable | Descripción | Ejemplo |
| :--- | :--- | :--- |
| `NODE_ENV` | Entorno de ejecución | `production` |
| `PORT` | Puerto HTTP del servidor (Render lo asigna automáticamente) | `4000` |
| `FRONTEND_URL` | Orígenes permitidos por CORS (separados por coma) | `https://vitalis360.com,https://vitalis360.vercel.app` |
| `DATABASE_URL` | URI completa MySQL Cloud (opcional si usas variables `DB_*`) | `mysql://user:pass@host:port/defaultdb` |
| `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` | Credenciales individuales MySQL | `mysql-xxx.aivencloud.com` |
| `DB_SSL` | Habilita TLS/SSL hacia MySQL en la nube | `true` |
| `JWT_SECRET` | Clave secreta para firmar tokens JWT | `<clave_larga_aleatoria>` |
| `WEBHOOK_SECRET` | Clave HMAC-SHA256 para webhooks de pago | `<secreto_aleatorio>` |
| `RENIEC_API_TOKEN` | Token de `apis.net.pe` para consultas DNI | `apis-token-...` |
| `GEMINI_API_KEY` | API Key de Google AI Studio (Gemini) | `AIza...` |
| `PAYPAL_CLIENT_ID` / `PAYPAL_CLIENT_SECRET` / `PAYPAL_MODE` | Credenciales PayPal REST (`sandbox` o `live`) | `sandbox` |
| `MERCADOPAGO_PUBLIC_KEY` / `MERCADOPAGO_ACCESS_TOKEN` / `MERCADOPAGO_MODE` | Credenciales Mercado Pago (`sandbox` o `live`) | `sandbox` |

---

## 4. Endpoints Principales de la API REST (`/api`)

| Método | Ruta | Acceso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Público | Verifica estado del servidor y conexión MySQL. |
| `GET` | `/api/reniec/:dni` | Público | Consulta nombres completos por DNI en RENIEC. |
| `POST` | `/api/auth/register` | Público | Registro seguro de nuevos pacientes (`role: paciente`). |
| `POST` | `/api/auth/login` | Público | Autenticación JWT con `bcryptjs`. |
| `POST` | `/api/admin/users` | Admin | Crea cuentas institucionales (`doctor` o `admin`). |
| `GET` | `/api/doctors` | Público | Lista especialistas con filtro por especialidad o búsqueda. |
| `POST/PUT/DELETE` | `/api/doctors/:id` | Doctor / Admin | Gestión CRUD del staff médico colegiado. |
| `GET` | `/api/payments/config` | Público | Estado de pasarelas configuradas y número Yape oficial. |
| `POST` | `/api/payments/paypal/create-order` | Público | Crea orden real en PayPal Orders API v2. |
| `POST` | `/api/payments/paypal/capture-order` | Público | Verifica y captura el pago aprobado en PayPal. |
| `POST` | `/api/payments/mercadopago/preference` | Público | Genera preferencia Checkout Pro en Mercado Pago. |
| `POST` | `/api/payments/mercadopago/verify-order` | Público | Verifica estado aprobado en Mercado Pago API. |
| `POST` | `/api/payments/checkout` | Público | Valida pago, registra cita, pago y comprobante electrónico. |
| `GET/PUT/DELETE` | `/api/appointments` | Propietario / Staff | Consulta, reprogramación y cancelación protegida anti-IDOR. |
| `GET` | `/api/appointments/status/:dni` | Público | Consulta citas y recetas electrónicas por documento. |
| `POST` | `/api/prescriptions` | Doctor / Admin | Emite receta electrónica con firma colegiada CMP. |
| `GET/POST` | `/api/messages` | Sesión | Historial y consulta en Sala de Pre-Triaje IA. |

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

1. **Base de Datos MySQL Cloud:** Crear instancia gratuita en **Aiven for MySQL** (o TiDB Serverless / Railway), copiar `Host`, `Port`, `User`, `Password`, `Database` y activar `DB_SSL=true`. Al iniciar, el backend crea automáticamente las tablas y datos iniciales.
2. **Backend en Render:** Crear Web Service apuntando a este repositorio con `Root Directory: backend`, `Build Command: npm install`, `Start Command: npm start` y configurar todas las variables de `backend/.env.example` (con `NODE_ENV=production`).
3. **Frontend en Vercel (o Netlify):** Importar el repositorio en Vercel (Framework `Vite`), agregar la variable `VITE_API_URL=https://<tu-backend>.onrender.com` y desplegar. `vercel.json` y `public/_redirects` aseguran el enrutamiento SPA y HTTPS automático.
4. **Dominio Propio + CORS:** Conectar tu dominio en **Vercel → Settings → Domains**, configurar los registros DNS (`A` / `CNAME`) indicados por Vercel y agregar `https://tudominio.com,https://www.tudominio.com,https://tu-app.vercel.app` en `FRONTEND_URL` dentro de Render.
