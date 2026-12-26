try { require('dotenv').config(); } catch (_) {}

const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { GoogleGenAI, Type } = require('@google/genai');
let nodemailer = null;
try { nodemailer = require('nodemailer'); } catch (_) {}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('localhost')
    ? { rejectUnauthorized: false }
    : false,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000
});

let clienteAI = null;
function obtenerClienteAI() {
  if (!clienteAI && process.env.GEMINI_API_KEY) {
    clienteAI = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return clienteAI;
}

let transportadorCorreo = null;
function obtenerTransportadorCorreo() {
  if (transportadorCorreo) return transportadorCorreo;
  if (!nodemailer || !process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return null;
  }
  transportadorCorreo = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT || 587) === 465,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
  return transportadorCorreo;
}

function escaparHTML(texto) {
  return String(texto || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function obtenerUrlSistema(req) {
  const desdeEnv = String(process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || '').trim();
  if (desdeEnv) return desdeEnv.replace(/\/+$/, '');
  if (req) {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim();
    const host = req.get('host');
    if (host) return `${proto}://${host}`;
  }
  return '';
}

function generarTokenSeguro(bytes = 12) {
  return crypto.randomBytes(bytes).toString('hex');
}

function normalizarTelefono10(tel) {
  const digitos = String(tel || '').replace(/\D/g, '');
  if (digitos.length === 12 && digitos.startsWith('52')) return digitos.slice(2);
  if (digitos.length === 13 && digitos.startsWith('521')) return digitos.slice(3);
  return digitos;
}

function esTelefonoInvalidoOFalso(tel10) {
  if (!/^\d{10}$/.test(tel10)) return true;
  if (/^(\d)\1{9}$/.test(tel10)) return true;
  const patronesFalsos = new Set(['1234567890', '0123456789', '9876543210', '1112223334']);
  return patronesFalsos.has(tel10);
}

function generarFolioAuditoria(seccion) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let sufijo = '';
  for (let i = 0; i < 4; i++) {
    sufijo += chars[Math.floor(Math.random() * chars.length)];
  }
  return `AUD-${normalizarSeccion(seccion) || '0000'}-${sufijo}`;
}

function obtenerIPCliente(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return (forwarded || req.ip || '').slice(0, 80);
}

function construirPlantillaCorreoCredenciales({
  nombre,
  rol,
  detalleAsignacion,
  usuario,
  passwordTemporal,
  urlSistema,
  esReenvio = false,
  requiereCambio = true
}) {
  const rolMayus = String(rol || '').toUpperCase();
  const urlLimpia = String(urlSistema || '').trim();
  const etiquetaPassword = requiereCambio ? 'Contraseña temporal' : 'Contraseña de acceso';
  const introTexto = esReenvio
    ? 'Te reenviamos tus credenciales de acceso al Sistema Territorial Cunduacán 2027.'
    : 'Se ha creado tu acceso al Sistema Territorial Cunduacán 2027.';
  const introHtml = esReenvio
    ? 'Te reenviamos los datos de tu cuenta para ingresar al Sistema Territorial:'
    : 'Se ha creado tu cuenta de acceso al Sistema Territorial. Aquí tienes tus datos para ingresar:';
  const notaTexto = requiereCambio
    ? 'Al iniciar sesión por primera vez el sistema te pedirá cambiar tu contraseña.'
    : 'Mantén tus credenciales en un lugar seguro y no las compartas.';
  const notaHtml = requiereCambio
    ? '<strong>Nota de seguridad:</strong> Al iniciar sesión por primera vez, el sistema te pedirá cambiar esta contraseña temporal por una personal.'
    : '<strong>Nota de seguridad:</strong> Mantén tus credenciales en un lugar seguro y no las compartas con terceros.';

  const texto = [
    `Hola ${nombre},`,
    '',
    introTexto,
    `Rol: ${rolMayus}`,
    `Asignación: ${detalleAsignacion}`,
    `Usuario: ${usuario}`,
    `${etiquetaPassword}: ${passwordTemporal}`,
    urlLimpia ? `Acceso al sistema: ${urlLimpia}` : '',
    '',
    notaTexto
  ].filter(Boolean).join('\n');

  const bloqueBotonHtml = urlLimpia
    ? `
      <div style="text-align:center; margin:24px 0 12px 0;">
        <a href="${escaparHTML(urlLimpia)}" target="_blank" rel="noopener noreferrer"
           style="display:inline-block; background:#6b21a8; color:#ffffff; text-decoration:none; font-weight:700; font-size:15px; padding:12px 26px; border-radius:8px;">
          Ingresar al Sistema
        </a>
      </div>
      <p style="margin:0 0 18px 0; text-align:center; font-size:12px; color:#6b7280; word-break:break-all;">
        Si el botón no abre, copia y pega este enlace en tu navegador:<br />
        <a href="${escaparHTML(urlLimpia)}" style="color:#6b21a8;">${escaparHTML(urlLimpia)}</a>
      </p>`
    : '';

  const html = `
<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8" /></head>
<body style="margin:0; padding:0; background:#f5f3ff; font-family:Arial, Helvetica, sans-serif; color:#1f2937;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f3ff; padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px; background:#ffffff; border-radius:12px; overflow:hidden; border:1px solid #e9d5ff;">
          <tr>
            <td style="background:#3b0764; padding:20px 24px; text-align:center;">
              <div style="font-size:11px; letter-spacing:1.4px; text-transform:uppercase; color:#e9d5ff; font-weight:700;">
                Organización Territorial
              </div>
              <div style="font-size:22px; font-weight:700; color:#ffffff; margin-top:4px;">
                Cunduacán 2027
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <p style="margin:0 0 12px 0; font-size:16px;">Hola, <strong>${escaparHTML(nombre)}</strong>:</p>
              <p style="margin:0 0 18px 0; font-size:14px; line-height:1.5; color:#374151;">
                ${introHtml}
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#faf7ff; border:1px solid #e9d5ff; border-radius:10px; padding:14px 16px;">
                <tr>
                  <td style="padding:6px 0; font-size:13px; color:#6b7280; width:42%;">Rol asignado</td>
                  <td style="padding:6px 0; font-size:14px; font-weight:700; color:#3b0764;">${escaparHTML(rolMayus)}</td>
                </tr>
                <tr>
                  <td style="padding:6px 0; font-size:13px; color:#6b7280; border-top:1px solid #ede9fe;">Asignación</td>
                  <td style="padding:6px 0; font-size:14px; font-weight:600; color:#1f2937; border-top:1px solid #ede9fe;">${escaparHTML(detalleAsignacion)}</td>
                </tr>
                <tr>
                  <td style="padding:6px 0; font-size:13px; color:#6b7280; border-top:1px solid #ede9fe;">Usuario</td>
                  <td style="padding:6px 0; font-size:15px; font-weight:700; font-family:monospace; color:#111827; border-top:1px solid #ede9fe;">${escaparHTML(usuario)}</td>
                </tr>
                <tr>
                  <td style="padding:6px 0; font-size:13px; color:#6b7280; border-top:1px solid #ede9fe;">${escaparHTML(etiquetaPassword)}</td>
                  <td style="padding:6px 0; font-size:15px; font-weight:700; font-family:monospace; color:#6b21a8; border-top:1px solid #ede9fe;">${escaparHTML(passwordTemporal)}</td>
                </tr>
              </table>

              ${bloqueBotonHtml}

              <div style="background:#fef3c7; border-left:4px solid #d97706; padding:10px 12px; border-radius:6px; font-size:13px; color:#92400e; line-height:1.45;">
                ${notaHtml}
              </div>
            </td>
          </tr>
          <tr>
            <td style="background:#f9fafb; padding:14px 24px; text-align:center; font-size:12px; color:#6b7280; border-top:1px solid #f3f4f6;">
              Mensaje automático del Sistema Territorial Cunduacán 2027. No compartas tus credenciales.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  return { texto, html };
}

async function enviarCorreoCredenciales({ correoDestino, nombreDestino, asunto, texto, html }) {
  if (process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const payloadBrevo = {
        sender: {
          name: (process.env.BREVO_SENDER_NAME || 'Cunduacan 2027').trim(),
          email: process.env.BREVO_SENDER_EMAIL.trim()
        },
        to: [{ email: correoDestino, name: nombreDestino || correoDestino }],
        subject: asunto,
        textContent: texto
      };
      if (html) payloadBrevo.htmlContent = html;

      const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'api-key': process.env.BREVO_API_KEY.trim()
        },
        body: JSON.stringify(payloadBrevo),
        signal: controller.signal
      });

      if (!resp.ok) {
        const detalle = await resp.text().catch(() => '');
        console.error(`Error Brevo API (${resp.status}):`, detalle);
        return { enviado: false, motivo: `Brevo ${resp.status}: ${detalle.slice(0, 140)}` };
      }

      return { enviado: true, motivo: '' };
    } catch (err) {
      console.error('Error conectando con Brevo API:', err);
      return {
        enviado: false,
        motivo: err.name === 'AbortError' ? 'Timeout conectando con Brevo API' : (err.message || 'Error Brevo API')
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const transporter = obtenerTransportadorCorreo();
  if (!transporter) {
    return { enviado: false, motivo: 'Falta configurar BREVO_API_KEY y BREVO_SENDER_EMAIL en Render' };
  }

  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: correoDestino,
      subject: asunto,
      text: texto,
      html: html || undefined
    });
    return { enviado: true, motivo: '' };
  } catch (mailErr) {
    console.error('Error enviando correo SMTP:', mailErr);
    return { enviado: false, motivo: mailErr?.message || 'error SMTP' };
  }
}

// Catálogo oficial de las 60 secciones electorales de Cunduacán, Tabasco
const SECCIONES_CUNDUACAN = new Set([
  ...Array.from({ length: 59 }, (_, i) => String(609 + i).padStart(4, '0')).filter(s => s !== '0654'),
  '1202',
  '1203'
]);

const REGEX_ACENTOS = /[áéíóúüÁÉÍÓÚÜàèìòùÀÈÌÒÙâêîôûÂÊÎÔÛäëïöüÄËÏÖÜ]/;

function tieneAcentos(txt) {
  return REGEX_ACENTOS.test(String(txt || ''));
}

function quitarAcentosPreservandoEnie(txt) {
  return String(txt || '')
    .replace(/ñ/g, '__enie_min__')
    .replace(/Ñ/g, '__ENIE_MAY__')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/__enie_min__/g, 'ñ')
    .replace(/__ENIE_MAY__/g, 'Ñ');
}

function normalizarTexto(txt) {
  return quitarAcentosPreservandoEnie(txt).trim().toUpperCase();
}

function normalizarCorreo(txt) {
  return String(txt || '').trim().toLowerCase();
}

function normalizarCodigoINE(txt) {
  return String(txt || '').replace(/\s+/g, '').trim().toUpperCase();
}

function normalizarSeccion(sec) {
  const digitos = String(sec || '').replace(/\D/g, '');
  return digitos ? digitos.padStart(4, '0') : '';
}

function normalizarCasillaTipo(tipo) {
  const limpio = normalizarTexto(tipo || 'B1').replace(/[^A-Z0-9]/g, '');
  return limpio || 'B1';
}

function normalizarEvidenciaFoto(fotoRaw) {
  const txt = String(fotoRaw || '').trim();
  if (!txt) return '';
  if (txt.startsWith('data:image/')) return txt;
  return '';
}

function normalizarCoordenada(val, min, max) {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Number(num.toFixed(6));
}

function normalizarGeoPrecision(val) {
  const limpio = normalizarTexto(val || '');
  return ['GPS', 'MANUAL', 'DIRECCION', 'LOCALIDAD', 'SECCION'].includes(limpio) ? limpio : '';
}

function generarUsuarioBase(nombre, rol, seccion, zona) {
  const limpio = quitarAcentosPreservandoEnie(String(nombre || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18) || 'usuario';
  const sufijo = rol === 'rc' && seccion
    ? `_${seccion}`
    : (rol === 'coord_zona' && zona ? `_z${zona}` : '');
  const rand = Math.floor(100 + Math.random() * 900);
  return `${limpio}${sufijo}_${rand}`;
}

function generarPasswordTemporal() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let pass = 'MC';
  for (let i = 0; i < 6; i++) {
    pass += chars[Math.floor(Math.random() * chars.length)];
  }
  return pass;
}

function normalizarListaZonas(zonasRaw, zonaFallback) {
  let arr = [];
  if (Array.isArray(zonasRaw)) {
    arr = zonasRaw.map(z => Number(z)).filter(z => z >= 1 && z <= 20);
  } else if (zonasRaw) {
    arr = String(zonasRaw)
      .split(',')
      .map(z => Number(z.replace(/\D/g, '')))
      .filter(z => z >= 1 && z <= 20);
  }
  if (arr.length === 0 && Number(zonaFallback) >= 1 && Number(zonaFallback) <= 20) {
    arr = [Number(zonaFallback)];
  }
  return Array.from(new Set(arr)).sort((a, b) => a - b);
}

function normalizarCP(cp) {
  const digitos = String(cp || '').replace(/\D/g, '');
  return digitos.length === 5 ? digitos : '';
}

function normalizarFechaNacimiento(fechaRaw) {
  const txt = String(fechaRaw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(txt)) return txt;
  const match = txt.match(/(\d{2})[\/\-](\d{2})[\/\-](\d{4})/);
  if (match) return `${match[3]}-${match[2]}-${match[1]}`;
  return '';
}

function normalizarVigencia(vig) {
  const coincidencias = String(vig || '').match(/\b(19\d{2}|20\d{2})\b/g);
  if (!coincidencias || coincidencias.length === 0) return null;
  return Number(coincidencias[coincidencias.length - 1]);
}

function obtenerPrefijoFolioRol(rol) {
  const r = String(rol || '').trim();
  if (r === 'Coordinador Regional') return 'CRE';
  if (r === 'Coordinador de Zona') return 'CZ';
  if (r === 'Coordinador de Ruta') return 'CR';
  return 'JS';
}

function construirFolioEstructura(rol, id) {
  const prefijo = obtenerPrefijoFolioRol(rol);
  return `${prefijo}-2027-${String(id).padStart(4, '0')}`;
}

function parsearDetalleRutasFila(cfg) {
  if (!cfg) return [];
  try {
    const arr = JSON.parse(cfg.detalle_rutas || '[]');
    if (Array.isArray(arr) && arr.length > 0) {
      return arr
        .map(item => ({
          ruta: Number(item.ruta),
          secciones: Array.isArray(item.secciones)
            ? item.secciones.map(normalizarSeccion).filter(Boolean).sort()
            : []
        }))
        .filter(item => item.ruta >= 1 && item.ruta <= 37);
    }
  } catch (_) {}

  const rutas = String(cfg.rutas || '').split(',').map(r => Number(r.trim())).filter(Boolean);
  const secciones = String(cfg.secciones || '').split(',').map(normalizarSeccion).filter(Boolean);
  if (rutas.length === 1) {
    return [{ ruta: rutas[0], secciones }];
  }
  return rutas.map((r, idx) => ({
    ruta: r,
    secciones: idx === 0 ? secciones : []
  }));
}

function extraerSeccionDeFeature(feature) {
  const props = feature && feature.properties ? feature.properties : {};
  const entRaw = props.ENTIDAD ?? props.entidad ?? props.CVE_ENT ?? props.cve_ent ?? props.ENT ?? props.ent;
  if (entRaw !== undefined && entRaw !== null && String(entRaw).trim() !== '') {
    const entNum = Number(String(entRaw).replace(/\D/g, ''));
    if (entNum && entNum !== 27) return '';
  }

  const posiblesClaves = [
    'SECCION_NORM', 'SECCION', 'seccion', 'Seccion', 'SEC', 'sec',
    'CVE_SEC', 'cve_sec', 'SECCION_ELECTORAL', 'seccion_electoral',
    'NUM_SEC', 'num_sec', 'ID_SECCION', 'id_seccion'
  ];
  for (const clave of posiblesClaves) {
    if (props[clave] !== undefined && props[clave] !== null && String(props[clave]).trim() !== '') {
      const norm = normalizarSeccion(props[clave]);
      if (norm) return norm;
    }
  }
  return '';
}

function obtenerPrimerParCoordenadas(coords) {
  if (!Array.isArray(coords) || coords.length === 0) return null;
  if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
    return [coords[0], coords[1]];
  }
  for (const item of coords) {
    const par = obtenerPrimerParCoordenadas(item);
    if (par) return par;
  }
  return null;
}

// ==========================================
// VALIDACIÓN GEOMÉTRICA SILENCIOSA CONTRA LAS 60 SECCIONES GEOJSON
// ==========================================
function puntoEnAnilloGeoJSON(lng, lat, anillo) {
  if (!Array.isArray(anillo) || anillo.length < 3) return false;
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const xi = Number(anillo[i][0]);
    const yi = Number(anillo[i][1]);
    const xj = Number(anillo[j][0]);
    const yj = Number(anillo[j][1]);
    const intersecta = ((yi > lat) !== (yj > lat)) &&
      (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersecta) dentro = !dentro;
  }
  return dentro;
}

function puntoEnGeometriaGeoJSON(lng, lat, geom) {
  if (!geom || !geom.coordinates) return false;
  if (geom.type === 'Polygon') {
    if (!puntoEnAnilloGeoJSON(lng, lat, geom.coordinates[0])) return false;
    for (let h = 1; h < geom.coordinates.length; h++) {
      if (puntoEnAnilloGeoJSON(lng, lat, geom.coordinates[h])) return false;
    }
    return true;
  }
  if (geom.type === 'MultiPolygon') {
    return geom.coordinates.some(poly => {
      if (!puntoEnAnilloGeoJSON(lng, lat, poly[0])) return false;
      for (let h = 1; h < poly.length; h++) {
        if (puntoEnAnilloGeoJSON(lng, lat, poly[h])) return false;
      }
      return true;
    });
  }
  return false;
}

async function detectarSeccionPorCoordenadas(lat, lng) {
  try {
    let geojson = null;
    const dbRes = await pool.query('SELECT geojson FROM mapa_cartografia WHERE id = 1');
    if (dbRes.rows.length > 0) {
      geojson = JSON.parse(dbRes.rows[0].geojson);
    } else {
      const rutaLocal = path.join(__dirname, 'public', 'mapas', 'cunduacan_secciones.geojson');
      if (fs.existsSync(rutaLocal)) {
        geojson = JSON.parse(fs.readFileSync(rutaLocal, 'utf8'));
      }
    }
    if (!geojson || !Array.isArray(geojson.features) || geojson.features.length === 0) {
      return { disponible: false, seccionDetectada: '' };
    }
    for (const f of geojson.features) {
      if (puntoEnGeometriaGeoJSON(lng, lat, f.geometry)) {
        return {
          disponible: true,
          seccionDetectada: normalizarSeccion(f.properties?.SECCION || '')
        };
      }
    }
    return { disponible: true, seccionDetectada: '' };
  } catch {
    return { disponible: false, seccionDetectada: '' };
  }
}

async function obtenerZonaDeSeccion(seccion) {
  const secNorm = normalizarSeccion(seccion);
  if (!secNorm) return null;
  const res = await pool.query('SELECT zona, rutas, secciones, detalle_rutas FROM configuracion_zonas');
  for (const row of res.rows) {
    const detalle = parsearDetalleRutasFila(row);
    for (const item of detalle) {
      if (item.secciones.includes(secNorm)) {
        return Number(row.zona);
      }
    }
  }
  return null;
}

async function obtenerSeccionesDeZonas(zonasArr) {
  const setSecs = new Set();
  if (!Array.isArray(zonasArr) || zonasArr.length === 0) return setSecs;

  const [cfgRes, estRes] = await Promise.all([
    pool.query('SELECT zona, rutas, secciones, detalle_rutas FROM configuracion_zonas WHERE zona = ANY($1::int[])', [zonasArr]),
    pool.query('SELECT zona, seccion FROM estructura WHERE zona = ANY($1::int[])', [zonasArr])
  ]);

  cfgRes.rows.forEach(row => {
    parsearDetalleRutasFila(row).forEach(item => {
      item.secciones.forEach(s => setSecs.add(normalizarSeccion(s)));
    });
  });

  estRes.rows.forEach(row => {
    String(row.seccion || '').split(',').map(normalizarSeccion).filter(Boolean).forEach(s => setSecs.add(s));
  });

  return setSecs;
}

// Resuelve permisos y alcance territorial del solicitante en Auditoría (admin o capturista)
async function obtenerContextoAuditoriaUsuario(req) {
  const idRaw = req.headers['x-user-id'] ?? req.query.usuario_id ?? (req.body && req.body.usuario_id);
  const rolRaw = String(req.headers['x-user-rol'] ?? req.query.rol ?? (req.body && req.body.rol) ?? '').trim().toLowerCase();

  const idNum = Number(idRaw);
  if (idNum > 0) {
    const uRes = await pool.query(
      'SELECT id, nombre, usuario, rol, zonas_auditoria FROM usuarios WHERE id = $1 LIMIT 1',
      [idNum]
    );
    if (uRes.rows.length > 0) {
      const u = uRes.rows[0];
      if (u.rol === 'admin') {
        return {
          permitido: true,
          esAdmin: true,
          esCapturista: false,
          usuario: u,
          zonasAsignadas: [],
          seccionesPermitidas: null
        };
      }
      if (u.rol === 'capturista') {
        const zonasArr = normalizarListaZonas(u.zonas_auditoria, null);
        const seccionesSet = await obtenerSeccionesDeZonas(zonasArr);
        return {
          permitido: true,
          esAdmin: false,
          esCapturista: true,
          usuario: u,
          zonasAsignadas: zonasArr,
          seccionesPermitidas: seccionesSet
        };
      }
      return { permitido: false, esAdmin: false, esCapturista: false, usuario: u, zonasAsignadas: [], seccionesPermitidas: new Set() };
    }
  }

  // Compatibilidad con llamadas antiguas de admin sin x-user-id
  if (rolRaw === 'admin') {
    return {
      permitido: true,
      esAdmin: true,
      esCapturista: false,
      usuario: { id: null, rol: 'admin', usuario: 'admin' },
      zonasAsignadas: [],
      seccionesPermitidas: null
    };
  }

  return {
    permitido: false,
    esAdmin: false,
    esCapturista: false,
    usuario: null,
    zonasAsignadas: [],
    seccionesPermitidas: new Set()
  };
}

async function seleccionarLineaWhatsAppParaAuditoria(seccion) {
  const cfgRes = await pool.query('SELECT wa_habilitado, modo_reparto FROM auditoria_config WHERE id = 1');
  const cfg = cfgRes.rows[0] || { wa_habilitado: false, modo_reparto: 'ROTACION' };
  if (!cfg.wa_habilitado) return null;

  const lineasRes = await pool.query(`
    SELECT l.*, u.zonas_auditoria AS owner_zonas_auditoria
    FROM auditoria_lineas_wa l
    LEFT JOIN usuarios u ON u.id = l.usuario_id
    WHERE l.activa = TRUE
    ORDER BY l.total_asignados ASC, l.id ASC
  `);
  const lineas = lineasRes.rows;
  if (lineas.length === 0) return null;

  const zonaNum = await obtenerZonaDeSeccion(seccion);
  let elegida = null;

  // Prioridad 1: Línea activa de algún capturista asignado a esa zona
  if (zonaNum) {
    const lineasCapturistaZona = lineas.filter(l => {
      if (!l.usuario_id) return false;
      const zonasCap = normalizarListaZonas(l.owner_zonas_auditoria || l.zonas_asignadas, null);
      return zonasCap.includes(zonaNum);
    });
    if (lineasCapturistaZona.length > 0) {
      elegida = lineasCapturistaZona[0];
    }
  }

  // Prioridad 2: Líneas generales de admin (por rango de zonas o rotación)
  if (!elegida) {
    const lineasGenerales = lineas.filter(l => !l.usuario_id);
    if (lineasGenerales.length > 0) {
      if (cfg.modo_reparto === 'ZONAS' && zonaNum) {
        elegida = lineasGenerales.find(
          l => zonaNum >= Number(l.zona_inicio || 1) && zonaNum <= Number(l.zona_fin || 20)
        ) || null;
      }
      if (!elegida) {
        elegida = lineasGenerales[0];
      }
    }
  }

  // Respaldo final: cualquier línea activa
  if (!elegida) {
    elegida = lineas[0];
  }

  await pool.query(
    'UPDATE auditoria_lineas_wa SET total_asignados = COALESCE(total_asignados, 0) + 1 WHERE id = $1',
    [elegida.id]
  );

  return elegida;
}

function validarDisponibilidadEstructuraEnLista(registrosExistentes, { idExcluir, rol, zonaPrincipal, zonasArr, rutaFinal, seccionesArr }) {
  const rolNorm = rol === 'Coordinador de Sección' ? 'Jefe de Sección' : String(rol || '').trim();
  const otros = registrosExistentes.filter(item => !idExcluir || String(item.id) !== String(idExcluir));

  if (rolNorm === 'Coordinador Regional') {
    const zonasOcupadas = new Set();
    otros.forEach(item => {
      if (item.rol === 'Coordinador Regional') {
        normalizarListaZonas(item.zonas, item.zona).forEach(z => zonasOcupadas.add(z));
      }
    });
    const conflicto = zonasArr.find(z => zonasOcupadas.has(Number(z)));
    if (conflicto) {
      return `La Zona ${conflicto} ya está asignada a otro Coordinador Regional y no se puede volver a asignar.`;
    }
    return null;
  }

  if (rolNorm === 'Coordinador de Zona') {
    const yaExiste = otros.some(
      item => item.rol === 'Coordinador de Zona' && Number(item.zona) === Number(zonaPrincipal)
    );
    if (yaExiste) {
      return `La Zona ${zonaPrincipal} ya tiene un Coordinador de Zona asignado y no se puede duplicar.`;
    }
    return null;
  }

  if (rolNorm === 'Coordinador de Ruta') {
    const yaExiste = otros.some(
      item => item.rol === 'Coordinador de Ruta' && Number(item.ruta) === Number(rutaFinal)
    );
    if (yaExiste) {
      return `La Ruta ${rutaFinal} ya tiene un Coordinador de Ruta asignado y no se puede duplicar.`;
    }
    return null;
  }

  const seccionesOcupadas = new Set();
  otros.forEach(item => {
    if (item.rol === 'Jefe de Sección' || item.rol === 'Coordinador de Sección') {
      String(item.seccion || '')
        .split(',')
        .map(normalizarSeccion)
        .filter(Boolean)
        .forEach(s => seccionesOcupadas.add(s));
    }
  });

  const secConflicto = seccionesArr.find(s => seccionesOcupadas.has(normalizarSeccion(s)));
  if (secConflicto) {
    return `La sección ${secConflicto} ya está asignada a otro Jefe de Sección y no se puede volver a asignar.`;
  }

  return null;
}

// ==========================================
// SINCRONIZACIÓN AUTOMÁTICA DE ESTRUCTURA -> SIMPATIZANTES
// ==========================================
async function sincronizarIntegranteEstructuraASimpatizantes(regEst) {
  if (!regEst || !regEst.id) return;

  const apellidos = normalizarTexto(regEst.apellidos) ||
    `${normalizarTexto(regEst.apellido_paterno)} ${normalizarTexto(regEst.apellido_materno)}`.trim();
  const nombres = normalizarTexto(regEst.nombres);
  const nombreCompleto = `${apellidos} ${nombres}`.trim();
  if (!nombreCompleto) return;

  const secIne = normalizarSeccion(regEst.seccion_ine);
  const primeraSecAsig = normalizarSeccion(String(regEst.seccion || '').split(',')[0]);
  const seccionVoto = secIne || primeraSecAsig;
  if (!seccionVoto) return;

  const curp = normalizarCodigoINE(regEst.curp);
  const claveElector = normalizarCodigoINE(regEst.clave_elector);
  const telefono = String(regEst.telefono || '').trim();
  const localidad = normalizarTexto(regEst.localidad);
  const rolTexto = normalizarTexto(regEst.rol || 'ESTRUCTURA');
  const referencia = `ESTRUCTURA · ${rolTexto}`;
  const lat = normalizarCoordenada(regEst.lat, -90, 90);
  const lng = normalizarCoordenada(regEst.lng, -180, 180);
  const geoPrecision = (lat !== null && lng !== null) ? normalizarGeoPrecision(regEst.geo_precision) : '';

  const porEstId = await pool.query(
    'SELECT id FROM simpatizantes WHERE estructura_id = $1 LIMIT 1',
    [regEst.id]
  );

  if (porEstId.rows.length > 0) {
    await pool.query(
      `UPDATE simpatizantes SET
        nombre = $1,
        curp = $2,
        clave_elector = $3,
        telefono = $4,
        seccion = $5,
        localidad = $6,
        referencia = $7,
        es_externo = FALSE,
        lat = COALESCE($8::double precision, lat),
        lng = COALESCE($9::double precision, lng),
        geo_precision = CASE WHEN $8::double precision IS NOT NULL THEN $10 ELSE geo_precision END
      WHERE id = $11`,
      [nombreCompleto, curp, claveElector, telefono, seccionVoto, localidad, referencia, lat, lng, geoPrecision, porEstId.rows[0].id]
    );
    return;
  }

  let existente = null;
  if (curp && curp.length >= 10) {
    const porCurp = await pool.query(
      'SELECT id FROM simpatizantes WHERE curp = $1 AND COALESCE(es_externo, FALSE) = FALSE LIMIT 1',
      [curp]
    );
    if (porCurp.rows.length > 0) existente = porCurp.rows[0];
  }

  if (!existente) {
    const porNombre = await pool.query(
      'SELECT id FROM simpatizantes WHERE nombre = $1 AND seccion = $2 AND COALESCE(es_externo, FALSE) = FALSE LIMIT 1',
      [nombreCompleto, seccionVoto]
    );
    if (porNombre.rows.length > 0) existente = porNombre.rows[0];
  }

  if (existente) {
    await pool.query(
      `UPDATE simpatizantes SET
        estructura_id = $1,
        curp = COALESCE(NULLIF($2, ''), curp),
        clave_elector = COALESCE(NULLIF($3, ''), clave_elector),
        telefono = COALESCE(NULLIF($4, ''), telefono),
        localidad = COALESCE(NULLIF($5, ''), localidad),
        referencia = CASE WHEN COALESCE(referencia, '') = '' THEN $6 ELSE referencia END,
        lat = COALESCE($7::double precision, lat),
        lng = COALESCE($8::double precision, lng),
        geo_precision = CASE WHEN $7::double precision IS NOT NULL THEN $9 ELSE geo_precision END,
        es_externo = FALSE
      WHERE id = $10`,
      [regEst.id, curp, claveElector, telefono, localidad, referencia, lat, lng, geoPrecision, existente.id]
    );
    return;
  }

  await pool.query(
    `INSERT INTO simpatizantes (
      nombre, curp, clave_elector, telefono, seccion, localidad, referencia, asistio, es_externo, estructura_id, lat, lng, geo_precision, token_auditoria
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, FALSE, $8, $9::double precision, $10::double precision, $11, $12)`,
    [nombreCompleto, curp, claveElector, telefono, seccionVoto, localidad, referencia, regEst.id, lat, lng, geoPrecision, generarTokenSeguro()]
  );
}

async function sincronizarTodaEstructuraASimpatizantes() {
  const res = await pool.query('SELECT * FROM estructura ORDER BY id ASC');
  for (const row of res.rows) {
    await sincronizarIntegranteEstructuraASimpatizantes(row);
  }
}

async function asegurarTokensAuditoria() {
  const promsSinToken = await pool.query(
    "SELECT id FROM promotores WHERE token_auditoria IS NULL OR token_auditoria = ''"
  );
  for (const row of promsSinToken.rows) {
    await pool.query(
      'UPDATE promotores SET token_auditoria = $1 WHERE id = $2',
      [generarTokenSeguro(), row.id]
    );
  }

  const simpsSinToken = await pool.query(
    "SELECT id FROM simpatizantes WHERE (token_auditoria IS NULL OR token_auditoria = '') AND COALESCE(es_externo, FALSE) = FALSE"
  );
  for (const row of simpsSinToken.rows) {
    await pool.query(
      'UPDATE simpatizantes SET token_auditoria = $1 WHERE id = $2',
      [generarTokenSeguro(), row.id]
    );
  }

  const estSinToken = await pool.query(
    "SELECT id FROM estructura WHERE token_ubicacion IS NULL OR token_ubicacion = ''"
  );
  for (const row of estSinToken.rows) {
    await pool.query(
      'UPDATE estructura SET token_ubicacion = $1 WHERE id = $2',
      [generarTokenSeguro(), row.id]
    );
  }
}

function limpiarDireccionINE(dir) {
  let texto = normalizarTexto(dir);

  texto = texto
    .replace(/\bC\.?\s*P\.?\s*\d{5}\b/g, ' ')
    .replace(/(?:^|[\s,])\d{5}(?=[\s,]|$)/g, ' ');

  texto = texto
    .replace(/(?:,\s*|\s+)(?:CUNDUACAN\s*,?\s*)?(?:TABASCO|TAB\.?)\s*$/g, '')
    .replace(/(?:,\s*|\s+)CUNDUACAN\s*$/g, '');

  return texto
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,.\s-]+|[,.\s-]+$/g, '')
    .trim();
}

function esperar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generarRapidoConReintentos(ai, solicitud, maxIntentos = 3) {
  let ultimoError;
  for (let intento = 1; intento <= maxIntentos; intento++) {
    try {
      return await ai.models.generateContent(solicitud);
    } catch (error) {
      ultimoError = error;
      const textoErr = String(error?.message || '');

      if (solicitud.config?.thinkingConfig && (error?.status === 400 || textoErr.includes('thinking'))) {
        const copiaConfig = { ...solicitud.config };
        delete copiaConfig.thinkingConfig;
        solicitud = { ...solicitud, config: copiaConfig };
        continue;
      }

      const esTemporal =
        error?.status === 503 ||
        error?.status === 429 ||
        textoErr.includes('503') ||
        textoErr.includes('429') ||
        textoErr.includes('UNAVAILABLE') ||
        textoErr.includes('high demand');

      if (!esTemporal || intento === maxIntentos) {
        throw error;
      }
      await esperar(700 * intento);
    }
  }
  throw ultimoError;
}

// ==========================================
// AUDITORÍA DE SIMPATIZANTES, LÍNEAS WHATSAPP Y UBICACIÓN DE ESTRUCTURA: TABLAS POSTGRESQL
// ==========================================
async function inicializarTablasAuditoria() {
  await pool.query(`
    ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS zonas_auditoria TEXT DEFAULT '';
    ALTER TABLE promotores ADD COLUMN IF NOT EXISTS token_auditoria VARCHAR(64);
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS token_ubicacion VARCHAR(64);
    ALTER TABLE simpatizantes ADD COLUMN IF NOT EXISTS token_auditoria VARCHAR(64);
    ALTER TABLE simpatizantes ADD COLUMN IF NOT EXISTS auditoria_estado VARCHAR(30) DEFAULT 'PENDIENTE';
    ALTER TABLE simpatizantes ADD COLUMN IF NOT EXISTS auditoria_folio VARCHAR(40) DEFAULT '';

    CREATE TABLE IF NOT EXISTS auditoria_config (
      id INTEGER PRIMARY KEY,
      wa_habilitado BOOLEAN NOT NULL DEFAULT FALSE,
      modo_reparto VARCHAR(20) NOT NULL DEFAULT 'ROTACION',
      actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    INSERT INTO auditoria_config (id, wa_habilitado, modo_reparto)
    VALUES (1, FALSE, 'ROTACION')
    ON CONFLICT (id) DO NOTHING;

    CREATE TABLE IF NOT EXISTS auditoria_lineas_wa (
      id SERIAL PRIMARY KEY,
      usuario_id INTEGER,
      nombre_operador VARCHAR(120) NOT NULL,
      telefono VARCHAR(20) NOT NULL,
      activa BOOLEAN NOT NULL DEFAULT TRUE,
      zona_inicio INTEGER NOT NULL DEFAULT 1,
      zona_fin INTEGER NOT NULL DEFAULT 20,
      zonas_asignadas TEXT DEFAULT '',
      total_asignados INTEGER NOT NULL DEFAULT 0,
      creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE auditoria_lineas_wa ADD COLUMN IF NOT EXISTS usuario_id INTEGER;
    ALTER TABLE auditoria_lineas_wa ADD COLUMN IF NOT EXISTS zonas_asignadas TEXT DEFAULT '';

    CREATE TABLE IF NOT EXISTS auditoria_respuestas (
      id SERIAL PRIMARY KEY,
      simpatizante_id INTEGER UNIQUE NOT NULL,
      promotor_nombre VARCHAR(200) DEFAULT '',
      seccion VARCHAR(10) NOT NULL,
      folio VARCHAR(40) UNIQUE NOT NULL,
      telefono_confirmado VARCHAR(20) UNIQUE NOT NULL,
      conoce_promotor VARCHAR(40) NOT NULL,
      apoya_proyecto VARCHAR(40) NOT NULL,
      necesidad_categoria VARCHAR(80) NOT NULL,
      necesidad_detalle TEXT DEFAULT '',
      lat DOUBLE PRECISION NOT NULL,
      lng DOUBLE PRECISION NOT NULL,
      accuracy_metros INTEGER DEFAULT 0,
      dentro_seccion BOOLEAN,
      seccion_detectada VARCHAR(10) DEFAULT '',
      device_hash VARCHAR(80) DEFAULT '',
      ip_origen VARCHAR(80) DEFAULT '',
      alertas TEXT DEFAULT '[]',
      linea_wa_id INTEGER,
      linea_wa_telefono VARCHAR(20) DEFAULT '',
      wa_confirmado BOOLEAN NOT NULL DEFAULT FALSE,
      wa_telefono_recibido VARCHAR(20) DEFAULT '',
      estado VARCHAR(30) NOT NULL DEFAULT 'WEB_RECIBIDA',
      creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_prom_token_aud ON promotores(token_auditoria) WHERE token_auditoria IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_simp_token_aud ON simpatizantes(token_auditoria) WHERE token_auditoria IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_est_token_ubic ON estructura(token_ubicacion) WHERE token_ubicacion IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_aud_resp_seccion ON auditoria_respuestas(seccion);
    CREATE INDEX IF NOT EXISTS idx_aud_resp_estado ON auditoria_respuestas(estado);
    CREATE INDEX IF NOT EXISTS idx_aud_lineas_usuario ON auditoria_lineas_wa(usuario_id);
  `);

  await asegurarTokensAuditoria();
}

// ==========================================
// JORNADA ELECTORAL: TABLAS POSTGRESQL
// ==========================================
async function inicializarTablasJornada() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS jornada_casillas (
      id SERIAL PRIMARY KEY,
      seccion VARCHAR(10) NOT NULL,
      tipo VARCHAR(10) NOT NULL DEFAULT 'B1',
      ubicacion TEXT DEFAULT '',
      lista_nominal INTEGER DEFAULT 0,
      folio_boletas_apertura VARCHAR(160) DEFAULT '',
      actas_entregadas INTEGER DEFAULT 0,
      folio_sobrantes_inicio VARCHAR(60) DEFAULT '',
      folio_sobrantes_fin VARCHAR(60) DEFAULT '',
      boletas_sobrantes_cierre INTEGER DEFAULT 0,
      checklist_cierre TEXT DEFAULT '{}',
      rc_nombre VARCHAR(160) DEFAULT '',
      rg_nombre VARCHAR(160) DEFAULT '',
      estado VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE',
      hora_instalacion VARCHAR(20) DEFAULT '',
      hora_cierre VARCHAR(20) DEFAULT '',
      observaciones TEXT DEFAULT '',
      evidencia_foto TEXT DEFAULT '',
      evidencia_nombre VARCHAR(160) DEFAULT '',
      evidencia_cancelacion_foto TEXT DEFAULT '',
      evidencia_cancelacion_nombre VARCHAR(160) DEFAULT '',
      actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(seccion, tipo)
    );

    ALTER TABLE jornada_casillas ADD COLUMN IF NOT EXISTS folio_boletas_apertura VARCHAR(160) DEFAULT '';
    ALTER TABLE jornada_casillas ADD COLUMN IF NOT EXISTS actas_entregadas INTEGER DEFAULT 0;
    ALTER TABLE jornada_casillas ADD COLUMN IF NOT EXISTS folio_sobrantes_inicio VARCHAR(60) DEFAULT '';
    ALTER TABLE jornada_casillas ADD COLUMN IF NOT EXISTS folio_sobrantes_fin VARCHAR(60) DEFAULT '';
    ALTER TABLE jornada_casillas ADD COLUMN IF NOT EXISTS boletas_sobrantes_cierre INTEGER DEFAULT 0;
    ALTER TABLE jornada_casillas ADD COLUMN IF NOT EXISTS checklist_cierre TEXT DEFAULT '{}';
    ALTER TABLE jornada_casillas ADD COLUMN IF NOT EXISTS evidencia_foto TEXT DEFAULT '';
    ALTER TABLE jornada_casillas ADD COLUMN IF NOT EXISTS evidencia_nombre VARCHAR(160) DEFAULT '';
    ALTER TABLE jornada_casillas ADD COLUMN IF NOT EXISTS evidencia_cancelacion_foto TEXT DEFAULT '';
    ALTER TABLE jornada_casillas ADD COLUMN IF NOT EXISTS evidencia_cancelacion_nombre VARCHAR(160) DEFAULT '';

    CREATE TABLE IF NOT EXISTS jornada_incidencias (
      id SERIAL PRIMARY KEY,
      seccion VARCHAR(10) NOT NULL,
      casilla_tipo VARCHAR(10) DEFAULT 'B1',
      tipo VARCHAR(80) NOT NULL,
      gravedad VARCHAR(20) NOT NULL DEFAULT 'MEDIA',
      descripcion TEXT NOT NULL,
      escrito_protesta BOOLEAN DEFAULT FALSE,
      estado VARCHAR(20) NOT NULL DEFAULT 'ABIERTA',
      reportado_por VARCHAR(120) DEFAULT '',
      evidencia_foto TEXT DEFAULT '',
      evidencia_nombre VARCHAR(160) DEFAULT '',
      creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE jornada_incidencias ADD COLUMN IF NOT EXISTS casilla_tipo VARCHAR(10) DEFAULT 'B1';
    ALTER TABLE jornada_incidencias ADD COLUMN IF NOT EXISTS evidencia_foto TEXT DEFAULT '';
    ALTER TABLE jornada_incidencias ADD COLUMN IF NOT EXISTS evidencia_nombre VARCHAR(160) DEFAULT '';

    CREATE TABLE IF NOT EXISTS jornada_actas (
      id SERIAL PRIMARY KEY,
      seccion VARCHAR(10) NOT NULL,
      casilla_tipo VARCHAR(10) NOT NULL DEFAULT 'B1',
      eleccion VARCHAR(80) NOT NULL DEFAULT 'MUNICIPAL',
      votos_propios INTEGER NOT NULL DEFAULT 0,
      votos_oponentes INTEGER NOT NULL DEFAULT 0,
      votos_nulos INTEGER NOT NULL DEFAULT 0,
      boletas_sobrantes INTEGER NOT NULL DEFAULT 0,
      folio_acta VARCHAR(60) DEFAULT '',
      validada BOOLEAN DEFAULT FALSE,
      capturado_por VARCHAR(120) DEFAULT '',
      evidencia_foto TEXT DEFAULT '',
      evidencia_nombre VARCHAR(160) DEFAULT '',
      capturado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(seccion, casilla_tipo, eleccion)
    );

    ALTER TABLE jornada_actas ADD COLUMN IF NOT EXISTS evidencia_foto TEXT DEFAULT '';
    ALTER TABLE jornada_actas ADD COLUMN IF NOT EXISTS evidencia_nombre VARCHAR(160) DEFAULT '';

    CREATE INDEX IF NOT EXISTS idx_je_casillas_sec ON jornada_casillas(seccion);
    CREATE INDEX IF NOT EXISTS idx_je_incidencias_sec ON jornada_incidencias(seccion);
    CREATE INDEX IF NOT EXISTS idx_je_actas_sec ON jornada_actas(seccion);
  `);
}

// ==========================================
// INICIALIZACIÓN Y MIGRACIÓN SEGURA DE TABLAS
// ==========================================
async function inicializarBD() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id SERIAL PRIMARY KEY,
      nombre VARCHAR(160),
      telefono VARCHAR(30),
      correo VARCHAR(160),
      usuario VARCHAR(100) UNIQUE NOT NULL,
      password VARCHAR(100) NOT NULL,
      rol VARCHAR(50) NOT NULL DEFAULT 'capturista',
      seccion_asignada VARCHAR(10),
      zona_asignada INTEGER,
      zonas_auditoria TEXT DEFAULT '',
      tipo_representacion VARCHAR(20),
      requiere_cambio BOOLEAN DEFAULT FALSE
    );

    ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS nombre VARCHAR(160);
    ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS telefono VARCHAR(30);
    ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS correo VARCHAR(160);
    ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS zona_asignada INTEGER;
    ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS zonas_auditoria TEXT DEFAULT '';
    ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS tipo_representacion VARCHAR(20);

    CREATE TABLE IF NOT EXISTS simpatizantes (
      id SERIAL PRIMARY KEY,
      nombre VARCHAR(200) NOT NULL,
      curp VARCHAR(30),
      clave_elector VARCHAR(30),
      telefono VARCHAR(30),
      seccion VARCHAR(10) NOT NULL,
      localidad VARCHAR(200),
      referencia VARCHAR(200),
      asistio BOOLEAN DEFAULT FALSE,
      es_externo BOOLEAN DEFAULT FALSE,
      casilla_tipo VARCHAR(10),
      estructura_id INTEGER,
      lat DOUBLE PRECISION,
      lng DOUBLE PRECISION,
      geo_precision VARCHAR(20) DEFAULT '',
      token_auditoria VARCHAR(64),
      auditoria_estado VARCHAR(30) DEFAULT 'PENDIENTE',
      auditoria_folio VARCHAR(40) DEFAULT '',
      creado_en TIMESTAMP DEFAULT NOW()
    );

    ALTER TABLE simpatizantes ADD COLUMN IF NOT EXISTS curp VARCHAR(30);
    ALTER TABLE simpatizantes ADD COLUMN IF NOT EXISTS clave_elector VARCHAR(30);
    ALTER TABLE simpatizantes ADD COLUMN IF NOT EXISTS es_externo BOOLEAN DEFAULT FALSE;
    ALTER TABLE simpatizantes ADD COLUMN IF NOT EXISTS casilla_tipo VARCHAR(10);
    ALTER TABLE simpatizantes ADD COLUMN IF NOT EXISTS estructura_id INTEGER;
    ALTER TABLE simpatizantes ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
    ALTER TABLE simpatizantes ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;
    ALTER TABLE simpatizantes ADD COLUMN IF NOT EXISTS geo_precision VARCHAR(20) DEFAULT '';

    CREATE TABLE IF NOT EXISTS promotores (
      id SERIAL PRIMARY KEY,
      nombre VARCHAR(200) NOT NULL,
      telefono VARCHAR(30),
      seccion VARCHAR(10) NOT NULL,
      localidad VARCHAR(200),
      lat DOUBLE PRECISION,
      lng DOUBLE PRECISION,
      geo_precision VARCHAR(20) DEFAULT '',
      token_auditoria VARCHAR(64),
      creado_en TIMESTAMP DEFAULT NOW()
    );

    ALTER TABLE promotores ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
    ALTER TABLE promotores ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;
    ALTER TABLE promotores ADD COLUMN IF NOT EXISTS geo_precision VARCHAR(20) DEFAULT '';

    CREATE TABLE IF NOT EXISTS estructura (
      id SERIAL PRIMARY KEY,
      folio VARCHAR(40),
      rol VARCHAR(100) NOT NULL,
      zona INTEGER NOT NULL,
      zonas TEXT,
      ruta INTEGER,
      seccion TEXT NOT NULL,
      seccion_ine VARCHAR(10),
      curp VARCHAR(30),
      clave_elector VARCHAR(30),
      apellido_paterno VARCHAR(120),
      apellido_materno VARCHAR(120),
      nombres VARCHAR(150) NOT NULL,
      apellidos VARCHAR(150) NOT NULL,
      fecha_nacimiento VARCHAR(20),
      telefono VARCHAR(30),
      correo VARCHAR(150),
      localidad VARCHAR(250),
      municipio VARCHAR(120) DEFAULT 'CUNDUACAN',
      codigo_postal VARCHAR(10),
      lat DOUBLE PRECISION,
      lng DOUBLE PRECISION,
      geo_precision VARCHAR(20) DEFAULT '',
      token_ubicacion VARCHAR(64),
      creado_en TIMESTAMP DEFAULT NOW()
    );

    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS folio VARCHAR(40);
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS zonas TEXT;
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS seccion_ine VARCHAR(10);
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS curp VARCHAR(30);
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS clave_elector VARCHAR(30);
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS apellido_paterno VARCHAR(120);
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS apellido_materno VARCHAR(120);
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS fecha_nacimiento VARCHAR(20);
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS correo VARCHAR(150);
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS municipio VARCHAR(120) DEFAULT 'CUNDUACAN';
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS codigo_postal VARCHAR(10);
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS geo_precision VARCHAR(20) DEFAULT '';
    ALTER TABLE estructura ADD COLUMN IF NOT EXISTS token_ubicacion VARCHAR(64);

    CREATE TABLE IF NOT EXISTS configuracion_zonas (
      zona INTEGER PRIMARY KEY,
      rutas TEXT NOT NULL DEFAULT '',
      secciones TEXT NOT NULL DEFAULT '',
      detalle_rutas TEXT NOT NULL DEFAULT '[]',
      actualizado_en TIMESTAMP DEFAULT NOW()
    );

    ALTER TABLE configuracion_zonas ADD COLUMN IF NOT EXISTS detalle_rutas TEXT NOT NULL DEFAULT '[]';

    CREATE TABLE IF NOT EXISTS mapa_cartografia (
      id INTEGER PRIMARY KEY,
      geojson TEXT NOT NULL,
      total_secciones INTEGER DEFAULT 0,
      actualizado_en TIMESTAMP DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_simp_seccion ON simpatizantes(seccion);
    CREATE INDEX IF NOT EXISTS idx_simp_estructura_id ON simpatizantes(estructura_id);
    CREATE INDEX IF NOT EXISTS idx_prom_seccion ON promotores(seccion);
    CREATE INDEX IF NOT EXISTS idx_est_zona ON estructura(zona);
  `);

  await pool.query(`
    INSERT INTO usuarios (usuario, password, rol, requiere_cambio)
    VALUES ('admin', 'admin123', 'admin', FALSE)
    ON CONFLICT (usuario) DO NOTHING;
  `);

  await inicializarTablasJornada();
  await inicializarTablasAuditoria();
  await sincronizarTodaEstructuraASimpatizantes();
}

// ==========================================
// ENLACE PÚBLICO (SIN LOGIN): UBICACIÓN DE INTEGRANTES DE ESTRUCTURA PRINCIPAL
// ==========================================
app.get('/api/publico/estructura-ubicacion/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 8) {
      return res.status(404).json({ error: 'Enlace de ubicación no válido.' });
    }

    const estRes = await pool.query(
      `SELECT id, folio, rol, zona, zonas, ruta, seccion, seccion_ine, nombres, apellidos, localidad, lat, lng, geo_precision
       FROM estructura
       WHERE token_ubicacion = $1
       LIMIT 1`,
      [token]
    );
    if (estRes.rows.length === 0) {
      return res.status(404).json({ error: 'Este enlace no existe o ya no está disponible.' });
    }

    const e = estRes.rows[0];
    const yaUbicado = e.lat !== null && e.lng !== null && e.lat !== undefined && e.lng !== undefined;

    res.json({
      ok: true,
      ya_ubicado: yaUbicado,
      integrante: {
        folio: e.folio || construirFolioEstructura(e.rol, e.id),
        rol: e.rol === 'Coordinador de Sección' ? 'Jefe de Sección' : e.rol,
        zona: e.zona,
        zonas: e.zonas || String(e.zona || ''),
        ruta: e.ruta || null,
        seccion: e.seccion || '',
        seccion_ine: e.seccion_ine || '',
        nombre_completo: `${e.nombres || ''} ${e.apellidos || ''}`.trim(),
        localidad: e.localidad || '',
        lat: e.lat ?? null,
        lng: e.lng ?? null,
        geo_precision: e.geo_precision || ''
      }
    });
  } catch (err) {
    console.error('Error GET /api/publico/estructura-ubicacion/:token:', err);
    res.status(500).json({ error: 'Error al consultar el enlace de ubicación.' });
  }
});

app.post('/api/publico/estructura-ubicacion/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 8) {
      return res.status(404).json({ error: 'Enlace de ubicación no válido.' });
    }

    const estRes = await pool.query(
      'SELECT * FROM estructura WHERE token_ubicacion = $1 LIMIT 1',
      [token]
    );
    if (estRes.rows.length === 0) {
      return res.status(404).json({ error: 'Este enlace no existe o ya no está disponible.' });
    }

    const lat = normalizarCoordenada(req.body.lat, -90, 90);
    const lng = normalizarCoordenada(req.body.lng, -180, 180);
    if (lat === null || lng === null) {
      return res.status(400).json({
        codigo: 'PERMISO_REQUERIDO',
        error: 'Tu ubicación no se registra si no aceptas el permiso solicitado por el navegador.'
      });
    }

    const accuracyMetros = Math.max(0, Math.min(99999, Math.round(Number(req.body.accuracy) || 0)));
    const e = estRes.rows[0];

    const updated = await pool.query(
      `UPDATE estructura
       SET lat = $1::double precision, lng = $2::double precision, geo_precision = 'GPS'
       WHERE id = $3
       RETURNING *`,
      [lat, lng, e.id]
    );

    await pool.query(
      `UPDATE simpatizantes
       SET lat = $1::double precision, lng = $2::double precision, geo_precision = 'GPS'
       WHERE estructura_id = $3`,
      [lat, lng, e.id]
    );

    const regFinal = updated.rows[0] || e;
    const geoCheck = await detectarSeccionPorCoordenadas(lat, lng);

    res.json({
      ok: true,
      nombre_completo: `${regFinal.nombres || ''} ${regFinal.apellidos || ''}`.trim(),
      rol: regFinal.rol,
      folio: regFinal.folio || construirFolioEstructura(regFinal.rol, regFinal.id),
      lat,
      lng,
      accuracy: accuracyMetros,
      seccion_detectada: geoCheck.seccionDetectada || ''
    });
  } catch (err) {
    console.error('Error POST /api/publico/estructura-ubicacion/:token:', err);
    res.status(500).json({ error: 'No se pudo guardar la ubicación. Intenta de nuevo.' });
  }
});

// ==========================================
// AUDITORÍA PÚBLICA (SIN LOGIN): ENLACE DE PROMOTOR Y ENCUESTA DE SIMPATIZANTE
// ==========================================
app.get('/api/publico/promotor/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 8) {
      return res.status(404).json({ error: 'Enlace de promotor no válido.' });
    }

    const promRes = await pool.query(
      'SELECT id, nombre, seccion, telefono, localidad FROM promotores WHERE token_auditoria = $1 LIMIT 1',
      [token]
    );
    if (promRes.rows.length === 0) {
      return res.status(404).json({ error: 'Enlace de promotor no encontrado o expirado.' });
    }

    const promotor = promRes.rows[0];
    const nombrePromNorm = normalizarTexto(promotor.nombre);

    const simpsRes = await pool.query(
      `SELECT id, nombre, seccion, telefono, token_auditoria, auditoria_estado, auditoria_folio
       FROM simpatizantes
       WHERE COALESCE(es_externo, FALSE) = FALSE
         AND UPPER(TRIM(COALESCE(referencia, ''))) = $1
       ORDER BY nombre ASC`,
      [nombrePromNorm]
    );

    const urlBase = obtenerUrlSistema(req);
    const promovidos = [];
    for (const s of simpsRes.rows) {
      let tok = s.token_auditoria;
      if (!tok) {
        tok = generarTokenSeguro();
        await pool.query('UPDATE simpatizantes SET token_auditoria = $1 WHERE id = $2', [tok, s.id]);
      }
      const estadoPublico = s.auditoria_estado && s.auditoria_estado !== 'PENDIENTE'
        ? 'CONTESTADA'
        : 'PENDIENTE';
      promovidos.push({
        id: s.id,
        nombre: s.nombre,
        seccion: s.seccion,
        telefono_10: normalizarTelefono10(s.telefono),
        estado: estadoPublico,
        enlace_encuesta: urlBase ? `${urlBase}/?encuesta=${tok}` : `/?encuesta=${tok}`
      });
    }

    res.json({
      ok: true,
      promotor: {
        nombre: promotor.nombre,
        seccion: promotor.seccion,
        localidad: promotor.localidad || ''
      },
      promovidos
    });
  } catch (err) {
    console.error('Error GET /api/publico/promotor/:token:', err);
    res.status(500).json({ error: 'Error al cargar la lista del promotor.' });
  }
});

app.get('/api/publico/encuesta/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 8) {
      return res.status(404).json({ error: 'Enlace de encuesta no válido.' });
    }

    const simpRes = await pool.query(
      `SELECT id, nombre, seccion, telefono, referencia, auditoria_estado, auditoria_folio
       FROM simpatizantes
       WHERE token_auditoria = $1 AND COALESCE(es_externo, FALSE) = FALSE
       LIMIT 1`,
      [token]
    );
    if (simpRes.rows.length === 0) {
      return res.status(404).json({ error: 'Este enlace no existe o ya no está disponible.' });
    }

    const s = simpRes.rows[0];
    const respRes = await pool.query(
      'SELECT folio, linea_wa_telefono FROM auditoria_respuestas WHERE simpatizante_id = $1 LIMIT 1',
      [s.id]
    );
    const yaContestada = respRes.rows.length > 0;
    const cfgRes = await pool.query('SELECT wa_habilitado FROM auditoria_config WHERE id = 1');
    const waHabilitado = Boolean(cfgRes.rows[0]?.wa_habilitado);

    let waUrl = '';
    if (yaContestada && waHabilitado && respRes.rows[0].linea_wa_telefono) {
      const msg = `Hola, ya confirmé mi participación en Cunduacán 2027. Folio: ${respRes.rows[0].folio}`;
      waUrl = `https://wa.me/52${respRes.rows[0].linea_wa_telefono}?text=${encodeURIComponent(msg)}`;
    }

    res.json({
      ok: true,
      ya_contestada: yaContestada,
      folio: yaContestada ? respRes.rows[0].folio : '',
      wa_habilitado: waHabilitado && Boolean(waUrl),
      wa_url: waUrl,
      simpatizante: {
        nombre: s.nombre,
        seccion: s.seccion,
        promotor: s.referencia || 'TU PROMOTOR',
        telefono_sugerido: normalizarTelefono10(s.telefono)
      }
    });
  } catch (err) {
    console.error('Error GET /api/publico/encuesta/:token:', err);
    res.status(500).json({ error: 'Error al consultar la encuesta.' });
  }
});

app.post('/api/publico/encuesta/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 8) {
      return res.status(404).json({ error: 'Enlace de encuesta no válido.' });
    }

    const simpRes = await pool.query(
      `SELECT id, nombre, seccion, telefono, referencia, estructura_id
       FROM simpatizantes
       WHERE token_auditoria = $1 AND COALESCE(es_externo, FALSE) = FALSE
       LIMIT 1`,
      [token]
    );
    if (simpRes.rows.length === 0) {
      return res.status(404).json({ error: 'Este enlace no existe o ya no está disponible.' });
    }

    const s = simpRes.rows[0];

    const yaExisteSimp = await pool.query(
      'SELECT folio FROM auditoria_respuestas WHERE simpatizante_id = $1 LIMIT 1',
      [s.id]
    );
    if (yaExisteSimp.rows.length > 0) {
      return res.status(409).json({
        error: `Esta encuesta ya fue enviada anteriormente (Folio ${yaExisteSimp.rows[0].folio}).`
      });
    }

    const tel10 = normalizarTelefono10(req.body.telefono);
    if (esTelefonoInvalidoOFalso(tel10)) {
      return res.status(400).json({
        error: 'Ingresa un número de teléfono celular válido de 10 dígitos.'
      });
    }

    const yaExisteTel = await pool.query(
      'SELECT id, folio FROM auditoria_respuestas WHERE telefono_confirmado = $1 LIMIT 1',
      [tel10]
    );
    if (yaExisteTel.rows.length > 0) {
      return res.status(409).json({
        codigo: 'TELEFONO_DUPLICADO',
        error: 'Este número telefónico ya registró una encuesta. Solo se permite una participación por número.'
      });
    }

    const lat = normalizarCoordenada(req.body.lat, -90, 90);
    const lng = normalizarCoordenada(req.body.lng, -180, 180);
    if (lat === null || lng === null) {
      return res.status(400).json({
        codigo: 'PERMISO_REQUERIDO',
        error: 'Tu encuesta no se envía si no aceptas el permiso solicitado por el navegador.'
      });
    }

    const conoceValidos = new Set(['SI_INVITO', 'CONOZCO_NO_REGISTRO', 'NO_CONOZCO']);
    const apoyaValidos = new Set(['SI_APOYO', 'VALORANDO', 'NO_INTERESA']);

    const conocePromotor = conoceValidos.has(String(req.body.conoce_promotor || '').toUpperCase())
      ? String(req.body.conoce_promotor).toUpperCase()
      : '';
    const apoyaProyecto = apoyaValidos.has(String(req.body.apoya_proyecto || '').toUpperCase())
      ? String(req.body.apoya_proyecto).toUpperCase()
      : '';
    const necesidadCategoria = normalizarTexto(req.body.necesidad_categoria || '').slice(0, 80);
    const necesidadDetalle = String(req.body.necesidad_detalle || '').trim().slice(0, 300);

    if (!conocePromotor || !apoyaProyecto || !necesidadCategoria) {
      return res.status(400).json({
        error: 'Responde las 3 preguntas antes de enviar tu encuesta.'
      });
    }

    const accuracyMetros = Math.max(0, Math.min(99999, Math.round(Number(req.body.accuracy) || 0)));
    const deviceHash = String(req.body.device_hash || '').trim().slice(0, 80);
    const ipOrigen = obtenerIPCliente(req);

    // Validaciones silenciosas anti-fraude (no bloquean el envío, dejan evidencia en Auditoría)
    const alertas = [];
    const telPadron = normalizarTelefono10(s.telefono);
    if (telPadron && telPadron.length === 10 && telPadron !== tel10) {
      alertas.push('TELEFONO_DISTINTO_AL_PADRON');
    }

    // Alerta roja silenciosa: detectar si el teléfono pertenece a cualquier promotor
    const promsTelRes = await pool.query(
      "SELECT id, nombre, telefono FROM promotores WHERE COALESCE(TRIM(telefono), '') <> ''"
    );
    const esTelDePromotor = promsTelRes.rows.some(p => normalizarTelefono10(p.telefono) === tel10);
    if (esTelDePromotor) {
      alertas.push('TELEFONO_DE_PROMOTOR');
    }

    if (accuracyMetros > 150) {
      alertas.push('BAJA_PRECISION_GPS');
    }

    if (deviceHash) {
      const mismoEquipo = await pool.query(
        'SELECT COUNT(*)::int AS total FROM auditoria_respuestas WHERE device_hash = $1',
        [deviceHash]
      );
      if ((mismoEquipo.rows[0]?.total || 0) >= 1) {
        alertas.push('MISMO_DISPOSITIVO');
      }
    }

    const geoCheck = await detectarSeccionPorCoordenadas(lat, lng);
    let dentroSeccion = null;
    let seccionDetectada = '';
    if (geoCheck.disponible) {
      seccionDetectada = geoCheck.seccionDetectada || '';
      dentroSeccion = Boolean(seccionDetectada && seccionDetectada === normalizarSeccion(s.seccion));
      if (!dentroSeccion) {
        alertas.push(seccionDetectada ? `FUERA_DE_SECCION_EN_${seccionDetectada}` : 'FUERA_DE_CUNDUACAN');
      }
    }

    if (conocePromotor === 'NO_CONOZCO') alertas.push('NO_CONOCE_PROMOTOR');
    if (apoyaProyecto === 'NO_INTERESA') alertas.push('NO_APOYA_PROYECTO');

    const folio = generarFolioAuditoria(s.seccion);
    const lineaWA = await seleccionarLineaWhatsAppParaAuditoria(s.seccion);
    const estadoInicial = alertas.length > 0 ? 'CON_ALERTA' : 'WEB_RECIBIDA';

    await pool.query(
      `INSERT INTO auditoria_respuestas (
        simpatizante_id, promotor_nombre, seccion, folio, telefono_confirmado,
        conoce_promotor, apoya_proyecto, necesidad_categoria, necesidad_detalle,
        lat, lng, accuracy_metros, dentro_seccion, seccion_detectada,
        device_hash, ip_origen, alertas, linea_wa_id, linea_wa_telefono, estado
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10::double precision, $11::double precision, $12, $13, $14,
        $15, $16, $17, $18, $19, $20
      )`,
      [
        s.id,
        normalizarTexto(s.referencia || ''),
        normalizarSeccion(s.seccion),
        folio,
        tel10,
        conocePromotor,
        apoyaProyecto,
        necesidadCategoria,
        necesidadDetalle,
        lat,
        lng,
        accuracyMetros,
        dentroSeccion,
        seccionDetectada,
        deviceHash,
        ipOrigen,
        JSON.stringify(alertas),
        lineaWA ? lineaWA.id : null,
        lineaWA ? lineaWA.telefono : '',
        estadoInicial
      ]
    );

    // Protección del mapa: solo pintar el pin en simpatizantes si NO hay alertas anti-fraude o de GPS.
    // Si tiene alertas, se guarda en auditoria_respuestas y solo pasa al mapa cuando alguien presiona "Aprobar".
    if (alertas.length === 0) {
      await pool.query(
        `UPDATE simpatizantes SET
          lat = $1::double precision,
          lng = $2::double precision,
          geo_precision = 'GPS',
          telefono = CASE WHEN COALESCE(TRIM(telefono), '') = '' THEN $3 ELSE telefono END,
          auditoria_estado = $4,
          auditoria_folio = $5
         WHERE id = $6`,
        [lat, lng, tel10, estadoInicial, folio, s.id]
      );

      if (s.estructura_id) {
        await pool.query(
          `UPDATE estructura SET
            lat = COALESCE(lat, $1::double precision),
            lng = COALESCE(lng, $2::double precision),
            geo_precision = CASE WHEN lat IS NULL THEN 'GPS' ELSE geo_precision END
           WHERE id = $3`,
          [lat, lng, s.estructura_id]
        );
      }
    } else {
      await pool.query(
        `UPDATE simpatizantes SET
          telefono = CASE WHEN COALESCE(TRIM(telefono), '') = '' THEN $1 ELSE telefono END,
          auditoria_estado = $2,
          auditoria_folio = $3
         WHERE id = $4`,
        [tel10, estadoInicial, folio, s.id]
      );
    }

    let waUrl = '';
    const mensajeWA = `Hola, ya confirmé mi participación en Cunduacán 2027. Folio: ${folio}`;
    if (lineaWA && lineaWA.telefono) {
      waUrl = `https://wa.me/52${lineaWA.telefono}?text=${encodeURIComponent(mensajeWA)}`;
    }

    res.status(201).json({
      ok: true,
      folio,
      wa_habilitado: Boolean(waUrl),
      wa_url: waUrl,
      mensaje_wa: mensajeWA
    });
  } catch (err) {
    if (err && err.code === '23505') {
      return res.status(409).json({
        codigo: 'TELEFONO_DUPLICADO',
        error: 'Este número telefónico ya registró una encuesta. Solo se permite una participación por número.'
      });
    }
    console.error('Error POST /api/publico/encuesta/:token:', err);
    res.status(500).json({ error: 'No se pudo guardar tu encuesta. Intenta de nuevo.' });
  }
});

// ==========================================
// AUDITORÍA (ADMIN Y CAPTURISTA CON ZONAS ASIGNADAS): CONFIG, LÍNEAS WA, ENLACES + 15 PROMOVIDOS Y TABLERO
// ==========================================
app.get('/api/auditoria/config', async (req, res) => {
  try {
    const ctx = await obtenerContextoAuditoriaUsuario(req);
    if (!ctx.permitido) {
      return res.status(403).json({ error: 'No tienes permiso para acceder al módulo de auditoría.' });
    }

    const cfgRes = await pool.query('SELECT wa_habilitado, modo_reparto, actualizado_en FROM auditoria_config WHERE id = 1');

    let lineasRes;
    if (ctx.esAdmin) {
      lineasRes = await pool.query(`
        SELECT l.*, u.usuario AS owner_usuario, u.nombre AS owner_nombre, u.zonas_auditoria AS owner_zonas_auditoria
        FROM auditoria_lineas_wa l
        LEFT JOIN usuarios u ON u.id = l.usuario_id
        ORDER BY l.id ASC
      `);
    } else {
      lineasRes = await pool.query(`
        SELECT l.*, u.usuario AS owner_usuario, u.nombre AS owner_nombre, u.zonas_auditoria AS owner_zonas_auditoria
        FROM auditoria_lineas_wa l
        LEFT JOIN usuarios u ON u.id = l.usuario_id
        WHERE l.usuario_id = $1
        ORDER BY l.id ASC
      `, [ctx.usuario.id]);
    }

    res.json({
      config: cfgRes.rows[0] || { wa_habilitado: false, modo_reparto: 'ROTACION' },
      lineas: lineasRes.rows,
      contexto: {
        es_admin: ctx.esAdmin,
        es_capturista: ctx.esCapturista,
        zonas_asignadas: ctx.zonasAsignadas,
        total_secciones_asignadas: ctx.seccionesPermitidas ? ctx.seccionesPermitidas.size : 60
      }
    });
  } catch (err) {
    console.error('Error GET /api/auditoria/config:', err);
    res.status(500).json({ error: 'Error al consultar la configuración de auditoría.' });
  }
});

app.patch('/api/auditoria/config', async (req, res) => {
  try {
    const ctx = await obtenerContextoAuditoriaUsuario(req);
    if (!ctx.esAdmin) {
      return res.status(403).json({ error: 'Solo el administrador puede cambiar la configuración general de WhatsApp.' });
    }

    const waHabilitado = Boolean(req.body.wa_habilitado);
    const modoReparto = req.body.modo_reparto === 'ZONAS' ? 'ZONAS' : 'ROTACION';

    const result = await pool.query(
      `UPDATE auditoria_config
       SET wa_habilitado = $1, modo_reparto = $2, actualizado_en = CURRENT_TIMESTAMP
       WHERE id = 1
       RETURNING *`,
      [waHabilitado, modoReparto]
    );
    res.json({ ok: true, config: result.rows[0] });
  } catch (err) {
    console.error('Error PATCH /api/auditoria/config:', err);
    res.status(500).json({ error: 'Error al actualizar configuración de WhatsApp.' });
  }
});

app.post('/api/auditoria/lineas', async (req, res) => {
  try {
    const ctx = await obtenerContextoAuditoriaUsuario(req);
    if (!ctx.permitido) {
      return res.status(403).json({ error: 'No tienes permiso para agregar líneas de WhatsApp.' });
    }

    const telefono = normalizarTelefono10(req.body.telefono || '');
    if (esTelefonoInvalidoOFalso(telefono)) {
      return res.status(400).json({ error: 'Ingresa un número de WhatsApp Business válido a 10 dígitos.' });
    }

    let nombreOperador = normalizarTexto(req.body.nombre_operador || '');
    let usuarioId = null;
    let zonaInicio = Math.max(1, Math.min(20, Number(req.body.zona_inicio) || 1));
    let zonaFin = Math.max(zonaInicio, Math.min(20, Number(req.body.zona_fin) || 20));
    let zonasAsignadasTxt = '';

    if (ctx.esCapturista) {
      if (ctx.zonasAsignadas.length === 0) {
        return res.status(400).json({
          error: 'El administrador aún no te ha asignado zonas para auditar.'
        });
      }
      usuarioId = ctx.usuario.id;
      if (!nombreOperador) {
        nombreOperador = normalizarTexto(ctx.usuario.nombre || ctx.usuario.usuario || 'CAPTURISTA');
      }
      zonaInicio = ctx.zonasAsignadas[0];
      zonaFin = ctx.zonasAsignadas[ctx.zonasAsignadas.length - 1];
      zonasAsignadasTxt = ctx.zonasAsignadas.join(', ');
    } else {
      if (!nombreOperador) {
        return res.status(400).json({ error: 'Escribe el nombre del operador o etiqueta de la línea.' });
      }
    }

    const activa = req.body.activa !== false;

    const inserted = await pool.query(
      `INSERT INTO auditoria_lineas_wa (usuario_id, nombre_operador, telefono, activa, zona_inicio, zona_fin, zonas_asignadas)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [usuarioId, nombreOperador, telefono, activa, zonaInicio, zonaFin, zonasAsignadasTxt]
    );
    res.status(201).json({ ok: true, linea: inserted.rows[0] });
  } catch (err) {
    console.error('Error POST /api/auditoria/lineas:', err);
    res.status(500).json({ error: 'Error al agregar línea de WhatsApp.' });
  }
});

app.patch('/api/auditoria/lineas/:id', async (req, res) => {
  try {
    const ctx = await obtenerContextoAuditoriaUsuario(req);
    if (!ctx.permitido) {
      return res.status(403).json({ error: 'No tienes permiso para modificar líneas de WhatsApp.' });
    }

    const id = Number(req.params.id);
    const existenteRes = await pool.query('SELECT * FROM auditoria_lineas_wa WHERE id = $1', [id]);
    if (existenteRes.rows.length === 0) {
      return res.status(404).json({ error: 'Línea no encontrada.' });
    }
    const linea = existenteRes.rows[0];
    if (!ctx.esAdmin && Number(linea.usuario_id) !== Number(ctx.usuario.id)) {
      return res.status(403).json({ error: 'Solo puedes modificar tu propia línea de WhatsApp.' });
    }

    const activa = req.body.activa !== undefined ? Boolean(req.body.activa) : Boolean(linea.activa);
    const telNuevo = req.body.telefono ? normalizarTelefono10(req.body.telefono) : linea.telefono;
    if (req.body.telefono && esTelefonoInvalidoOFalso(telNuevo)) {
      return res.status(400).json({ error: 'Ingresa un número válido a 10 dígitos.' });
    }

    const result = await pool.query(
      'UPDATE auditoria_lineas_wa SET activa = $1, telefono = $2 WHERE id = $3 RETURNING *',
      [activa, telNuevo, id]
    );
    res.json({ ok: true, linea: result.rows[0] });
  } catch (err) {
    console.error('Error PATCH /api/auditoria/lineas/:id:', err);
    res.status(500).json({ error: 'Error al actualizar estado de la línea.' });
  }
});

app.delete('/api/auditoria/lineas/:id', async (req, res) => {
  try {
    const ctx = await obtenerContextoAuditoriaUsuario(req);
    if (!ctx.permitido) {
      return res.status(403).json({ error: 'No tienes permiso para eliminar líneas de WhatsApp.' });
    }

    const id = Number(req.params.id);
    const existenteRes = await pool.query('SELECT * FROM auditoria_lineas_wa WHERE id = $1', [id]);
    if (existenteRes.rows.length === 0) {
      return res.status(404).json({ error: 'Línea no encontrada.' });
    }
    const linea = existenteRes.rows[0];
    if (!ctx.esAdmin && Number(linea.usuario_id) !== Number(ctx.usuario.id)) {
      return res.status(403).json({ error: 'Solo puedes eliminar tu propia línea de WhatsApp.' });
    }

    await pool.query('DELETE FROM auditoria_lineas_wa WHERE id = $1', [id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Error DELETE /api/auditoria/lineas/:id:', err);
    res.status(500).json({ error: 'Error al eliminar línea de WhatsApp.' });
  }
});

app.get('/api/auditoria/promotores-enlaces', async (req, res) => {
  try {
    const ctx = await obtenerContextoAuditoriaUsuario(req);
    if (!ctx.permitido) {
      return res.status(403).json({ error: 'No tienes permiso para ver los enlaces de promotores.' });
    }

    if (!ctx.esAdmin && (!ctx.seccionesPermitidas || ctx.seccionesPermitidas.size === 0)) {
      return res.json([]);
    }

    await asegurarTokensAuditoria();

    const seccionesFiltro = ctx.esAdmin ? null : Array.from(ctx.seccionesPermitidas);
    const promsRes = seccionesFiltro
      ? await pool.query(
          'SELECT id, nombre, telefono, seccion, localidad, token_auditoria FROM promotores WHERE seccion = ANY($1::text[]) ORDER BY seccion ASC, nombre ASC',
          [seccionesFiltro]
        )
      : await pool.query(
          'SELECT id, nombre, telefono, seccion, localidad, token_auditoria FROM promotores ORDER BY seccion ASC, nombre ASC'
        );

    const nombresProm = promsRes.rows.map(p => normalizarTexto(p.nombre));
    let simpsRows = [];
    if (nombresProm.length > 0) {
      const simpsRes = await pool.query(`
        SELECT
          s.id, s.nombre, s.seccion, s.telefono, s.localidad, s.referencia,
          s.token_auditoria, s.auditoria_estado, s.auditoria_folio,
          r.id AS respuesta_id, r.folio AS resp_folio, r.telefono_confirmado,
          r.conoce_promotor, r.apoya_proyecto, r.necesidad_categoria, r.necesidad_detalle,
          r.lat AS resp_lat, r.lng AS resp_lng, r.accuracy_metros,
          r.alertas AS resp_alertas, r.estado AS resp_estado, r.creado_en AS resp_creado_en
        FROM simpatizantes s
        LEFT JOIN auditoria_respuestas r ON r.simpatizante_id = s.id
        WHERE COALESCE(s.es_externo, FALSE) = FALSE
          AND UPPER(TRIM(COALESCE(s.referencia, ''))) = ANY($1::text[])
        ORDER BY s.nombre ASC
      `, [nombresProm]);
      simpsRows = simpsRes.rows;
    }

    const urlBase = obtenerUrlSistema(req);
    const promovidosPorProm = new Map();

    for (const s of simpsRows) {
      const refNorm = normalizarTexto(s.referencia);
      if (!promovidosPorProm.has(refNorm)) promovidosPorProm.set(refNorm, []);

      let alertasLista = [];
      try { alertasLista = JSON.parse(s.resp_alertas || '[]'); } catch (_) {}

      const tok = s.token_auditoria || '';
      const estadoReal = s.resp_estado || s.auditoria_estado || 'PENDIENTE';

      promovidosPorProm.get(refNorm).push({
        id: s.id,
        nombre: s.nombre,
        seccion: s.seccion,
        telefono: normalizarTelefono10(s.telefono),
        localidad: s.localidad || '',
        estado: estadoReal,
        folio: s.resp_folio || s.auditoria_folio || '',
        enlace_encuesta: tok ? (urlBase ? `${urlBase}/?encuesta=${tok}` : `/?encuesta=${tok}`) : '',
        respuesta_id: s.respuesta_id || null,
        telefono_confirmado: s.telefono_confirmado || '',
        conoce_promotor: s.conoce_promotor || '',
        apoya_proyecto: s.apoya_proyecto || '',
        necesidad_categoria: s.necesidad_categoria || '',
        necesidad_detalle: s.necesidad_detalle || '',
        lat: s.resp_lat ?? null,
        lng: s.resp_lng ?? null,
        accuracy_metros: s.accuracy_metros || 0,
        alertas_lista: Array.isArray(alertasLista) ? alertasLista : [],
        creado_en: s.resp_creado_en || null
      });
    }

    const lista = promsRes.rows.map(p => {
      const refNorm = normalizarTexto(p.nombre);
      const promovidos = promovidosPorProm.get(refNorm) || [];
      const total = promovidos.length;
      const auditados = promovidos.filter(x => x.estado === 'AUDITADO').length;
      const web_recibidas = promovidos.filter(x => x.estado === 'WEB_RECIBIDA').length;
      const con_alerta = promovidos.filter(x => x.estado === 'CON_ALERTA').length;
      const rechazados = promovidos.filter(x => x.estado === 'RECHAZADO').length;

      return {
        id: p.id,
        nombre: p.nombre,
        telefono: normalizarTelefono10(p.telefono),
        seccion: p.seccion,
        localidad: p.localidad || '',
        token_auditoria: p.token_auditoria,
        enlace_promotor: urlBase ? `${urlBase}/?promotor=${p.token_auditoria}` : `/?promotor=${p.token_auditoria}`,
        total,
        auditados,
        web_recibidas,
        con_alerta,
        rechazados,
        promovidos
      };
    });

    res.json(lista);
  } catch (err) {
    console.error('Error GET /api/auditoria/promotores-enlaces:', err);
    res.status(500).json({ error: 'Error al obtener enlaces de promotores.' });
  }
});

app.get('/api/auditoria/resumen', async (req, res) => {
  try {
    const ctx = await obtenerContextoAuditoriaUsuario(req);
    if (!ctx.permitido) {
      return res.status(403).json({ error: 'No tienes permiso para ver el tablero de auditoría.' });
    }

    if (!ctx.esAdmin && (!ctx.seccionesPermitidas || ctx.seccionesPermitidas.size === 0)) {
      return res.json({ respuestas: [], necesidades: [] });
    }

    const seccionesFiltro = ctx.esAdmin ? null : Array.from(ctx.seccionesPermitidas);
    const respRes = seccionesFiltro
      ? await pool.query(`
          SELECT
            r.*,
            s.nombre AS simpatizante_nombre,
            s.telefono AS simpatizante_telefono_padron,
            s.localidad AS simpatizante_localidad
          FROM auditoria_respuestas r
          LEFT JOIN simpatizantes s ON s.id = r.simpatizante_id
          WHERE r.seccion = ANY($1::text[])
          ORDER BY r.creado_en DESC, r.id DESC
        `, [seccionesFiltro])
      : await pool.query(`
          SELECT
            r.*,
            s.nombre AS simpatizante_nombre,
            s.telefono AS simpatizante_telefono_padron,
            s.localidad AS simpatizante_localidad
          FROM auditoria_respuestas r
          LEFT JOIN simpatizantes s ON s.id = r.simpatizante_id
          ORDER BY r.creado_en DESC, r.id DESC
        `);

    const respuestas = respRes.rows.map(r => {
      let alertasArr = [];
      try { alertasArr = JSON.parse(r.alertas || '[]'); } catch (_) {}
      return { ...r, alertas_lista: Array.isArray(alertasArr) ? alertasArr : [] };
    });

    const necesidadesMap = new Map();
    respuestas.forEach(r => {
      const cat = r.necesidad_categoria || 'OTRA';
      necesidadesMap.set(cat, (necesidadesMap.get(cat) || 0) + 1);
    });
    const necesidades = Array.from(necesidadesMap.entries())
      .map(([categoria, total]) => ({ categoria, total }))
      .sort((a, b) => b.total - a.total);

    res.json({
      respuestas,
      necesidades
    });
  } catch (err) {
    console.error('Error GET /api/auditoria/resumen:', err);
    res.status(500).json({ error: 'Error al cargar el resumen de auditoría.' });
  }
});

app.patch('/api/auditoria/respuestas/:id/dictamen', async (req, res) => {
  try {
    const ctx = await obtenerContextoAuditoriaUsuario(req);
    if (!ctx.permitido) {
      return res.status(403).json({ error: 'No tienes permiso para dictaminar auditorías.' });
    }

    const id = Number(req.params.id);
    const estado = normalizarTexto(req.body.estado || '');
    if (!['AUDITADO', 'RECHAZADO', 'CON_ALERTA', 'WEB_RECIBIDA'].includes(estado)) {
      return res.status(400).json({ error: 'Dictamen no válido.' });
    }

    const actualRes = await pool.query('SELECT * FROM auditoria_respuestas WHERE id = $1', [id]);
    if (actualRes.rows.length === 0) {
      return res.status(404).json({ error: 'Respuesta de auditoría no encontrada.' });
    }
    const actual = actualRes.rows[0];

    if (!ctx.esAdmin && (!ctx.seccionesPermitidas || !ctx.seccionesPermitidas.has(normalizarSeccion(actual.seccion)))) {
      return res.status(403).json({ error: 'Esta encuesta no pertenece a tus zonas asignadas para auditar.' });
    }

    const waConfirmado = estado === 'AUDITADO' ? true : Boolean(req.body.wa_confirmado);
    const waTelRecibido = normalizarTelefono10(req.body.wa_telefono_recibido || '');

    const updated = await pool.query(
      `UPDATE auditoria_respuestas
       SET estado = $1, wa_confirmado = $2, wa_telefono_recibido = COALESCE(NULLIF($3, ''), wa_telefono_recibido)
       WHERE id = $4
       RETURNING *`,
      [estado, waConfirmado, waTelRecibido, id]
    );

    const reg = updated.rows[0];

    // Al aprobar: colocar/confirmar el pin en el mapa (simpatizantes y estructura)
    if (estado === 'AUDITADO') {
      const simpUpd = await pool.query(
        `UPDATE simpatizantes
         SET auditoria_estado = 'AUDITADO',
             lat = $1::double precision,
             lng = $2::double precision,
             geo_precision = 'GPS'
         WHERE id = $3
         RETURNING estructura_id`,
        [reg.lat, reg.lng, reg.simpatizante_id]
      );
      const estId = simpUpd.rows[0]?.estructura_id;
      if (estId) {
        await pool.query(
          `UPDATE estructura
           SET lat = COALESCE(lat, $1::double precision),
               lng = COALESCE(lng, $2::double precision),
               geo_precision = CASE WHEN lat IS NULL THEN 'GPS' ELSE geo_precision END
           WHERE id = $3`,
          [reg.lat, reg.lng, estId]
        );
      }
    } else if (estado === 'RECHAZADO') {
      // Al rechazar: quitar pin del mapa si provenía de esta encuesta
      await pool.query(
        `UPDATE simpatizantes
         SET auditoria_estado = 'RECHAZADO',
             lat = CASE WHEN geo_precision = 'GPS' AND lat = $1::double precision AND lng = $2::double precision THEN NULL ELSE lat END,
             lng = CASE WHEN geo_precision = 'GPS' AND lat = $1::double precision AND lng = $2::double precision THEN NULL ELSE lng END,
             geo_precision = CASE WHEN geo_precision = 'GPS' AND lat = $1::double precision AND lng = $2::double precision THEN '' ELSE geo_precision END
         WHERE id = $3`,
        [reg.lat, reg.lng, reg.simpatizante_id]
      );
    } else {
      await pool.query(
        'UPDATE simpatizantes SET auditoria_estado = $1 WHERE id = $2',
        [estado, reg.simpatizante_id]
      );
    }

    res.json({ ok: true, registro: reg });
  } catch (err) {
    console.error('Error PATCH /api/auditoria/respuestas/:id/dictamen:', err);
    res.status(500).json({ error: 'No se pudo actualizar el dictamen.' });
  }
});

app.delete('/api/auditoria/respuestas/:id', async (req, res) => {
  try {
    const ctx = await obtenerContextoAuditoriaUsuario(req);
    if (!ctx.esAdmin) {
      return res.status(403).json({ error: 'Solo el super usuario (admin) puede eliminar respuestas de auditoría.' });
    }

    const id = Number(req.params.id);
    const del = await pool.query(
      'DELETE FROM auditoria_respuestas WHERE id = $1 RETURNING simpatizante_id, lat, lng',
      [id]
    );
    if (del.rowCount === 0) {
      return res.status(404).json({ error: 'Respuesta no encontrada.' });
    }
    await pool.query(
      `UPDATE simpatizantes
       SET auditoria_estado = 'PENDIENTE',
           auditoria_folio = '',
           lat = CASE WHEN geo_precision = 'GPS' AND lat = $1::double precision AND lng = $2::double precision THEN NULL ELSE lat END,
           lng = CASE WHEN geo_precision = 'GPS' AND lat = $1::double precision AND lng = $2::double precision THEN NULL ELSE lng END,
           geo_precision = CASE WHEN geo_precision = 'GPS' AND lat = $1::double precision AND lng = $2::double precision THEN '' ELSE geo_precision END
       WHERE id = $3`,
      [del.rows[0].lat, del.rows[0].lng, del.rows[0].simpatizante_id]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('Error DELETE /api/auditoria/respuestas/:id:', err);
    res.status(500).json({ error: 'No se pudo eliminar la respuesta.' });
  }
});

// ==========================================
// ESCANEO RÁPIDO DE CREDENCIAL INE CON VALIDACIÓN DE VIGENCIA
// ==========================================
app.post('/api/ine/escanear', async (req, res) => {
  try {
    const ai = obtenerClienteAI();
    if (!ai) {
      return res.status(500).json({ error: 'Falta configurar GEMINI_API_KEY en el servidor.' });
    }

    const { imagenBase64, mimeType } = req.body;
    if (!imagenBase64) {
      return res.status(400).json({ error: 'No se recibió ninguna imagen de la credencial.' });
    }

    const base64Limpio = imagenBase64.replace(/^data:image\/\w+;base64,/, '');

    const prompt =
      'Lee esta credencial INE/IFE de México (original o copia). Devuelve JSON exacto: ' +
      'es_ine_valida (boolean), ' +
      'apellido_paterno (primer apellido en mayúsculas sin acentos), ' +
      'apellido_materno (segundo apellido en mayúsculas sin acentos), ' +
      'apellidos (ambos apellidos juntos en mayúsculas sin acentos), ' +
      'nombres (nombre o nombres en mayúsculas sin acentos), ' +
      'fecha_nacimiento (fecha de nacimiento en formato YYYY-MM-DD), ' +
      'curp (18 caracteres alfanuméricos en mayúsculas sin espacios), ' +
      'clave_elector (18 caracteres alfanuméricos en mayúsculas sin espacios), ' +
      'seccion (4 dígitos), ' +
      'vigencia (año de vencimiento de 4 dígitos impreso en el campo VIGENCIA; si aparece un rango como 2016-2026, devuelve el año final), ' +
      'localidad (dirección del domicilio: calle, número exterior/interior, manzana/lote, carretera/km y colonia, ranchería, ejido o poblado en mayúsculas sin acentos; EXCLUYE código postal, municipio y estado), ' +
      'municipio (nombre del municipio en mayúsculas sin acentos, ej. CUNDUACAN), ' +
      'codigo_postal (código postal de 5 dígitos impreso en el domicilio).';

    const response = await generarRapidoConReintentos(ai, {
      model: 'gemini-3.8-flash',
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                data: base64Limpio,
                mimeType: mimeType || 'image/jpeg'
              }
            }
          ]
        }
      ],
      config: {
        temperature: 0,
        thinkingConfig: { thinkingBudget: 0 },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            es_ine_valida: { type: Type.BOOLEAN },
            apellido_paterno: { type: Type.STRING },
            apellido_materno: { type: Type.STRING },
            apellidos: { type: Type.STRING },
            nombres: { type: Type.STRING },
            fecha_nacimiento: { type: Type.STRING },
            curp: { type: Type.STRING },
            clave_elector: { type: Type.STRING },
            seccion: { type: Type.STRING },
            vigencia: { type: Type.STRING },
            localidad: { type: Type.STRING },
            municipio: { type: Type.STRING },
            codigo_postal: { type: Type.STRING }
          },
          required: [
            'es_ine_valida',
            'apellido_paterno',
            'apellido_materno',
            'apellidos',
            'nombres',
            'fecha_nacimiento',
            'curp',
            'clave_elector',
            'seccion',
            'vigencia',
            'localidad',
            'municipio',
            'codigo_postal'
          ]
        }
      }
    });

    const datos = JSON.parse(response.text || '{}');

    if (!datos.es_ine_valida) {
      return res.status(400).json({
        error: 'No se detectó una credencial INE legible. Toma la foto más cerca y con buena luz.'
      });
    }

    const anioActual = new Date().getFullYear();
    const anioVigencia = normalizarVigencia(datos.vigencia);

    if (!anioVigencia) {
      return res.status(400).json({
        error: 'No se pudo leer el año de VIGENCIA en la credencial. Toma una foto completa donde se vea la vigencia.'
      });
    }

    if (anioVigencia < anioActual) {
      return res.status(400).json({
        error: `Credencial INE vencida (Vigencia: ${anioVigencia}). Solo se aceptan credenciales vigentes (${anioActual} o posterior).`
      });
    }

    const seccionNorm = normalizarSeccion(datos.seccion);
    const esSeccionCunduacan = SECCIONES_CUNDUACAN.has(seccionNorm);
    const apPaterno = normalizarTexto(datos.apellido_paterno);
    const apMaterno = normalizarTexto(datos.apellido_materno);
    const apellidosComp = normalizarTexto(datos.apellidos) || `${apPaterno} ${apMaterno}`.trim();

    return res.json({
      ok: true,
      datos: {
        es_ine_valida: true,
        nombres: normalizarTexto(datos.nombres),
        apellido_paterno: apPaterno,
        apellido_materno: apMaterno,
        apellidos: apellidosComp,
        fecha_nacimiento: normalizarFechaNacimiento(datos.fecha_nacimiento),
        curp: normalizarCodigoINE(datos.curp),
        clave_elector: normalizarCodigoINE(datos.clave_elector),
        seccion: seccionNorm,
        vigencia: anioVigencia,
        localidad: limpiarDireccionINE(datos.localidad),
        municipio: normalizarTexto(datos.municipio) || 'CUNDUACAN',
        codigo_postal: normalizarCP(datos.codigo_postal),
        es_seccion_cunduacan: esSeccionCunduacan
      }
    });
  } catch (error) {
    console.error('Error al procesar INE con Gemini:', error);
    const textoErr = String(error?.message || '');
    if (textoErr.includes('503') || textoErr.includes('UNAVAILABLE') || textoErr.includes('high demand')) {
      return res.status(503).json({
        error: 'Los servidores de IA tienen alta demanda en este momento. Intenta de nuevo en unos segundos.'
      });
    }
    if (textoErr.includes('429') || textoErr.includes('RESOURCE_EXHAUSTED')) {
      return res.status(429).json({
        error: 'Límite de peticiones alcanzado. Espera unos segundos e intenta de nuevo.'
      });
    }
    return res.status(500).json({
      error: `Error al analizar la credencial con Gemini: ${textoErr || 'Error desconocido'}`
    });
  }
});

// ==========================================
// AUTENTICACIÓN Y GESTIÓN DE USUARIOS (CON ZONAS DE AUDITORÍA PARA CAPTURISTA)
// ==========================================
app.post('/api/login', async (req, res) => {
  try {
    const { usuario, password } = req.body;
    const result = await pool.query(
      'SELECT id, nombre, telefono, correo, usuario, rol, seccion_asignada, zona_asignada, zonas_auditoria, tipo_representacion, requiere_cambio FROM usuarios WHERE usuario = $1 AND password = $2',
      [String(usuario || '').trim(), String(password || '')]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al iniciar sesión.' });
  }
});

app.patch('/api/usuarios/:id/password', async (req, res) => {
  try {
    const { nuevoPassword } = req.body;
    await pool.query(
      'UPDATE usuarios SET password = $1, requiere_cambio = FALSE WHERE id = $2',
      [String(nuevoPassword || ''), req.params.id]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar contraseña.' });
  }
});

app.get('/api/usuarios', async (_req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, nombre, telefono, correo, usuario, password, rol, seccion_asignada, zona_asignada, zonas_auditoria, tipo_representacion FROM usuarios ORDER BY id ASC'
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener usuarios.' });
  }
});

app.post('/api/usuarios', async (req, res) => {
  try {
    const { nombre, telefono, correo, rol, seccion_asignada, zona_asignada, zonas_auditoria, tipo_representacion } = req.body;
    const nombreNorm = normalizarTexto(nombre);
    const telefonoNorm = String(telefono || '').trim();
    const correoNorm = normalizarCorreo(correo);

    if (!nombreNorm) {
      return res.status(400).json({ error: 'Ingresa el nombre completo del integrante.' });
    }
    if (!correoNorm || !correoNorm.includes('@')) {
      return res.status(400).json({ error: 'Ingresa un correo electrónico válido para enviar las credenciales.' });
    }

    const rolSolicitado = rol === 'pase_lista' ? 'rc' : rol;
    const rolesValidos = new Set(['admin', 'capturista', 'rc', 'coord_zona']);
    const rolFinal = rolesValidos.has(rolSolicitado) ? rolSolicitado : 'capturista';

    let sec = null;
    let zonaNum = null;
    let repFinal = null;
    let zonasAudTxt = '';

    if (rolFinal === 'rc') {
      sec = normalizarSeccion(seccion_asignada);
      if (!sec || !SECCIONES_CUNDUACAN.has(sec)) {
        return res.status(400).json({ error: 'Selecciona una sección válida de Cunduacán para el rol RC.' });
      }
      const repNorm = normalizarTexto(tipo_representacion);
      repFinal = repNorm === 'SUPLENTE' ? 'SUPLENTE' : 'PROPIETARIO';
    } else if (rolFinal === 'coord_zona') {
      zonaNum = Number(zona_asignada);
      if (!zonaNum || zonaNum < 1 || zonaNum > 20) {
        return res.status(400).json({ error: 'Selecciona una zona válida (1 a 20) para el rol Coordinador de Zona.' });
      }
    } else if (rolFinal === 'capturista') {
      const zArr = normalizarListaZonas(zonas_auditoria, null);
      zonasAudTxt = zArr.join(', ');
    }

    const usuarioGenerado = generarUsuarioBase(nombreNorm, rolFinal, sec, zonaNum);
    const passwordTemporal = generarPasswordTemporal();

    await pool.query(
      `INSERT INTO usuarios
        (nombre, telefono, correo, usuario, password, rol, seccion_asignada, zona_asignada, zonas_auditoria, tipo_representacion, requiere_cambio)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE)`,
      [nombreNorm, telefonoNorm, correoNorm, usuarioGenerado, passwordTemporal, rolFinal, sec, zonaNum, zonasAudTxt, repFinal]
    );

    const detalleAsignacion = rolFinal === 'rc'
      ? `Sección ${sec} (${repFinal})`
      : (rolFinal === 'coord_zona'
          ? `Zona ${zonaNum}`
          : (rolFinal === 'capturista' && zonasAudTxt
              ? `Captura + Auditoría (Zonas: ${zonasAudTxt})`
              : 'General'));

    const urlSistema = obtenerUrlSistema(req);
    const { texto, html } = construirPlantillaCorreoCredenciales({
      nombre: nombreNorm,
      rol: rolFinal,
      detalleAsignacion,
      usuario: usuarioGenerado,
      passwordTemporal,
      urlSistema,
      esReenvio: false,
      requiereCambio: true
    });

    const resultadoCorreo = await enviarCorreoCredenciales({
      correoDestino: correoNorm,
      nombreDestino: nombreNorm,
      asunto: 'Cunduacán 2027 · Acceso al Sistema Territorial',
      texto,
      html
    });

    res.json({
      ok: true,
      usuario: usuarioGenerado,
      passwordTemporal,
      correoEnviado: resultadoCorreo.enviado,
      motivoCorreo: resultadoCorreo.motivo
    });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: 'No se pudo crear el usuario (verifica los datos).' });
  }
});

app.post('/api/usuarios/:id/reenviar-credenciales', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, nombre, telefono, correo, usuario, password, rol, seccion_asignada, zona_asignada, zonas_auditoria, tipo_representacion, requiere_cambio FROM usuarios WHERE id = $1',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }

    const u = result.rows[0];
    const correoNorm = normalizarCorreo(u.correo);
    if (!correoNorm || !correoNorm.includes('@')) {
      return res.status(400).json({ error: 'Este usuario no tiene un correo electrónico válido registrado.' });
    }

    const rolFinal = u.rol === 'pase_lista' ? 'rc' : (u.rol || 'capturista');
    const detalleAsignacion = rolFinal === 'rc'
      ? `Sección ${u.seccion_asignada || '-'}${u.tipo_representacion ? ` (${u.tipo_representacion})` : ''}`
      : (rolFinal === 'coord_zona'
          ? `Zona ${u.zona_asignada || '-'}`
          : (rolFinal === 'capturista' && u.zonas_auditoria
              ? `Captura + Auditoría (Zonas: ${u.zonas_auditoria})`
              : 'General'));

    const nombreDestino = u.nombre || u.usuario;
    const urlSistema = obtenerUrlSistema(req);
    const { texto, html } = construirPlantillaCorreoCredenciales({
      nombre: nombreDestino,
      rol: rolFinal,
      detalleAsignacion,
      usuario: u.usuario,
      passwordTemporal: u.password,
      urlSistema,
      esReenvio: true,
      requiereCambio: Boolean(u.requiere_cambio)
    });

    const resultadoCorreo = await enviarCorreoCredenciales({
      correoDestino: correoNorm,
      nombreDestino,
      asunto: 'Cunduacán 2027 · Reenvío de Acceso al Sistema Territorial',
      texto,
      html
    });

    res.json({
      ok: true,
      correo: correoNorm,
      usuario: u.usuario,
      correoEnviado: resultadoCorreo.enviado,
      motivoCorreo: resultadoCorreo.motivo
    });
  } catch (err) {
    console.error('Error reenviando credenciales:', err);
    res.status(500).json({ error: 'Error interno al reenviar las credenciales.' });
  }
});

app.patch('/api/usuarios/:id/rol', async (req, res) => {
  try {
    const { rol, seccion_asignada, zona_asignada, zonas_auditoria, tipo_representacion } = req.body;
    const rolFinal = rol === 'pase_lista' ? 'rc' : rol;
    const rolesValidos = new Set(['admin', 'capturista', 'rc', 'coord_zona']);
    if (!rolesValidos.has(rolFinal)) {
      return res.status(400).json({ error: 'Rol no válido.' });
    }

    let sec = null;
    let zonaNum = null;
    let repFinal = null;
    let zonasAudTxt = '';

    if (rolFinal === 'rc') {
      sec = normalizarSeccion(seccion_asignada);
      if (!sec || !SECCIONES_CUNDUACAN.has(sec)) {
        return res.status(400).json({ error: 'Selecciona una sección válida de Cunduacán para el rol RC.' });
      }
      const repNorm = normalizarTexto(tipo_representacion);
      repFinal = repNorm === 'SUPLENTE' ? 'SUPLENTE' : 'PROPIETARIO';
    } else if (rolFinal === 'coord_zona') {
      zonaNum = Number(zona_asignada);
      if (!zonaNum || zonaNum < 1 || zonaNum > 20) {
        return res.status(400).json({ error: 'Selecciona una zona válida (1 a 20) para el rol Coordinador de Zona.' });
      }
    } else if (rolFinal === 'capturista') {
      const zArr = normalizarListaZonas(zonas_auditoria, null);
      zonasAudTxt = zArr.join(', ');
    }

    const result = await pool.query(
      "UPDATE usuarios SET rol = $1, seccion_asignada = $2, zona_asignada = $3, zonas_auditoria = $4, tipo_representacion = $5 WHERE id = $6 AND usuario <> 'admin'",
      [rolFinal, sec, zonaNum, zonasAudTxt, repFinal, req.params.id]
    );

    if (result.rowCount === 0) {
      return res.status(400).json({ error: 'No se pudo cambiar el rol de este usuario.' });
    }

    // Sincronizar zonas de las líneas WhatsApp del capturista si aplica
    if (rolFinal === 'capturista') {
      const zArr = normalizarListaZonas(zonasAudTxt, null);
      await pool.query(
        'UPDATE auditoria_lineas_wa SET zonas_asignadas = $1, zona_inicio = $2, zona_fin = $3 WHERE usuario_id = $4',
        [zonasAudTxt, zArr[0] || 1, zArr[zArr.length - 1] || 20, req.params.id]
      );
    }

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cambiar el rol del usuario.' });
  }
});

app.delete('/api/usuarios/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM auditoria_lineas_wa WHERE usuario_id = $1', [req.params.id]);
    await pool.query("DELETE FROM usuarios WHERE id = $1 AND usuario <> 'admin'", [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar usuario.' });
  }
});

// ==========================================
// VISTA EXCLUSIVA SOLO LECTURA: MI ZONA (COORDINADOR DE ZONA) + COORDENADAS
// ==========================================
app.get('/api/mi-zona/:zona', async (req, res) => {
  try {
    const zonaNum = Number(req.params.zona);
    if (!zonaNum || zonaNum < 1 || zonaNum > 20) {
      return res.status(400).json({ error: 'Zona inválida (debe ser entre 1 y 20).' });
    }

    const [cfgRes, estRes] = await Promise.all([
      pool.query('SELECT * FROM configuracion_zonas WHERE zona = $1', [zonaNum]),
      pool.query('SELECT * FROM estructura ORDER BY id ASC')
    ]);

    const cfg = cfgRes.rows[0] || null;
    const todaEstructura = estRes.rows;

    const coordRegional = todaEstructura.find(
      e => e.rol === 'Coordinador Regional' && normalizarListaZonas(e.zonas, e.zona).includes(zonaNum)
    ) || null;

    const coordZona = todaEstructura.find(
      e => e.rol === 'Coordinador de Zona' && Number(e.zona) === zonaNum
    ) || null;

    const mapaRutas = new Map();
    if (cfg) {
      parsearDetalleRutasFila(cfg).forEach(item => {
        mapaRutas.set(item.ruta, new Set(item.secciones));
      });
    }

    todaEstructura.forEach(e => {
      if (Number(e.zona) !== zonaNum) return;
      if (e.rol === 'Coordinador de Ruta' && e.ruta) {
        const rNum = Number(e.ruta);
        if (!mapaRutas.has(rNum)) mapaRutas.set(rNum, new Set());
        String(e.seccion || '').split(',').map(normalizarSeccion).filter(Boolean).forEach(s => {
          mapaRutas.get(rNum).add(s);
        });
      } else if ((e.rol === 'Jefe de Sección' || e.rol === 'Coordinador de Sección') && e.ruta) {
        const rNum = Number(e.ruta);
        if (!mapaRutas.has(rNum)) mapaRutas.set(rNum, new Set());
        String(e.seccion || '').split(',').map(normalizarSeccion).filter(Boolean).forEach(s => {
          mapaRutas.get(rNum).add(s);
        });
      }
    });

    const todasSeccionesSet = new Set();
    mapaRutas.forEach(setSecs => {
      setSecs.forEach(s => todasSeccionesSet.add(s));
    });
    const todasSecciones = Array.from(todasSeccionesSet).sort();

    let promotoresZona = [];
    let simpatizantesZona = [];
    if (todasSecciones.length > 0) {
      const [promRes, simpRes] = await Promise.all([
        pool.query(
          'SELECT id, nombre, telefono, seccion, localidad, lat, lng, geo_precision FROM promotores WHERE seccion = ANY($1::text[]) ORDER BY seccion ASC, nombre ASC',
          [todasSecciones]
        ),
        pool.query(
          `SELECT id, nombre, telefono, seccion, localidad, referencia, asistio, COALESCE(es_externo, FALSE) AS es_externo, lat, lng, geo_precision, auditoria_estado
           FROM simpatizantes
           WHERE seccion = ANY($1::text[]) AND lat IS NOT NULL AND lng IS NOT NULL
           ORDER BY seccion ASC, nombre ASC`,
          [todasSecciones]
        )
      ]);
      promotoresZona = promRes.rows;
      simpatizantesZona = simpRes.rows;
    }

    const promotoresPorSeccion = new Map();
    promotoresZona.forEach(p => {
      const sec = normalizarSeccion(p.seccion);
      if (!promotoresPorSeccion.has(sec)) promotoresPorSeccion.set(sec, []);
      promotoresPorSeccion.get(sec).push(p);
    });

    const formatearIntegrante = (reg) => {
      if (!reg) return null;
      return {
        id: reg.id,
        folio: reg.folio || construirFolioEstructura(reg.rol, reg.id),
        rol: reg.rol === 'Coordinador de Sección' ? 'Jefe de Sección' : reg.rol,
        zona: reg.zona,
        zonas: reg.zonas || String(reg.zona || ''),
        ruta: reg.ruta || null,
        seccion: reg.seccion || '',
        seccion_ine: reg.seccion_ine || '',
        nombre_completo: `${reg.nombres || ''} ${reg.apellidos || ''}`.trim(),
        nombres: reg.nombres || '',
        apellidos: reg.apellidos || '',
        telefono: reg.telefono || '',
        correo: reg.correo || '',
        localidad: reg.localidad || '',
        lat: reg.lat ?? null,
        lng: reg.lng ?? null,
        geo_precision: reg.geo_precision || ''
      };
    };

    const rutasOrdenadas = Array.from(mapaRutas.keys()).sort((a, b) => a - b);
    const rutasDetalle = rutasOrdenadas.map(rNum => {
      const coordRuta = todaEstructura.find(
        e => e.rol === 'Coordinador de Ruta' && Number(e.ruta) === rNum
      ) || null;

      const secsArr = Array.from(mapaRutas.get(rNum) || []).sort();
      const seccionesDetalle = secsArr.map(sec => {
        const jefe = todaEstructura.find(
          e => (e.rol === 'Jefe de Sección' || e.rol === 'Coordinador de Sección') &&
               String(e.seccion || '').split(',').map(normalizarSeccion).includes(sec)
        ) || null;

        return {
          seccion: sec,
          jefe_seccion: formatearIntegrante(jefe),
          promotores: promotoresPorSeccion.get(sec) || []
        };
      });

      return {
        ruta: rNum,
        coordinador_ruta: formatearIntegrante(coordRuta),
        secciones: seccionesDetalle
      };
    });

    res.json({
      zona: zonaNum,
      configurada: Boolean(cfg) || rutasDetalle.length > 0,
      coordinador_regional: formatearIntegrante(coordRegional),
      coordinador_zona: formatearIntegrante(coordZona),
      rutas: rutasDetalle,
      todas_secciones: todasSecciones,
      total_promotores: promotoresZona.length,
      simpatizantes_geo: simpatizantesZona
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar la estructura de la zona.' });
  }
});

// ==========================================
// GEOCODIFICACIÓN HÍBRIDA POR DIRECCIÓN (PROXY NOMINATIM PARA CUNDUACÁN, TABASCO)
// ==========================================
async function consultarNominatimTabasco(textoConsulta) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const params = new URLSearchParams({
      format: 'json',
      limit: '3',
      countrycodes: 'mx',
      viewbox: '-93.45,18.28,-92.95,17.88',
      bounded: '0',
      q: textoConsulta
    });
    const resp = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      headers: {
        'User-Agent': 'Cunduacan2027-OrganizacionTerritorial/1.0',
        'Accept-Language': 'es'
      },
      signal: controller.signal
    });
    if (!resp.ok) return null;
    const lista = await resp.json();
    if (!Array.isArray(lista) || lista.length === 0) return null;

    const enTabasco = lista.find(item => {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      return lat >= 17.0 && lat <= 18.8 && lng >= -94.3 && lng <= -90.8;
    });
    if (!enTabasco) return null;

    return {
      lat: Number(Number(enTabasco.lat).toFixed(6)),
      lng: Number(Number(enTabasco.lon).toFixed(6)),
      display_name: enTabasco.display_name || textoConsulta
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

app.get('/api/mapa/geocodificar', async (req, res) => {
  try {
    const qRaw = String(req.query.q || '').trim();
    const municipio = normalizarTexto(req.query.municipio || 'CUNDUACAN') || 'CUNDUACAN';
    if (!qRaw || qRaw.length < 3) {
      return res.status(400).json({ ok: false, error: 'Escribe una dirección o localidad para buscar.' });
    }

    const direccionLimpia = limpiarDireccionINE(qRaw);

    const res1 = await consultarNominatimTabasco(`${direccionLimpia}, ${municipio}, Tabasco, Mexico`);
    if (res1) {
      return res.json({
        ok: true,
        ...res1,
        precision: 'DIRECCION'
      });
    }

    const localidadSimplificada = direccionLimpia
      .replace(/\b(CALLE|C\.|AV\.?|AVENIDA|CARR\.?|CARRETERA|BLVD\.?|PROL\.?|PRIV\.?|AND\.?|CLLJ\.?|S\/N|SIN NOMBRE|MZA\.?|MANZANA|LT\.?|LOTE|NUM\.?|NO\.?|INT\.?|EXT\.?|KM\.?|R\/A\.?|RANCHERIA|EJ\.?|EJIDO|COL\.?|COLONIA|FRACC\.?|POB\.?|POBLADO|VILLA)\b/g, ' ')
      .replace(/\b\d+[A-Z]?\b/g, ' ')
      .replace(/[,#.-]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();

    if (localidadSimplificada && localidadSimplificada.length >= 3 && localidadSimplificada !== direccionLimpia) {
      const res2 = await consultarNominatimTabasco(`${localidadSimplificada}, ${municipio}, Tabasco, Mexico`);
      if (res2) {
        return res.json({
          ok: true,
          ...res2,
          precision: 'LOCALIDAD'
        });
      }
    }

    return res.json({
      ok: false,
      error: 'No se encontró la dirección exacta en el callejero; coloca el pin manualmente sobre el mapa satelital.'
    });
  } catch (err) {
    console.error('Error en /api/mapa/geocodificar:', err);
    return res.status(500).json({ ok: false, error: 'Error al consultar el servicio de ubicación.' });
  }
});

// ==========================================
// CARTOGRAFÍA INTERACTIVA GEOJSON (60 SECCIONES DE CUNDUACÁN)
// ==========================================
app.get('/api/mapa/geojson', async (_req, res) => {
  try {
    const dbRes = await pool.query(
      'SELECT geojson, total_secciones, actualizado_en FROM mapa_cartografia WHERE id = 1'
    );
    if (dbRes.rows.length > 0) {
      return res.json({
        ok: true,
        origen: 'bd',
        total_secciones: dbRes.rows[0].total_secciones,
        actualizado_en: dbRes.rows[0].actualizado_en,
        geojson: JSON.parse(dbRes.rows[0].geojson)
      });
    }

    const rutaLocal = path.join(__dirname, 'public', 'mapas', 'cunduacan_secciones.geojson');
    if (fs.existsSync(rutaLocal)) {
      const contenido = JSON.parse(fs.readFileSync(rutaLocal, 'utf8'));
      const total = Array.isArray(contenido.features) ? contenido.features.length : 0;
      return res.json({
        ok: true,
        origen: 'archivo',
        total_secciones: total,
        actualizado_en: null,
        geojson: contenido
      });
    }

    return res.json({
      ok: false,
      geojson: null,
      total_secciones: 0,
      mensaje: 'Aún no se ha cargado la cartografía GeoJSON de las 60 secciones de Cunduacán.'
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener la cartografía GeoJSON.' });
  }
});

app.post('/api/mapa/geojson', async (req, res) => {
  try {
    const raw = req.body && req.body.geojson ? req.body.geojson : req.body;
    const objeto = typeof raw === 'string' ? JSON.parse(raw) : raw;

    if (!objeto || objeto.type !== 'FeatureCollection' || !Array.isArray(objeto.features)) {
      return res.status(400).json({
        error: 'El archivo debe ser un GeoJSON válido de tipo FeatureCollection.'
      });
    }

    const featuresFiltradas = [];
    const seccionesEncontradas = new Set();

    for (const f of objeto.features) {
      if (!f || !f.geometry || !f.geometry.coordinates) continue;
      const sec = extraerSeccionDeFeature(f);
      if (!sec || !SECCIONES_CUNDUACAN.has(sec)) continue;

      const par = obtenerPrimerParCoordenadas(f.geometry.coordinates);
      if (par && (Math.abs(par[0]) > 180 || Math.abs(par[1]) > 90)) {
        return res.status(400).json({
          error: 'Las coordenadas del archivo no están en formato geográfico WGS84 (EPSG:4326). Reproyéctalo a EPSG:4326 (Lat/Lon) antes de subirlo.'
        });
      }

      seccionesEncontradas.add(sec);
      featuresFiltradas.push({
        type: 'Feature',
        properties: {
          SECCION: sec,
          NOMBRE: f.properties?.NOMBRE || f.properties?.NOM_LOC || `Sección ${sec}`
        },
        geometry: f.geometry
      });
    }

    if (featuresFiltradas.length === 0) {
      return res.status(400).json({
        error: 'No se encontró ninguna de las 60 secciones electorales de Cunduacán (0609–0667, 1202, 1203) dentro del archivo GeoJSON.'
      });
    }

    const geojsonLimpio = {
      type: 'FeatureCollection',
      features: featuresFiltradas
    };

    await pool.query(
      `INSERT INTO mapa_cartografia (id, geojson, total_secciones, actualizado_en)
       VALUES (1, $1, $2, NOW())
       ON CONFLICT (id)
       DO UPDATE SET
         geojson = EXCLUDED.geojson,
         total_secciones = EXCLUDED.total_secciones,
         actualizado_en = NOW()`,
      [JSON.stringify(geojsonLimpio), seccionesEncontradas.size]
    );

    res.json({
      ok: true,
      total_secciones: seccionesEncontradas.size,
      mensaje: `Cartografía guardada correctamente con ${seccionesEncontradas.size} secciones de Cunduacán.`
    });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: 'Error al leer o guardar el archivo GeoJSON. Verifica que el formato JSON sea válido.' });
  }
});

app.delete('/api/mapa/geojson', async (_req, res) => {
  try {
    await pool.query('DELETE FROM mapa_cartografia WHERE id = 1');
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar la cartografía cargada.' });
  }
});

// ==========================================
// AVANCES POR SECCIÓN (GLOBAL + DIVISIÓN NUESTROS VS EXTERNOS)
// ==========================================
app.get('/api/avances', async (_req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        seccion,
        COUNT(*) FILTER (WHERE COALESCE(es_externo, FALSE) = FALSE)::int AS propios_registrados,
        COUNT(*) FILTER (WHERE COALESCE(es_externo, FALSE) = FALSE AND asistio = TRUE)::int AS propios_asistieron,
        COUNT(*) FILTER (WHERE COALESCE(es_externo, FALSE) = TRUE AND asistio = TRUE)::int AS externos_asistieron,
        COUNT(*) FILTER (WHERE asistio = TRUE)::int AS total_votantes_global,
        COUNT(*)::int AS total_registrados,
        COUNT(*) FILTER (WHERE asistio = TRUE)::int AS total_asistieron
      FROM simpatizantes
      GROUP BY seccion
      ORDER BY seccion ASC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener avances.' });
  }
});

// ==========================================
// SIMPATIZANTES, PASE DE LISTA Y VOTO EXTERNO (DÍA DE LA ELECCIÓN)
// ==========================================
app.get('/api/simpatizantes-todos', async (_req, res) => {
  try {
    const result = await pool.query('SELECT * FROM simpatizantes ORDER BY seccion ASC, nombre ASC');
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar simpatizantes.' });
  }
});

app.get('/api/simpatizantes/:seccion', async (req, res) => {
  try {
    const sec = normalizarSeccion(req.params.seccion);
    const soloBasico = String(req.query.basico || '') === '1';

    const consulta = soloBasico
      ? 'SELECT id, nombre, seccion, asistio, casilla_tipo FROM simpatizantes WHERE seccion = $1 ORDER BY nombre ASC'
      : 'SELECT * FROM simpatizantes WHERE seccion = $1 ORDER BY nombre ASC';

    const result = await pool.query(consulta, [sec]);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar simpatizantes de la sección.' });
  }
});

app.post('/api/simpatizantes/externo', async (req, res) => {
  try {
    const { nombre, seccion, rol, seccion_asignada, casilla_tipo } = req.body;
    const nombreCrudo = String(nombre || '').trim();

    if (!nombreCrudo || nombreCrudo.length < 3) {
      return res.status(400).json({ error: 'Escribe el nombre completo del votante externo.' });
    }

    if (tieneAcentos(nombreCrudo)) {
      return res.status(400).json({
        error: 'No se permiten acentos en nombres ni apellidos (igual que en la credencial INE). Escríbelo sin acentos.'
      });
    }

    const nombreNorm = normalizarTexto(nombreCrudo);
    const secFinal = (rol === 'pase_lista' || rol === 'rc')
      ? normalizarSeccion(seccion_asignada)
      : normalizarSeccion(seccion);

    if (!secFinal || !SECCIONES_CUNDUACAN.has(secFinal)) {
      return res.status(400).json({ error: 'Selecciona una sección electoral válida de Cunduacán.' });
    }

    const casillaNorm = casilla_tipo ? normalizarCasillaTipo(casilla_tipo) : null;

    const existentesSec = await pool.query(
      'SELECT id, nombre, asistio, COALESCE(es_externo, FALSE) AS es_externo FROM simpatizantes WHERE seccion = $1',
      [secFinal]
    );

    const regDup = existentesSec.rows.find(r => normalizarTexto(r.nombre) === nombreNorm);
    if (regDup) {
      if (!regDup.es_externo) {
        return res.status(409).json({
          yaEnLista: true,
          error: `"${nombreNorm}" YA está en nuestras listas de la Sección ${secFinal}. Búscalo en el listado para confirmar su asistencia.`
        });
      }
      return res.status(409).json({
        error: `"${nombreNorm}" ya fue registrado anteriormente como voto externo en la Sección ${secFinal}.`
      });
    }

    const inserted = await pool.query(
      `INSERT INTO simpatizantes (
        nombre, curp, clave_elector, telefono, seccion, localidad, referencia, asistio, es_externo, casilla_tipo
      ) VALUES ($1, '', '', '', $2, '', 'VOTO EXTERNO (JORNADA)', TRUE, TRUE, $3)
      RETURNING *`,
      [nombreNorm, secFinal, casillaNorm]
    );

    res.json({ ok: true, registro: inserted.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el voto externo.' });
  }
});

app.post('/api/simpatizantes', async (req, res) => {
  try {
    const {
      nombre, curp, clave_elector, telefono, seccion, localidad, referencia,
      es_externo, asistio, casilla_tipo, lat, lng, geo_precision
    } = req.body;
    if (tieneAcentos(nombre)) {
      return res.status(400).json({
        error: 'No se permiten acentos en nombres ni apellidos (igual que en la credencial INE).'
      });
    }

    const esExt = Boolean(es_externo);
    const asisFinal = esExt ? true : Boolean(asistio);
    const refFinal = esExt ? 'VOTO EXTERNO (JORNADA)' : normalizarTexto(referencia);
    const casNorm = casilla_tipo ? normalizarCasillaTipo(casilla_tipo) : null;
    const latNorm = normalizarCoordenada(lat, -90, 90);
    const lngNorm = normalizarCoordenada(lng, -180, 180);
    const precNorm = (latNorm !== null && lngNorm !== null) ? normalizarGeoPrecision(geo_precision) : '';
    const tokenAud = esExt ? null : generarTokenSeguro();

    await pool.query(
      `INSERT INTO simpatizantes (
        nombre, curp, clave_elector, telefono, seccion, localidad, referencia, asistio, es_externo, casilla_tipo, lat, lng, geo_precision, token_auditoria
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::double precision, $12::double precision, $13, $14)`,
      [
        normalizarTexto(nombre),
        normalizarCodigoINE(curp),
        normalizarCodigoINE(clave_elector),
        String(telefono || '').trim(),
        normalizarSeccion(seccion),
        normalizarTexto(localidad),
        refFinal,
        asisFinal,
        esExt,
        casNorm,
        latNorm,
        lngNorm,
        precNorm,
        tokenAud
      ]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar simpatizante.' });
  }
});

app.patch('/api/simpatizantes/:id/editar', async (req, res) => {
  try {
    const { nombre, curp, clave_elector, telefono, seccion, localidad, referencia, lat, lng, geo_precision } = req.body;
    if (tieneAcentos(nombre)) {
      return res.status(400).json({
        error: 'No se permiten acentos en nombres ni apellidos (igual que en la credencial INE).'
      });
    }

    const latNorm = normalizarCoordenada(lat, -90, 90);
    const lngNorm = normalizarCoordenada(lng, -180, 180);
    const precNorm = (latNorm !== null && lngNorm !== null) ? normalizarGeoPrecision(geo_precision) : '';

    await pool.query(
      `UPDATE simpatizantes SET
        nombre = $1, curp = $2, clave_elector = $3, telefono = $4, seccion = $5,
        localidad = $6, referencia = $7, lat = $8::double precision, lng = $9::double precision, geo_precision = $10
       WHERE id = $11`,
      [
        normalizarTexto(nombre),
        normalizarCodigoINE(curp),
        normalizarCodigoINE(clave_elector),
        String(telefono || '').trim(),
        normalizarSeccion(seccion),
        normalizarTexto(localidad),
        normalizarTexto(referencia),
        latNorm,
        lngNorm,
        precNorm,
        req.params.id
      ]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al editar simpatizante.' });
  }
});

app.patch('/api/simpatizantes/:id/asistencia', async (req, res) => {
  try {
    const { asistio, rol, seccion_asignada, casilla_tipo } = req.body;
    const casNorm = casilla_tipo ? normalizarCasillaTipo(casilla_tipo) : null;

    if (rol === 'pase_lista' || rol === 'rc') {
      if (!asistio) {
        return res.status(403).json({ error: 'No tienes permiso para revertir una asistencia confirmada.' });
      }
      const sec = normalizarSeccion(seccion_asignada);
      const result = await pool.query(
        `UPDATE simpatizantes
         SET asistio = TRUE, casilla_tipo = COALESCE($3::varchar, casilla_tipo)
         WHERE id = $1 AND seccion = $2 AND asistio = FALSE`,
        [req.params.id, sec, casNorm]
      );
      if (result.rowCount === 0) {
        return res.status(403).json({ error: 'Este registro ya fue confirmado y bloqueado o no pertenece a tu sección.' });
      }
      return res.json({ ok: true });
    }

    const asistioBool = Boolean(asistio);
    await pool.query(
      `UPDATE simpatizantes
       SET
         asistio = $1::boolean,
         casilla_tipo = CASE
           WHEN $1::boolean = FALSE THEN NULL
           WHEN $2::varchar IS NOT NULL THEN $2::varchar
           ELSE casilla_tipo
         END
       WHERE id = $3`,
      [asistioBool, casNorm, req.params.id]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar asistencia.' });
  }
});

app.delete('/api/simpatizantes/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM auditoria_respuestas WHERE simpatizante_id = $1', [req.params.id]);
    await pool.query('DELETE FROM simpatizantes WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar simpatizante.' });
  }
});

app.post('/api/simpatizantes/importar', async (req, res) => {
  try {
    const registros = Array.isArray(req.body.registros) ? req.body.registros : [];
    let insertados = 0;
    for (const r of registros) {
      if (!r.nombre || !r.seccion) continue;
      await pool.query(
        'INSERT INTO simpatizantes (nombre, curp, clave_elector, telefono, seccion, localidad, referencia, asistio, es_externo, token_auditoria) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE, $9)',
        [
          normalizarTexto(r.nombre),
          normalizarCodigoINE(r.curp),
          normalizarCodigoINE(r.clave_elector),
          String(r.telefono || '').trim(),
          normalizarSeccion(r.seccion),
          normalizarTexto(r.localidad),
          normalizarTexto(r.referencia),
          Boolean(r.asistio),
          generarTokenSeguro()
        ]
      );
      insertados++;
    }
    res.json({ ok: true, mensaje: `Se importaron ${insertados} simpatizantes correctamente.` });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al importar simpatizantes desde Excel.' });
  }
});

// ==========================================
// PROMOTORES
// ==========================================
app.get('/api/promotores', async (_req, res) => {
  try {
    const result = await pool.query('SELECT * FROM promotores ORDER BY seccion ASC, nombre ASC');
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar promotores.' });
  }
});

app.post('/api/promotores', async (req, res) => {
  try {
    const { nombre, telefono, seccion, localidad, lat, lng, geo_precision } = req.body;
    if (tieneAcentos(nombre)) {
      return res.status(400).json({
        error: 'No se permiten acentos en nombres ni apellidos (igual que en la credencial INE).'
      });
    }

    const latNorm = normalizarCoordenada(lat, -90, 90);
    const lngNorm = normalizarCoordenada(lng, -180, 180);
    const precNorm = (latNorm !== null && lngNorm !== null) ? normalizarGeoPrecision(geo_precision) : '';

    await pool.query(
      'INSERT INTO promotores (nombre, telefono, seccion, localidad, lat, lng, geo_precision, token_auditoria) VALUES ($1, $2, $3, $4, $5::double precision, $6::double precision, $7, $8)',
      [
        normalizarTexto(nombre),
        String(telefono || '').trim(),
        normalizarSeccion(seccion),
        normalizarTexto(localidad),
        latNorm,
        lngNorm,
        precNorm,
        generarTokenSeguro()
      ]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar promotor.' });
  }
});

app.patch('/api/promotores/:id/editar', async (req, res) => {
  try {
    const { nombre, telefono, seccion, localidad, lat, lng, geo_precision } = req.body;
    if (tieneAcentos(nombre)) {
      return res.status(400).json({
        error: 'No se permiten acentos en nombres ni apellidos (igual que en la credencial INE).'
      });
    }

    const latNorm = normalizarCoordenada(lat, -90, 90);
    const lngNorm = normalizarCoordenada(lng, -180, 180);
    const precNorm = (latNorm !== null && lngNorm !== null) ? normalizarGeoPrecision(geo_precision) : '';

    await pool.query(
      'UPDATE promotores SET nombre = $1, telefono = $2, seccion = $3, localidad = $4, lat = $5::double precision, lng = $6::double precision, geo_precision = $7 WHERE id = $8',
      [
        normalizarTexto(nombre),
        String(telefono || '').trim(),
        normalizarSeccion(seccion),
        normalizarTexto(localidad),
        latNorm,
        lngNorm,
        precNorm,
        req.params.id
      ]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al editar promotor.' });
  }
});

app.delete('/api/promotores/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM promotores WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar promotor.' });
  }
});

app.post('/api/promotores/importar', async (req, res) => {
  try {
    const registros = Array.isArray(req.body.registros) ? req.body.registros : [];
    let insertados = 0;
    for (const r of registros) {
      if (!r.nombre || !r.seccion) continue;
      await pool.query(
        'INSERT INTO promotores (nombre, telefono, seccion, localidad, token_auditoria) VALUES ($1, $2, $3, $4, $5)',
        [
          normalizarTexto(r.nombre),
          String(r.telefono || '').trim(),
          normalizarSeccion(r.seccion),
          normalizarTexto(r.localidad),
          generarTokenSeguro()
        ]
      );
      insertados++;
    }
    res.json({ ok: true, mensaje: `Se importaron ${insertados} promotores correctamente.` });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al importar promotores desde Excel.' });
  }
});

// ==========================================
// CONFIGURACIÓN TERRITORIAL DE ZONAS Y RUTAS (CON BLOQUEO ANTI-DUPLICADOS)
// ==========================================
app.get('/api/zonas-config', async (_req, res) => {
  try {
    const result = await pool.query('SELECT * FROM configuracion_zonas ORDER BY zona ASC');
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar la configuración de zonas.' });
  }
});

app.post('/api/zonas-config', async (req, res) => {
  try {
    const zonaNum = Number(req.body.zona);
    if (!zonaNum || zonaNum < 1 || zonaNum > 20) {
      return res.status(400).json({ error: 'Selecciona una zona válida (1 a 20).' });
    }

    const detalleCrudo = Array.isArray(req.body.detalle_rutas) ? req.body.detalle_rutas : [];
    const detalleLimpio = detalleCrudo
      .map(item => {
        const rNum = Number(item.ruta);
        if (!rNum || rNum < 1 || rNum > 37) return null;
        const secs = Array.isArray(item.secciones)
          ? Array.from(new Set(item.secciones.map(normalizarSeccion).filter(Boolean))).sort()
          : [];
        return { ruta: rNum, secciones: secs };
      })
      .filter(Boolean)
      .sort((a, b) => a.ruta - b.ruta);

    if (detalleLimpio.length === 0) {
      return res.status(400).json({ error: 'Agrega al menos una ruta a esta zona.' });
    }

    const rutaSinSecciones = detalleLimpio.find(item => item.secciones.length === 0);
    if (rutaSinSecciones) {
      return res.status(400).json({
        error: `Asigna al menos una sección electoral a la Ruta ${rutaSinSecciones.ruta}.`
      });
    }

    const otrasZonasRes = await pool.query(
      'SELECT zona, rutas, secciones, detalle_rutas FROM configuracion_zonas WHERE zona <> $1',
      [zonaNum]
    );

    const rutasOtrasZonas = new Map();
    const seccionesOtrasZonas = new Map();
    otrasZonasRes.rows.forEach(row => {
      parsearDetalleRutasFila(row).forEach(item => {
        rutasOtrasZonas.set(item.ruta, row.zona);
        item.secciones.forEach(sec => {
          seccionesOtrasZonas.set(sec, `Zona ${row.zona} · Ruta ${item.ruta}`);
        });
      });
    });

    const rutasLocales = new Set();
    const seccionesLocales = new Map();

    for (const item of detalleLimpio) {
      if (rutasOtrasZonas.has(item.ruta)) {
        return res.status(400).json({
          error: `La Ruta ${item.ruta} ya está asignada a la Zona ${rutasOtrasZonas.get(item.ruta)} y no se puede volver a asignar.`
        });
      }
      if (rutasLocales.has(item.ruta)) {
        return res.status(400).json({
          error: `La Ruta ${item.ruta} está duplicada dentro de esta zona.`
        });
      }
      rutasLocales.add(item.ruta);

      for (const sec of item.secciones) {
        if (seccionesOtrasZonas.has(sec)) {
          return res.status(400).json({
            error: `La sección ${sec} ya está asignada a ${seccionesOtrasZonas.get(sec)} y no se puede volver a asignar.`
          });
        }
        if (seccionesLocales.has(sec)) {
          return res.status(400).json({
            error: `La sección ${sec} ya fue asignada a la Ruta ${seccionesLocales.get(sec)} de esta misma zona.`
          });
        }
        seccionesLocales.set(sec, item.ruta);
      }
    }

    const rutasArr = detalleLimpio.map(item => item.ruta);
    const seccionesArr = Array.from(
      new Set(detalleLimpio.flatMap(item => item.secciones))
    ).sort();

    await pool.query(
      `INSERT INTO configuracion_zonas (zona, rutas, secciones, detalle_rutas, actualizado_en)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (zona)
       DO UPDATE SET
         rutas = EXCLUDED.rutas,
         secciones = EXCLUDED.secciones,
         detalle_rutas = EXCLUDED.detalle_rutas,
         actualizado_en = NOW()`,
      [zonaNum, rutasArr.join(', '), seccionesArr.join(', '), JSON.stringify(detalleLimpio)]
    );

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar la configuración de la zona.' });
  }
});

app.delete('/api/zonas-config/:zona', async (req, res) => {
  try {
    await pool.query('DELETE FROM configuracion_zonas WHERE zona = $1', [Number(req.params.zona)]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar la configuración de la zona.' });
  }
});

// ==========================================
// ESTRUCTURA PRINCIPAL (SINCRONIZADA AUTOMÁTICAMENTE CON SIMPATIZANTES)
// ==========================================
app.get('/api/estructura', async (_req, res) => {
  try {
    await asegurarTokensAuditoria();
    const result = await pool.query(`
      SELECT * FROM estructura
      ORDER BY
        CASE rol
          WHEN 'Coordinador Regional' THEN 1
          WHEN 'Coordinador de Zona' THEN 2
          WHEN 'Coordinador de Ruta' THEN 3
          ELSE 4
        END ASC,
        zona ASC,
        ruta ASC NULLS FIRST,
        id ASC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar estructura.' });
  }
});

app.post('/api/estructura', async (req, res) => {
  try {
    const {
      rol,
      zona,
      zonas,
      ruta,
      secciones,
      seccion_ine,
      curp,
      clave_elector,
      apellido_paterno,
      apellido_materno,
      nombres,
      fecha_nacimiento,
      telefono,
      correo,
      localidad,
      municipio,
      codigo_postal,
      lat,
      lng,
      geo_precision
    } = req.body;

    if (tieneAcentos(apellido_paterno) || tieneAcentos(apellido_materno) || tieneAcentos(nombres)) {
      return res.status(400).json({
        error: 'No se permiten acentos en nombres ni apellidos (igual que en la credencial INE).'
      });
    }

    const apPaterno = normalizarTexto(apellido_paterno);
    const apMaterno = normalizarTexto(apellido_materno);
    const apellidosComp = `${apPaterno} ${apMaterno}`.trim();
    const nombresNorm = normalizarTexto(nombres);

    const zonasArr = normalizarListaZonas(zonas, zona);
    const zonaPrincipal = zonasArr[0] || Number(zona) || 1;
    const zonasTexto = rol === 'Coordinador Regional' ? zonasArr.join(', ') : String(zonaPrincipal);
    const rutaFinal = (rol === 'Coordinador Regional' || rol === 'Coordinador de Zona' || !ruta)
      ? null
      : Number(ruta);

    const seccionesArr = Array.isArray(secciones)
      ? Array.from(new Set(secciones.map(normalizarSeccion).filter(Boolean))).sort()
      : Array.from(new Set(String(secciones || '').split(',').map(normalizarSeccion).filter(Boolean))).sort();
    const seccionesTexto = seccionesArr.join(', ');

    const existentesRes = await pool.query('SELECT id, rol, zona, zonas, ruta, seccion FROM estructura');
    const errorDup = validarDisponibilidadEstructuraEnLista(existentesRes.rows, {
      idExcluir: null,
      rol,
      zonaPrincipal,
      zonasArr,
      rutaFinal,
      seccionesArr
    });
    if (errorDup) {
      return res.status(400).json({ error: errorDup });
    }

    const latNorm = normalizarCoordenada(lat, -90, 90);
    const lngNorm = normalizarCoordenada(lng, -180, 180);
    const precNorm = (latNorm !== null && lngNorm !== null) ? normalizarGeoPrecision(geo_precision) : '';
    const tokenUbic = generarTokenSeguro();

    const inserted = await pool.query(
      `INSERT INTO estructura (
        rol, zona, zonas, ruta, seccion, seccion_ine, curp, clave_elector,
        apellido_paterno, apellido_materno, nombres, apellidos,
        fecha_nacimiento, telefono, correo, localidad, municipio, codigo_postal,
        lat, lng, geo_precision, token_ubicacion
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::double precision, $20::double precision, $21, $22)
      RETURNING *`,
      [
        rol,
        zonaPrincipal,
        zonasTexto,
        rutaFinal,
        seccionesTexto,
        normalizarSeccion(seccion_ine),
        normalizarCodigoINE(curp),
        normalizarCodigoINE(clave_elector),
        apPaterno,
        apMaterno,
        nombresNorm,
        apellidosComp,
        normalizarFechaNacimiento(fecha_nacimiento),
        String(telefono || '').trim(),
        normalizarCorreo(correo),
        normalizarTexto(localidad),
        normalizarTexto(municipio) || 'CUNDUACAN',
        normalizarCP(codigo_postal),
        latNorm,
        lngNorm,
        precNorm,
        tokenUbic
      ]
    );

    const row = inserted.rows[0];
    const folioGenerado = construirFolioEstructura(rol, row.id);
    const updated = await pool.query(
      'UPDATE estructura SET folio = $1 WHERE id = $2 RETURNING *',
      [folioGenerado, row.id]
    );

    const registroFinal = updated.rows[0];
    await sincronizarIntegranteEstructuraASimpatizantes(registroFinal);

    res.json({ ok: true, registro: registroFinal });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar en estructura.' });
  }
});

app.patch('/api/estructura/:id/editar', async (req, res) => {
  try {
    const {
      rol,
      zona,
      zonas,
      ruta,
      secciones,
      seccion_ine,
      curp,
      clave_elector,
      apellido_paterno,
      apellido_materno,
      nombres,
      fecha_nacimiento,
      telefono,
      correo,
      localidad,
      municipio,
      codigo_postal,
      lat,
      lng,
      geo_precision
    } = req.body;

    if (tieneAcentos(apellido_paterno) || tieneAcentos(apellido_materno) || tieneAcentos(nombres)) {
      return res.status(400).json({
        error: 'No se permiten acentos en nombres ni apellidos (igual que en la credencial INE).'
      });
    }

    const apPaterno = normalizarTexto(apellido_paterno);
    const apMaterno = normalizarTexto(apellido_materno);
    const apellidosComp = `${apPaterno} ${apMaterno}`.trim();
    const nombresNorm = normalizarTexto(nombres);

    const zonasArr = normalizarListaZonas(zonas, zona);
    const zonaPrincipal = zonasArr[0] || Number(zona) || 1;
    const zonasTexto = rol === 'Coordinador Regional' ? zonasArr.join(', ') : String(zonaPrincipal);
    const rutaFinal = (rol === 'Coordinador Regional' || rol === 'Coordinador de Zona' || !ruta)
      ? null
      : Number(ruta);

    const seccionesArr = Array.isArray(secciones)
      ? Array.from(new Set(secciones.map(normalizarSeccion).filter(Boolean))).sort()
      : Array.from(new Set(String(secciones || '').split(',').map(normalizarSeccion).filter(Boolean))).sort();
    const seccionesTexto = seccionesArr.join(', ');

    const existentesRes = await pool.query('SELECT id, rol, zona, zonas, ruta, seccion FROM estructura');
    const errorDup = validarDisponibilidadEstructuraEnLista(existentesRes.rows, {
      idExcluir: req.params.id,
      rol,
      zonaPrincipal,
      zonasArr,
      rutaFinal,
      seccionesArr
    });
    if (errorDup) {
      return res.status(400).json({ error: errorDup });
    }

    const folioActualizado = construirFolioEstructura(rol, req.params.id);
    const latNorm = normalizarCoordenada(lat, -90, 90);
    const lngNorm = normalizarCoordenada(lng, -180, 180);
    const precNorm = (latNorm !== null && lngNorm !== null) ? normalizarGeoPrecision(geo_precision) : '';

    const updated = await pool.query(
      `UPDATE estructura SET
        folio = $1,
        rol = $2,
        zona = $3,
        zonas = $4,
        ruta = $5,
        seccion = $6,
        seccion_ine = $7,
        curp = $8,
        clave_elector = $9,
        apellido_paterno = $10,
        apellido_materno = $11,
        nombres = $12,
        apellidos = $13,
        fecha_nacimiento = $14,
        telefono = $15,
        correo = $16,
        localidad = $17,
        municipio = $18,
        codigo_postal = $19,
        lat = $20::double precision,
        lng = $21::double precision,
        geo_precision = $22
      WHERE id = $23
      RETURNING *`,
      [
        folioActualizado,
        rol,
        zonaPrincipal,
        zonasTexto,
        rutaFinal,
        seccionesTexto,
        normalizarSeccion(seccion_ine),
        normalizarCodigoINE(curp),
        normalizarCodigoINE(clave_elector),
        apPaterno,
        apMaterno,
        nombresNorm,
        apellidosComp,
        normalizarFechaNacimiento(fecha_nacimiento),
        String(telefono || '').trim(),
        normalizarCorreo(correo),
        normalizarTexto(localidad),
        normalizarTexto(municipio) || 'CUNDUACAN',
        normalizarCP(codigo_postal),
        latNorm,
        lngNorm,
        precNorm,
        req.params.id
      ]
    );

    const registroFinal = updated.rows[0];
    if (registroFinal) {
      await sincronizarIntegranteEstructuraASimpatizantes(registroFinal);
    }

    res.json({ ok: true, registro: registroFinal });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al editar estructura.' });
  }
});

app.post('/api/estructura/importar', async (req, res) => {
  try {
    const registros = Array.isArray(req.body.registros) ? req.body.registros : [];
    const existentesRes = await pool.query('SELECT id, rol, zona, zonas, ruta, seccion FROM estructura');
    const acumulados = [...existentesRes.rows];
    let insertados = 0;
    let omitidosDuplicados = 0;

    for (const r of registros) {
      const nombresNorm = normalizarTexto(r.nombres);
      const apPaterno = normalizarTexto(r.apellido_paterno);
      const apMaterno = normalizarTexto(r.apellido_materno);
      const apellidosNorm = normalizarTexto(r.apellidos) || `${apPaterno} ${apMaterno}`.trim();
      const rolFinal = String(r.rol || '').trim() || 'Jefe de Sección';
      const zonasArr = normalizarListaZonas(r.zonas, r.zona);
      const zonaNum = zonasArr[0] || 0;

      if (!zonaNum || !nombresNorm || !apellidosNorm) continue;

      const zonasTexto = rolFinal === 'Coordinador Regional' ? zonasArr.join(', ') : String(zonaNum);
      const rutaNum = (rolFinal === 'Coordinador Regional' || rolFinal === 'Coordinador de Zona' || !r.ruta)
        ? null
        : Number(r.ruta);
      const seccionesArr = Array.from(
        new Set(String(r.secciones || '').split(',').map(normalizarSeccion).filter(Boolean))
      ).sort();
      const seccionesTexto = seccionesArr.join(', ');

      const errorDup = validarDisponibilidadEstructuraEnLista(acumulados, {
        idExcluir: null,
        rol: rolFinal,
        zonaPrincipal: zonaNum,
        zonasArr,
        rutaFinal: rutaNum,
        seccionesArr
      });

      if (errorDup) {
        omitidosDuplicados++;
        continue;
      }

      const ins = await pool.query(
        `INSERT INTO estructura (
          rol, zona, zonas, ruta, seccion, seccion_ine, curp, clave_elector,
          apellido_paterno, apellido_materno, nombres, apellidos,
          fecha_nacimiento, telefono, correo, localidad, municipio, codigo_postal, token_ubicacion
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
        RETURNING *`,
        [
          rolFinal,
          zonaNum,
          zonasTexto,
          rutaNum,
          seccionesTexto,
          normalizarSeccion(r.seccion_ine),
          normalizarCodigoINE(r.curp),
          normalizarCodigoINE(r.clave_elector),
          apPaterno,
          apMaterno,
          nombresNorm,
          apellidosNorm,
          normalizarFechaNacimiento(r.fecha_nacimiento),
          String(r.telefono || '').trim(),
          normalizarCorreo(r.correo),
          normalizarTexto(r.localidad),
          normalizarTexto(r.municipio) || 'CUNDUACAN',
          normalizarCP(r.codigo_postal),
          generarTokenSeguro()
        ]
      );
      const row = ins.rows[0];
      const updated = await pool.query(
        'UPDATE estructura SET folio = $1 WHERE id = $2 RETURNING *',
        [construirFolioEstructura(rolFinal, row.id), row.id]
      );

      await sincronizarIntegranteEstructuraASimpatizantes(updated.rows[0]);

      acumulados.push({
        id: row.id,
        rol: rolFinal,
        zona: zonaNum,
        zonas: zonasTexto,
        ruta: rutaNum,
        seccion: seccionesTexto
      });
      insertados++;
    }

    const extraMsg = omitidosDuplicados > 0
      ? ` (${omitidosDuplicados} omitidos por estar ya asignados)`
      : '';
    res.json({ ok: true, mensaje: `Se importaron ${insertados} integrantes a la estructura y a simpatizantes.${extraMsg}` });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al importar estructura desde Excel.' });
  }
});

app.delete('/api/estructura/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM simpatizantes WHERE estructura_id = $1', [req.params.id]);
    await pool.query('DELETE FROM estructura WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar de estructura.' });
  }
});

// ==========================================
// JORNADA ELECTORAL: CASILLAS, INCIDENCIAS Y CÓMPUTO DE ACTAS (CON EVIDENCIA FOTOGRÁFICA)
// ==========================================
app.get('/api/jornada/casillas', async (_req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM jornada_casillas ORDER BY seccion ASC, tipo ASC, id ASC'
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Error GET /api/jornada/casillas:', err);
    res.status(500).json({ error: 'Error al consultar casillas de la jornada.' });
  }
});

app.post('/api/jornada/casillas', async (req, res) => {
  try {
    const seccion = normalizarSeccion(req.body.seccion);
    const tipo = normalizarCasillaTipo(req.body.tipo || 'B1');
    const ubicacion = normalizarTexto(req.body.ubicacion || '');
    const lista_nominal = Math.max(0, Number(req.body.lista_nominal) || 0);
    const folio_boletas_apertura = normalizarTexto(req.body.folio_boletas_apertura || '').slice(0, 160);
    const tieneActasValor = req.body.actas_entregadas !== undefined &&
      req.body.actas_entregadas !== null &&
      String(req.body.actas_entregadas).trim() !== '';
    const actas_entregadas = tieneActasValor ? Math.max(0, Number(req.body.actas_entregadas) || 0) : 0;

    const folio_sobrantes_inicio = normalizarTexto(req.body.folio_sobrantes_inicio || '').slice(0, 60);
    const folio_sobrantes_fin = normalizarTexto(req.body.folio_sobrantes_fin || '').slice(0, 60);
    const tieneSobrantesValor = req.body.boletas_sobrantes_cierre !== undefined &&
      req.body.boletas_sobrantes_cierre !== null &&
      String(req.body.boletas_sobrantes_cierre).trim() !== '';
    const boletas_sobrantes_cierre = tieneSobrantesValor ? Math.max(0, Number(req.body.boletas_sobrantes_cierre) || 0) : 0;

    let tieneChecklistValor = false;
    let checklist_cierre = '{}';
    if (req.body.checklist_cierre !== undefined && req.body.checklist_cierre !== null) {
      if (typeof req.body.checklist_cierre === 'string') {
        const trimmed = req.body.checklist_cierre.trim();
        if (trimmed) {
          checklist_cierre = trimmed;
          tieneChecklistValor = true;
        }
      } else if (typeof req.body.checklist_cierre === 'object') {
        checklist_cierre = JSON.stringify(req.body.checklist_cierre);
        tieneChecklistValor = true;
      }
    }

    const rc_nombre = normalizarTexto(req.body.rc_nombre || '');
    const rg_nombre = normalizarTexto(req.body.rg_nombre || '');
    const estado = ['PENDIENTE', 'INSTALADA', 'CERRADA'].includes(normalizarTexto(req.body.estado))
      ? normalizarTexto(req.body.estado)
      : 'PENDIENTE';
    const hora_instalacion = String(req.body.hora_instalacion || '').trim();
    const hora_cierre = String(req.body.hora_cierre || '').trim();
    const observaciones = String(req.body.observaciones || '').trim();
    const evidencia_foto = normalizarEvidenciaFoto(req.body.evidencia_foto || '');
    const evidencia_nombre = String(req.body.evidencia_nombre || '').trim().slice(0, 150);
    const evidencia_cancelacion_foto = normalizarEvidenciaFoto(req.body.evidencia_cancelacion_foto || '');
    const evidencia_cancelacion_nombre = String(req.body.evidencia_cancelacion_nombre || '').trim().slice(0, 150);

    if (!seccion || !SECCIONES_CUNDUACAN.has(seccion)) {
      return res.status(400).json({ error: 'Indica una sección electoral válida de Cunduacán.' });
    }

    const result = await pool.query(
      `INSERT INTO jornada_casillas
        (seccion, tipo, ubicacion, lista_nominal, folio_boletas_apertura, actas_entregadas,
         folio_sobrantes_inicio, folio_sobrantes_fin, boletas_sobrantes_cierre, checklist_cierre,
         rc_nombre, rg_nombre, estado, hora_instalacion, hora_cierre, observaciones,
         evidencia_foto, evidencia_nombre, evidencia_cancelacion_foto, evidencia_cancelacion_nombre, actualizado_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, CURRENT_TIMESTAMP)
       ON CONFLICT (seccion, tipo) DO UPDATE SET
         ubicacion = CASE WHEN EXCLUDED.ubicacion <> '' THEN EXCLUDED.ubicacion ELSE jornada_casillas.ubicacion END,
         lista_nominal = CASE WHEN EXCLUDED.lista_nominal > 0 THEN EXCLUDED.lista_nominal ELSE jornada_casillas.lista_nominal END,
         folio_boletas_apertura = CASE WHEN EXCLUDED.folio_boletas_apertura <> '' THEN EXCLUDED.folio_boletas_apertura ELSE jornada_casillas.folio_boletas_apertura END,
         actas_entregadas = CASE WHEN $21 = TRUE THEN EXCLUDED.actas_entregadas ELSE jornada_casillas.actas_entregadas END,
         folio_sobrantes_inicio = CASE WHEN EXCLUDED.folio_sobrantes_inicio <> '' THEN EXCLUDED.folio_sobrantes_inicio ELSE jornada_casillas.folio_sobrantes_inicio END,
         folio_sobrantes_fin = CASE WHEN EXCLUDED.folio_sobrantes_fin <> '' THEN EXCLUDED.folio_sobrantes_fin ELSE jornada_casillas.folio_sobrantes_fin END,
         boletas_sobrantes_cierre = CASE WHEN $22 = TRUE THEN EXCLUDED.boletas_sobrantes_cierre ELSE jornada_casillas.boletas_sobrantes_cierre END,
         checklist_cierre = CASE WHEN $23 = TRUE THEN EXCLUDED.checklist_cierre ELSE jornada_casillas.checklist_cierre END,
         rc_nombre = CASE WHEN EXCLUDED.rc_nombre <> '' THEN EXCLUDED.rc_nombre ELSE jornada_casillas.rc_nombre END,
         rg_nombre = CASE WHEN EXCLUDED.rg_nombre <> '' THEN EXCLUDED.rg_nombre ELSE jornada_casillas.rg_nombre END,
         estado = EXCLUDED.estado,
         hora_instalacion = CASE WHEN EXCLUDED.hora_instalacion <> '' THEN EXCLUDED.hora_instalacion ELSE jornada_casillas.hora_instalacion END,
         hora_cierre = CASE WHEN EXCLUDED.hora_cierre <> '' THEN EXCLUDED.hora_cierre ELSE jornada_casillas.hora_cierre END,
         observaciones = CASE WHEN EXCLUDED.observaciones <> '' THEN EXCLUDED.observaciones ELSE jornada_casillas.observaciones END,
         evidencia_foto = CASE WHEN EXCLUDED.evidencia_foto <> '' THEN EXCLUDED.evidencia_foto ELSE jornada_casillas.evidencia_foto END,
         evidencia_nombre = CASE WHEN EXCLUDED.evidencia_foto <> '' THEN EXCLUDED.evidencia_nombre ELSE jornada_casillas.evidencia_nombre END,
         evidencia_cancelacion_foto = CASE WHEN EXCLUDED.evidencia_cancelacion_foto <> '' THEN EXCLUDED.evidencia_cancelacion_foto ELSE jornada_casillas.evidencia_cancelacion_foto END,
         evidencia_cancelacion_nombre = CASE WHEN EXCLUDED.evidencia_cancelacion_foto <> '' THEN EXCLUDED.evidencia_cancelacion_nombre ELSE jornada_casillas.evidencia_cancelacion_nombre END,
         actualizado_en = CURRENT_TIMESTAMP
       RETURNING *`,
      [
        seccion,
        tipo,
        ubicacion,
        lista_nominal,
        folio_boletas_apertura,
        actas_entregadas,
        folio_sobrantes_inicio,
        folio_sobrantes_fin,
        boletas_sobrantes_cierre,
        checklist_cierre,
        rc_nombre,
        rg_nombre,
        estado,
        hora_instalacion,
        hora_cierre,
        observaciones,
        evidencia_foto,
        evidencia_nombre,
        evidencia_cancelacion_foto,
        evidencia_cancelacion_nombre,
        tieneActasValor,
        tieneSobrantesValor,
        tieneChecklistValor
      ]
    );

    res.status(201).json({ ok: true, registro: result.rows[0] });
  } catch (err) {
    console.error('Error POST /api/jornada/casillas:', err);
    res.status(500).json({ error: 'No se pudo guardar la casilla.' });
  }
});

app.patch('/api/jornada/casillas/:id/estado', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const estado = normalizarTexto(req.body.estado);
    if (!['PENDIENTE', 'INSTALADA', 'CERRADA'].includes(estado)) {
      return res.status(400).json({ error: 'Estado de casilla no válido.' });
    }

    const horaActual = new Date().toLocaleTimeString('es-MX', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });

    const horaInst = String(req.body.hora_instalacion || '').trim() || (estado === 'INSTALADA' ? horaActual : '');
    const horaCie = String(req.body.hora_cierre || '').trim() || (estado === 'CERRADA' ? horaActual : '');
    const folioBoletas = normalizarTexto(req.body.folio_boletas_apertura || '').slice(0, 160);
    const tieneActasValor = req.body.actas_entregadas !== undefined &&
      req.body.actas_entregadas !== null &&
      String(req.body.actas_entregadas).trim() !== '';
    const actasEntregadas = tieneActasValor ? Math.max(0, Number(req.body.actas_entregadas) || 0) : 0;

    const result = await pool.query(
      `UPDATE jornada_casillas SET
         estado = $1,
         hora_instalacion = CASE WHEN $2 <> '' THEN $2 ELSE hora_instalacion END,
         hora_cierre = CASE WHEN $3 <> '' THEN $3 ELSE hora_cierre END,
         folio_boletas_apertura = CASE WHEN $4 <> '' THEN $4 ELSE folio_boletas_apertura END,
         actas_entregadas = CASE WHEN $5 = TRUE THEN $6 ELSE actas_entregadas END,
         actualizado_en = CURRENT_TIMESTAMP
       WHERE id = $7
       RETURNING *`,
      [estado, horaInst, horaCie, folioBoletas, tieneActasValor, actasEntregadas, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Casilla no encontrada.' });
    }
    res.json({ ok: true, registro: result.rows[0] });
  } catch (err) {
    console.error('Error PATCH /api/jornada/casillas/:id/estado:', err);
    res.status(500).json({ error: 'No se pudo actualizar el estado de la casilla.' });
  }
});

app.delete('/api/jornada/casillas/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rolSolicitante = String(
      (req.body && req.body.rol) || req.query.rol || req.headers['x-user-rol'] || ''
    ).trim().toLowerCase();

    if (rolSolicitante !== 'admin') {
      return res.status(403).json({
        error: 'Solo el super usuario (admin) puede eliminar casillas registradas o instaladas.'
      });
    }

    const result = await pool.query(
      'DELETE FROM jornada_casillas WHERE id = $1 RETURNING id, seccion, tipo, estado',
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Casilla no encontrada.' });
    }

    res.json({ ok: true, eliminada: result.rows[0] });
  } catch (err) {
    console.error('Error DELETE /api/jornada/casillas/:id:', err);
    res.status(500).json({ error: 'No se pudo eliminar la casilla.' });
  }
});

app.get('/api/jornada/incidencias', async (_req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM jornada_incidencias ORDER BY creado_en DESC, id DESC'
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Error GET /api/jornada/incidencias:', err);
    res.status(500).json({ error: 'Error al consultar incidencias.' });
  }
});

app.post('/api/jornada/incidencias', async (req, res) => {
  try {
    const seccion = normalizarSeccion(req.body.seccion);
    const casilla_tipo = normalizarCasillaTipo(req.body.casilla_tipo || 'B1');
    const tipo = normalizarTexto(req.body.tipo || 'OTRA INCIDENCIA') || 'OTRA INCIDENCIA';
    const gravedad = ['BAJA', 'MEDIA', 'ALTA'].includes(normalizarTexto(req.body.gravedad))
      ? normalizarTexto(req.body.gravedad)
      : 'MEDIA';
    const descripcion = String(req.body.descripcion || '').trim();
    const escrito_protesta = Boolean(req.body.escrito_protesta);
    const estado = ['ABIERTA', 'EN_ATENCION', 'RESUELTA'].includes(normalizarTexto(req.body.estado))
      ? normalizarTexto(req.body.estado)
      : 'ABIERTA';
    const reportado_por = String(req.body.reportado_por || '').trim();
    const evidencia_foto = normalizarEvidenciaFoto(req.body.evidencia_foto || '');
    const evidencia_nombre = String(req.body.evidencia_nombre || '').trim().slice(0, 150);

    if (!seccion || !SECCIONES_CUNDUACAN.has(seccion) || !descripcion) {
      return res.status(400).json({ error: 'Indica una sección válida de Cunduacán y la descripción de la incidencia.' });
    }

    const result = await pool.query(
      `INSERT INTO jornada_incidencias
        (seccion, casilla_tipo, tipo, gravedad, descripcion, escrito_protesta, estado, reportado_por, evidencia_foto, evidencia_nombre)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [seccion, casilla_tipo, tipo, gravedad, descripcion, escrito_protesta, estado, reportado_por, evidencia_foto, evidencia_nombre]
    );

    res.status(201).json({ ok: true, registro: result.rows[0] });
  } catch (err) {
    console.error('Error POST /api/jornada/incidencias:', err);
    res.status(500).json({ error: 'No se pudo registrar la incidencia.' });
  }
});

app.patch('/api/jornada/incidencias/:id/estado', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const estado = normalizarTexto(req.body.estado);
    if (!['ABIERTA', 'EN_ATENCION', 'RESUELTA'].includes(estado)) {
      return res.status(400).json({ error: 'Estado de incidencia no válido.' });
    }

    const result = await pool.query(
      'UPDATE jornada_incidencias SET estado = $1 WHERE id = $2 RETURNING *',
      [estado, id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Incidencia no encontrada.' });
    }
    res.json({ ok: true, registro: result.rows[0] });
  } catch (err) {
    console.error('Error PATCH /api/jornada/incidencias/:id/estado:', err);
    res.status(500).json({ error: 'No se pudo actualizar la incidencia.' });
  }
});

app.delete('/api/jornada/incidencias/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rolSolicitante = String(
      (req.body && req.body.rol) || req.query.rol || req.headers['x-user-rol'] || ''
    ).trim().toLowerCase();

    if (rolSolicitante !== 'admin') {
      return res.status(403).json({
        error: 'Solo el super usuario (admin) puede eliminar incidencias.'
      });
    }

    const result = await pool.query(
      'DELETE FROM jornada_incidencias WHERE id = $1 RETURNING id, seccion, casilla_tipo',
      [id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Incidencia no encontrada.' });
    }
    res.json({ ok: true, eliminada: result.rows[0] });
  } catch (err) {
    console.error('Error DELETE /api/jornada/incidencias/:id:', err);
    res.status(500).json({ error: 'No se pudo eliminar la incidencia.' });
  }
});

app.get('/api/jornada/actas', async (_req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM jornada_actas ORDER BY seccion ASC, casilla_tipo ASC, id ASC'
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Error GET /api/jornada/actas:', err);
    res.status(500).json({ error: 'Error al consultar actas de cómputo.' });
  }
});

app.post('/api/jornada/actas', async (req, res) => {
  try {
    const seccion = normalizarSeccion(req.body.seccion);
    const casilla_tipo = normalizarCasillaTipo(req.body.casilla_tipo || 'B1');
    const eleccion = normalizarTexto(req.body.eleccion || 'MUNICIPAL') || 'MUNICIPAL';
    const votos_propios = Math.max(0, Number(req.body.votos_propios) || 0);
    const votos_oponentes = Math.max(0, Number(req.body.votos_oponentes) || 0);
    const votos_nulos = Math.max(0, Number(req.body.votos_nulos) || 0);
    const boletas_sobrantes = Math.max(0, Number(req.body.boletas_sobrantes) || 0);
    const folio_acta = normalizarTexto(req.body.folio_acta || '');
    const validada = Boolean(req.body.validada);
    const capturado_por = String(req.body.capturado_por || '').trim();
    const evidencia_foto = normalizarEvidenciaFoto(req.body.evidencia_foto || '');
    const evidencia_nombre = String(req.body.evidencia_nombre || '').trim().slice(0, 150);

    if (!seccion || !SECCIONES_CUNDUACAN.has(seccion)) {
      return res.status(400).json({ error: 'Indica una sección electoral válida de Cunduacán.' });
    }

    const result = await pool.query(
      `INSERT INTO jornada_actas
        (seccion, casilla_tipo, eleccion, votos_propios, votos_oponentes, votos_nulos, boletas_sobrantes, folio_acta, validada, capturado_por, evidencia_foto, evidencia_nombre, capturado_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, CURRENT_TIMESTAMP)
       ON CONFLICT (seccion, casilla_tipo, eleccion) DO UPDATE SET
         votos_propios = EXCLUDED.votos_propios,
         votos_oponentes = EXCLUDED.votos_oponentes,
         votos_nulos = EXCLUDED.votos_nulos,
         boletas_sobrantes = EXCLUDED.boletas_sobrantes,
         folio_acta = EXCLUDED.folio_acta,
         validada = EXCLUDED.validada,
         capturado_por = EXCLUDED.capturado_por,
         evidencia_foto = CASE WHEN EXCLUDED.evidencia_foto <> '' THEN EXCLUDED.evidencia_foto ELSE jornada_actas.evidencia_foto END,
         evidencia_nombre = CASE WHEN EXCLUDED.evidencia_foto <> '' THEN EXCLUDED.evidencia_nombre ELSE jornada_actas.evidencia_nombre END,
         capturado_en = CURRENT_TIMESTAMP
       RETURNING *`,
      [seccion, casilla_tipo, eleccion, votos_propios, votos_oponentes, votos_nulos, boletas_sobrantes, folio_acta, validada, capturado_por, evidencia_foto, evidencia_nombre]
    );

    res.status(201).json({ ok: true, registro: result.rows[0] });
  } catch (err) {
    console.error('Error POST /api/jornada/actas:', err);
    res.status(500).json({ error: 'No se pudo guardar el acta de cómputo.' });
  }
});

app.patch('/api/jornada/actas/:id/validar', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const validada = Boolean(req.body.validada);
    const result = await pool.query(
      'UPDATE jornada_actas SET validada = $1 WHERE id = $2 RETURNING *',
      [validada, id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Acta no encontrada.' });
    }
    res.json({ ok: true, registro: result.rows[0] });
  } catch (err) {
    console.error('Error PATCH /api/jornada/actas/:id/validar:', err);
    res.status(500).json({ error: 'No se pudo actualizar la validación del acta.' });
  }
});

app.delete('/api/jornada/actas/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rolSolicitante = String(
      (req.body && req.body.rol) || req.query.rol || req.headers['x-user-rol'] || ''
    ).trim().toLowerCase();

    if (rolSolicitante !== 'admin') {
      return res.status(403).json({
        error: 'Solo el super usuario (admin) puede eliminar actas de cómputo.'
      });
    }

    const result = await pool.query(
      'DELETE FROM jornada_actas WHERE id = $1 RETURNING id, seccion, casilla_tipo, eleccion',
      [id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Acta no encontrada.' });
    }
    res.json({ ok: true, eliminada: result.rows[0] });
  } catch (err) {
    console.error('Error DELETE /api/jornada/actas/:id:', err);
    res.status(500).json({ error: 'No se pudo eliminar el acta.' });
  }
});

// Ruta fallback compatible con Express 4 y 5
app.use((_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

inicializarBD()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Servidor corriendo en puerto ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Error al inicializar la base de datos:', err);
    process.exit(1);
  });