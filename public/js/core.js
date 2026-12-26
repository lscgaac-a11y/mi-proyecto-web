// ==========================================
// CATÁLOGO OFICIAL DE 60 SECCIONES DE CUNDUACÁN Y ESTADO COMPARTIDO
// ==========================================
const SECCIONES_CUNDUACAN = [
  ...Array.from({ length: 59 }, (_, i) => String(609 + i).padStart(4, '0')).filter(s => s !== '0654'),
  '1202',
  '1203'
];

const RUTAS_CUNDUACAN = Array.from({ length: 37 }, (_, i) => i + 1);

const META_SIMPATIZANTES_PROMOTOR = 15;
const REGISTROS_POR_PAGINA = 30;
const URL_SIGE8_INE = 'https://cartografia.ine.mx/sige8/mapas/mapas-digitales';

const REGEX_ACENTOS = /[áéíóúüÁÉÍÓÚÜàèìòùÀÈÌÒÙâêîôûÂÊÎÔÛäëïöüÄËÏÖÜ]/;

const DECLARACION_COMPROMISO_DEFAULT =
`Por medio de la presente cédula, manifiesto mi voluntad libre y consciente de integrarme como participante activo en las tareas de organización, promoción y movilización ciudadana dentro de Movimiento Ciudadano, bajo los siguientes compromisos:
- Conducirme con respeto, civilidad, honestidad y apego a los principios democráticos y documentos básicos de Movimiento Ciudadano.
- Participar de manera solidaria y responsable en las actividades territoriales, brigadas informativas y acciones de movilización asignadas en mi región, zona, ruta o sección.
- Fomentar el diálogo respetuoso con la ciudadanía, promoviendo propuestas constructivas y evitando cualquier forma de descalificación o violencia política.
- Resguardar con confidencialidad la información operativa y los datos personales a los que tenga acceso con motivo de mi participación.`;

const AVISO_PRIVACIDAD_DEFAULT =
`AVISO DE PRIVACIDAD: Los datos personales recabados en la presente cédula serán protegidos, incorporados y resguardados con estricta confidencialidad conforme a la legislación aplicable en materia de protección de datos personales, utilizándose exclusivamente para fines de organización interna, acreditación y coordinación territorial.`;

let usuarioActual = null;
let cacheAvances = [];
let cacheSimpatizantes = [];
let cachePromotores = [];
let cacheEstructura = [];
let cacheZonasConfig = [];
let cacheUsuarios = [];

let seccionesSeleccionadasEst = new Set();
let zonasRegionalSeleccionadasEst = new Set();

let mapaRutasConfig = new Map();
let rutaActivaConfig = null;

let promotoresExpandidos = new Set();
let destinoINEActual = null;
let guardandoEstructura = false;
let guardandoVotoExterno = false;
let snapshotEscaneoEstructura = null;

let chartDetalleSeccion = null;
let seccionDetalleActual = null;
let tipoGraficaSeccion = 'bar';

let cacheMiZona = null;
let cacheGeoJSONMapa = null;
let mapaLeafletMiZona = null;
let capaGeoJSONMiZona = null;
let capasPorSeccionMapa = new Map();
let seccionResaltadaMapa = null;

// ==========================================
// MODO SIN CONEXIÓN (SERVICE WORKER + INDEXEDDB + COLA OFFLINE)
// ==========================================
const DB_OFFLINE_NAME = 'territorial_cunduacan_db';
const DB_OFFLINE_VERSION = 1;
const STORE_COLA = 'cola_offline';
const STORE_CACHE = 'cache_datos';
const STORE_EVIDENCIAS = 'evidencias_fotos';

const CLAVE_COLA_OFFLINE = 'territorial_cola_offline_v1';
const CLAVE_CACHE_SIMP = 'territorial_cache_simpatizantes_v1';
const CLAVE_CACHE_PROM = 'territorial_cache_promotores_v1';

let _dbOfflinePromesa = null;
let _cacheColaOffline = [];
const _cacheDatosLocales = new Map();
let sincronizandoOffline = false;

function abrirBDIndexedDB() {
  if (_dbOfflinePromesa) return _dbOfflinePromesa;
  if (!('indexedDB' in window)) {
    _dbOfflinePromesa = Promise.resolve(null);
    return _dbOfflinePromesa;
  }

  _dbOfflinePromesa = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_OFFLINE_NAME, DB_OFFLINE_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_COLA)) {
          db.createObjectStore(STORE_COLA, { keyPath: 'uid' });
        }
        if (!db.objectStoreNames.contains(STORE_CACHE)) {
          db.createObjectStore(STORE_CACHE, { keyPath: 'clave' });
        }
        if (!db.objectStoreNames.contains(STORE_EVIDENCIAS)) {
          db.createObjectStore(STORE_EVIDENCIAS, { keyPath: 'slot' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        console.warn('No se pudo abrir IndexedDB, se usará respaldo en memoria.');
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });

  return _dbOfflinePromesa;
}

async function idbReemplazarCola(lista) {
  const db = await abrirBDIndexedDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_COLA, 'readwrite');
      const store = tx.objectStore(STORE_COLA);
      store.clear();
      (lista || []).forEach(item => store.put(item));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbGuardarCache(clave, datos) {
  const db = await abrirBDIndexedDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CACHE, 'readwrite');
      tx.objectStore(STORE_CACHE).put({
        clave,
        datos: Array.isArray(datos) ? datos : [],
        actualizado_en: new Date().toISOString()
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbLeerTodasCaches() {
  const db = await abrirBDIndexedDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CACHE, 'readonly');
      const req = tx.objectStore(STORE_CACHE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbLeerColaCompleta() {
  const db = await abrirBDIndexedDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_COLA, 'readonly');
      const req = tx.objectStore(STORE_COLA).getAll();
      req.onsuccess = () => {
        const arr = Array.isArray(req.result) ? req.result : [];
        arr.sort((a, b) => String(a.creado_en || '').localeCompare(String(b.creado_en || '')));
        resolve(arr);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbGuardarEvidenciaFoto(slot, payload) {
  const db = await abrirBDIndexedDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_EVIDENCIAS, 'readwrite');
      tx.objectStore(STORE_EVIDENCIAS).put({
        slot,
        ...payload
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbLeerEvidenciaFoto(slot) {
  const db = await abrirBDIndexedDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_EVIDENCIAS, 'readonly');
      const req = tx.objectStore(STORE_EVIDENCIAS).get(slot);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbEliminarEvidenciaFoto(slot) {
  const db = await abrirBDIndexedDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_EVIDENCIAS, 'readwrite');
      tx.objectStore(STORE_EVIDENCIAS).delete(slot);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function hidratarEstadoOfflineDesdeIndexedDB() {
  await abrirBDIndexedDB();
  const [colaIDB, cachesIDB] = await Promise.all([
    idbLeerColaCompleta(),
    idbLeerTodasCaches()
  ]);

  if (colaIDB.length > 0) {
    _cacheColaOffline = colaIDB;
  } else {
    try {
      const rawLegado = localStorage.getItem(CLAVE_COLA_OFFLINE);
      if (rawLegado) {
        const parsed = JSON.parse(rawLegado);
        if (Array.isArray(parsed) && parsed.length > 0) {
          _cacheColaOffline = parsed;
          await idbReemplazarCola(parsed);
          localStorage.removeItem(CLAVE_COLA_OFFLINE);
        }
      }
    } catch (_) {}
  }

  cachesIDB.forEach(entry => {
    if (entry && entry.clave) {
      _cacheDatosLocales.set(entry.clave, Array.isArray(entry.datos) ? entry.datos : []);
    }
  });

  [CLAVE_CACHE_SIMP, CLAVE_CACHE_PROM].forEach(claveLegada => {
    if (!_cacheDatosLocales.has(claveLegada)) {
      try {
        const raw = localStorage.getItem(claveLegada);
        if (raw) {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr)) {
            _cacheDatosLocales.set(claveLegada, arr);
            idbGuardarCache(claveLegada, arr);
            localStorage.removeItem(claveLegada);
          }
        }
      } catch (_) {}
    }
  });

  actualizarBannerOffline();
}

function registrarServiceWorkerOffline() {
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      reg.update().catch(() => {});
    } catch (err) {
      console.error('Error al registrar el Service Worker:', err);
    }
  });
}

function esErrorDeRed(err) {
  if (!navigator.onLine) return true;
  if (!err) return false;
  const msg = String(err.message || err || '').toLowerCase();
  return (
    err.name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed')
  );
}

function obtenerColaOffline() {
  return Array.isArray(_cacheColaOffline) ? _cacheColaOffline : [];
}

function guardarColaOffline(lista) {
  const normalizada = Array.isArray(lista) ? lista : [];
  _cacheColaOffline = normalizada;
  idbReemplazarCola(normalizada);
  actualizarBannerOffline();
}

function guardarCacheLocalDatos(clave, datos) {
  const lista = Array.isArray(datos) ? datos : [];
  _cacheDatosLocales.set(clave, lista);
  idbGuardarCache(clave, lista);
}

function leerCacheLocalDatos(clave) {
  const mem = _cacheDatosLocales.get(clave);
  return Array.isArray(mem) ? mem : [];
}

function encolarAccionOffline(accion) {
  const cola = obtenerColaOffline();
  const item = {
    uid: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    creado_en: new Date().toISOString(),
    ...accion
  };

  if (item.tipo === 'asistencia') {
    const idxExistente = cola.findIndex(
      x => x.tipo === 'asistencia' && String(x.simpatizanteId) === String(item.simpatizanteId)
    );
    if (idxExistente !== -1) {
      cola[idxExistente] = item;
      guardarColaOffline(cola);
      return item;
    }
  }

  cola.push(item);
  guardarColaOffline(cola);
  return item;
}

function asegurarBannerOffline() {
  const main = document.querySelector('.main-content');
  const topbar = document.querySelector('.topbar');
  if (!main || !topbar) return null;

  let banner = document.getElementById('barra-estado-offline');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'barra-estado-offline';
    banner.className = 'no-print oculto';
    banner.style.cssText = [
      'display:flex',
      'align-items:center',
      'justify-content:space-between',
      'flex-wrap:wrap',
      'gap:10px',
      'padding:10px 14px',
      'margin:0 0 14px 0',
      'border-radius:10px',
      'font-size:0.86rem',
      'font-weight:600',
      'border-left:4px solid #b45309',
      'background:#fef3c7',
      'color:#92400e',
      'box-shadow:0 2px 6px rgba(0,0,0,0.06)'
    ].join(';');
    topbar.insertAdjacentElement('afterend', banner);
  }
  return banner;
}

function actualizarBannerOffline() {
  const banner = asegurarBannerOffline();
  if (!banner) return;

  const cola = obtenerColaOffline();
  const totalPendientes = cola.length;
  const sinRed = !navigator.onLine;

  if (!sinRed && totalPendientes === 0 && !sincronizandoOffline) {
    banner.classList.add('oculto');
    banner.style.display = 'none';
    return;
  }

  banner.classList.remove('oculto');
  banner.style.display = 'flex';

  if (sincronizandoOffline) {
    banner.style.background = '#f3e8ff';
    banner.style.borderLeftColor = '#7e22ce';
    banner.style.color = '#581c87';
    banner.innerHTML = `
      <span>🔄 Sincronizando ${totalPendientes} registro(s) guardado(s) sin conexión...</span>
    `;
    return;
  }

  if (sinRed) {
    banner.style.background = '#fef3c7';
    banner.style.borderLeftColor = '#d97706';
    banner.style.color = '#92400e';
    banner.innerHTML = `
      <span>📡 Modo sin conexión activo · Los registros y fotos se guardan en IndexedDB${totalPendientes > 0 ? ` (${totalPendientes} pendiente${totalPendientes === 1 ? '' : 's'} de subir)` : ''}.</span>
    `;
    return;
  }

  banner.style.background = '#dcfce7';
  banner.style.borderLeftColor = '#15803d';
  banner.style.color = '#166534';
  banner.innerHTML = `
    <span>✅ Conexión restablecida · Tienes <strong>${totalPendientes}</strong> registro${totalPendientes === 1 ? '' : 's'} pendiente${totalPendientes === 1 ? '' : 's'} por subir al servidor.</span>
    <button type="button" class="btn btn-sm btn-verde" onclick="sincronizarColaOffline(true)">⬆️ Sincronizar ahora</button>
  `;
}

async function sincronizarColaOffline(mostrarAviso = false) {
  if (sincronizandoOffline) return;
  if (!navigator.onLine) {
    actualizarBannerOffline();
    if (mostrarAviso) {
      alert('Aún no hay conexión a internet. Los datos siguen seguros en este equipo.');
    }
    return;
  }

  const colaInicial = obtenerColaOffline();
  if (colaInicial.length === 0) {
    actualizarBannerOffline();
    return;
  }

  sincronizandoOffline = true;
  actualizarBannerOffline();

  const restantes = [];
  let sincronizadosOk = 0;
  let descartadosPorDuplicado = 0;

  for (let i = 0; i < colaInicial.length; i++) {
    const item = colaInicial[i];
    try {
      const res = await fetch(item.url, {
        method: item.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item.body)
      });

      if (res.ok) {
        sincronizadosOk++;
        continue;
      }

      if (res.status >= 400 && res.status < 500) {
        descartadosPorDuplicado++;
        continue;
      }

      restantes.push(item);
    } catch (err) {
      restantes.push(item, ...colaInicial.slice(i + 1));
      break;
    }
  }

  guardarColaOffline(restantes);
  sincronizandoOffline = false;
  actualizarBannerOffline();

  if (sincronizadosOk > 0 || descartadosPorDuplicado > 0) {
    if (typeof cargarSimpatizantes === 'function') await cargarSimpatizantes();
    if (typeof cargarPromotores === 'function') await cargarPromotores();
    if (typeof cargarJornadaElectoral === 'function') await cargarJornadaElectoral();
    if (esSuperUsuario() && typeof cargarAvances === 'function') await cargarAvances();
  }

  if (mostrarAviso && restantes.length === 0) {
    alert(
      `Sincronización completada: ${sincronizadosOk} registro(s) subidos correctamente` +
      (descartadosPorDuplicado > 0 ? ` (${descartadosPorDuplicado} ya estaban registrados en el servidor).` : '.')
    );
  }
}

function configurarListenersRedOffline() {
  window.addEventListener('online', () => {
    actualizarBannerOffline();
    sincronizarColaOffline(false);
  });
  window.addEventListener('offline', () => {
    actualizarBannerOffline();
  });
}

const estadoPaginacion = {
  avances: { pagina: 1, filtroHash: '' },
  avancePromotores: { pagina: 1, filtroHash: '' },
  simpatizantes: { pagina: 1, filtroHash: '' },
  paseLista: { pagina: 1, filtroHash: '' },
  promotores: { pagina: 1, filtroHash: '' },
  estructura: { pagina: 1, filtroHash: '' },
  usuarios: { pagina: 1, filtroHash: '' },
  auditoriaRespuestas: { pagina: 1, filtroHash: '' },
  auditoriaPromotores: { pagina: 1, filtroHash: '' }
};

function esSuperUsuario() {
  return usuarioActual && usuarioActual.rol === 'admin';
}

function esCapturista() {
  return usuarioActual && usuarioActual.rol === 'capturista';
}

function esPaseLista() {
  return usuarioActual && (usuarioActual.rol === 'pase_lista' || usuarioActual.rol === 'rc');
}

function esCoordZona() {
  return usuarioActual && usuarioActual.rol === 'coord_zona';
}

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

function mostrarEstadoINE(destino, mensaje, tipo = 'info') {
  const mapaCajas = {
    simpatizante: 'estado-ine-simpatizante',
    promotor: 'estado-ine-promotor',
    estructura: 'estado-ine-estructura',
    votoExterno: 'pl-ext-estado',
    mapaMiZona: 'cz-mapa-estado'
  };
  const caja = document.getElementById(mapaCajas[destino]);
  if (!caja) return;

  const estilos = {
    info: { texto: '#6a1b9a', borde: '#8e24aa', fondo: '#f3e5f5' },
    ok: { texto: '#15803d', borde: '#15803d', fondo: '#dcfce7' },
    alerta: { texto: '#b45309', borde: '#b45309', fondo: '#fef3c7' },
    error: { texto: '#b91c1c', borde: '#b91c1c', fondo: '#fee2e2' }
  };
  const st = estilos[tipo] || estilos.info;
  caja.style.color = st.texto;
  caja.style.borderLeftColor = st.borde;
  caja.style.background = st.fondo;
  caja.textContent = mensaje;
  caja.classList.remove('oculto');
}

function configurarBloqueoAcentosNombres() {
  const idsCamposNombre = [
    'pl-ext-nombre',
    'simp-nombre',
    'prom-nombre',
    'est-apellido-paterno',
    'est-apellido-materno',
    'est-nombres'
  ];

  idsCamposNombre.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;

    el.addEventListener('input', () => {
      if (tieneAcentos(el.value)) {
        const pos = el.selectionStart;
        el.value = quitarAcentosPreservandoEnie(el.value);
        if (typeof pos === 'number') {
          el.setSelectionRange(pos, pos);
        }
        if (id === 'pl-ext-nombre') {
          mostrarEstadoINE(
            'votoExterno',
            'Los acentos fueron removidos automáticamente (en la credencial INE los nombres y apellidos no llevan acento).',
            'alerta'
          );
        }
      }
    });
  });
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

function parsearZonasRegistro(reg) {
  if (!reg) return [];
  const arr = String(reg.zonas || '')
    .split(',')
    .map(z => Number(z.replace(/\D/g, '')))
    .filter(z => z >= 1 && z <= 20);
  if (arr.length > 0) {
    return Array.from(new Set(arr)).sort((a, b) => a - b);
  }
  const zUnica = Number(reg.zona);
  return zUnica >= 1 && zUnica <= 20 ? [zUnica] : [];
}

function parsearDetalleRutas(cfg) {
  if (!cfg) return [];
  try {
    const arr = JSON.parse(cfg.detalle_rutas || '[]');
    if (Array.isArray(arr) && arr.length > 0) {
      return arr
        .map(item => ({
          ruta: Number(item.ruta),
          secciones: Array.isArray(item.secciones)
            ? item.secciones.map(s => String(s).trim().padStart(4, '0')).filter(Boolean).sort()
            : []
        }))
        .filter(item => item.ruta >= 1 && item.ruta <= 37)
        .sort((a, b) => a.ruta - b.ruta);
    }
  } catch (_) {}

  const rutas = String(cfg.rutas || '').split(',').map(r => Number(r.trim())).filter(Boolean);
  const secciones = String(cfg.secciones || '').split(',').map(s => s.trim()).filter(Boolean);
  if (rutas.length === 1) {
    return [{ ruta: rutas[0], secciones }];
  }
  return rutas.map((r, idx) => ({
    ruta: r,
    secciones: idx === 0 ? secciones : []
  }));
}

// ==========================================
// TEXTOS EDITABLES Y CARGA .TXT PARA PDF ACTIVISMO
// ==========================================
function inicializarTextosCedulaPDF() {
  const txtDecl = document.getElementById('est-declaracion-txt');
  const txtPriv = document.getElementById('est-aviso-privacidad');
  if (!txtDecl || !txtPriv) return;

  txtDecl.value = localStorage.getItem('pdf_declaracion_compromiso') || DECLARACION_COMPROMISO_DEFAULT;
  txtPriv.value = localStorage.getItem('pdf_aviso_privacidad') || AVISO_PRIVACIDAD_DEFAULT;

  txtDecl.addEventListener('input', () => {
    localStorage.setItem('pdf_declaracion_compromiso', txtDecl.value);
  });
  txtPriv.addEventListener('input', () => {
    localStorage.setItem('pdf_aviso_privacidad', txtPriv.value);
  });
}

function cargarDeclaracionDesdeTXT(e) {
  const archivo = e.target.files && e.target.files[0];
  if (!archivo) return;

  const lector = new FileReader();
  lector.onload = (ev) => {
    const contenido = String(ev.target.result || '').trim();
    const txtDecl = document.getElementById('est-declaracion-txt');
    if (txtDecl && contenido) {
      txtDecl.value = contenido;
      localStorage.setItem('pdf_declaracion_compromiso', contenido);
      alert('Declaración de compromiso cargada correctamente desde el archivo .txt.');
    }
  };
  lector.readAsText(archivo, 'UTF-8');
  e.target.value = '';
}

// ==========================================
// GESTIÓN DE LOGO DEL PARTIDO PARA ENCABEZADO IZQUIERDO DE PDF
// ==========================================
function cargarImagenComoPNG(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          width: canvas.width,
          height: canvas.height
        });
      } catch (_) {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function obtenerLogosPDF() {
  const b64Par = localStorage.getItem('pdf_logo_partido');
  let partido = b64Par ? await cargarImagenComoPNG(b64Par) : null;
  if (!partido) {
    partido = (await cargarImagenComoPNG('./logo-partido.png')) ||
              (await cargarImagenComoPNG('./logo-partido.jpg'));
  }
  return { partido };
}

function calcularDimensionesLogo(logo, maxAncho, maxAlto) {
  if (!logo || !logo.width || !logo.height) return null;
  const ratio = logo.width / logo.height;
  let alto = maxAlto;
  let ancho = alto * ratio;
  if (ancho > maxAncho) {
    ancho = maxAncho;
    alto = ancho / ratio;
  }
  return { ancho, alto };
}

function subirLogoPDF(e, tipo) {
  const archivo = e.target.files && e.target.files[0];
  if (!archivo) return;

  const lector = new FileReader();
  lector.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const maxAncho = 500;
      let w = img.width;
      let h = img.height;
      if (w > maxAncho) {
        h = Math.round((h * maxAncho) / w);
        w = maxAncho;
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/png');
      localStorage.setItem(`pdf_logo_${tipo}`, dataUrl);
      actualizarVistaPreviaLogos();
    };
    img.src = ev.target.result;
  };
  lector.readAsDataURL(archivo);
  e.target.value = '';
}

function quitarLogoPDF(tipo) {
  localStorage.removeItem(`pdf_logo_${tipo}`);
  actualizarVistaPreviaLogos();
}

async function actualizarVistaPreviaLogos() {
  const logos = await obtenerLogosPDF();
  const imgEl = document.getElementById('preview-logo-partido');
  const estadoEl = document.getElementById('estado-logo-partido');
  const btnQuitar = document.getElementById('btn-quitar-logo-partido');
  if (!imgEl || !estadoEl || !btnQuitar) return;

  const logoData = logos.partido;
  const tieneLocal = Boolean(localStorage.getItem('pdf_logo_partido'));

  if (logoData) {
    imgEl.src = logoData.dataUrl;
    imgEl.classList.remove('oculto');
    estadoEl.textContent = tieneLocal
      ? 'Cargado desde este equipo (listo para PDF)'
      : 'Cargado desde archivo public/logo-partido';
    estadoEl.style.color = 'var(--verde)';
  } else {
    imgEl.classList.add('oculto');
    estadoEl.textContent = 'Sin cargar (o coloca public/logo-partido.png)';
    estadoEl.style.color = 'var(--texto-suave)';
  }

  if (tieneLocal) {
    btnQuitar.classList.remove('oculto');
  } else {
    btnQuitar.classList.add('oculto');
  }
}

// ==========================================
// PAGINACIÓN (30 REGISTROS POR PÁGINA)
// ==========================================
function paginarLista(clave, items, filtroHash = '') {
  if (!estadoPaginacion[clave]) {
    estadoPaginacion[clave] = { pagina: 1, filtroHash: '' };
  }
  const estado = estadoPaginacion[clave];

  if (estado.filtroHash !== filtroHash) {
    estado.pagina = 1;
    estado.filtroHash = filtroHash;
  }

  const total = items.length;
  const totalPaginas = Math.max(1, Math.ceil(total / REGISTROS_POR_PAGINA));
  if (estado.pagina > totalPaginas) estado.pagina = totalPaginas;
  if (estado.pagina < 1) estado.pagina = 1;

  const inicio = (estado.pagina - 1) * REGISTROS_POR_PAGINA;
  const fin = Math.min(inicio + REGISTROS_POR_PAGINA, total);

  return {
    itemsPagina: items.slice(inicio, fin),
    pagina: estado.pagina,
    totalPaginas,
    total,
    inicio: total === 0 ? 0 : inicio + 1,
    fin
  };
}

function obtenerRangoPaginasVisible(actual, totalPaginas) {
  if (totalPaginas <= 5) {
    return Array.from({ length: totalPaginas }, (_, i) => i + 1);
  }
  const paginas = [1];
  const inicio = Math.max(2, actual - 1);
  const fin = Math.min(totalPaginas - 1, actual + 1);

  if (inicio > 2) paginas.push('...');
  for (let p = inicio; p <= fin; p++) {
    paginas.push(p);
  }
  if (fin < totalPaginas - 1) paginas.push('...');
  paginas.push(totalPaginas);
  return paginas;
}

function renderizarPaginacion(clave, tbody, meta) {
  if (!tbody) return;
  const tablaWrap = tbody.closest('.tabla-wrap');
  if (!tablaWrap) return;

  let contenedor = document.getElementById(`paginacion-${clave}`);
  if (!contenedor) {
    contenedor = document.createElement('div');
    contenedor.id = `paginacion-${clave}`;
    contenedor.className = 'paginacion-barra no-print';
    tablaWrap.insertAdjacentElement('afterend', contenedor);
  }

  if (meta.total === 0) {
    contenedor.innerHTML = '';
    contenedor.classList.add('oculto');
    return;
  }

  contenedor.classList.remove('oculto');

  let botonesHtml = '';
  if (meta.totalPaginas > 1) {
    const rango = obtenerRangoPaginasVisible(meta.pagina, meta.totalPaginas);
    const numerosHtml = rango.map(item => {
      if (item === '...') {
        return '<span class="paginacion-puntos">…</span>';
      }
      const activa = item === meta.pagina ? 'activo' : '';
      return `<button type="button" class="btn-pag ${activa}" onclick="cambiarPagina('${clave}', ${item})">${item}</button>`;
    }).join('');

    botonesHtml = `
      <div class="paginacion-controles">
        <button type="button" class="btn-pag" onclick="cambiarPagina('${clave}', 1)" ${meta.pagina === 1 ? 'disabled' : ''} title="Primera página">«</button>
        <button type="button" class="btn-pag" onclick="cambiarPagina('${clave}', ${meta.pagina - 1})" ${meta.pagina === 1 ? 'disabled' : ''}>‹ Anterior</button>
        ${numerosHtml}
        <button type="button" class="btn-pag" onclick="cambiarPagina('${clave}', ${meta.pagina + 1})" ${meta.pagina === meta.totalPaginas ? 'disabled' : ''}>Siguiente ›</button>
        <button type="button" class="btn-pag" onclick="cambiarPagina('${clave}', ${meta.totalPaginas})" ${meta.pagina === meta.totalPaginas ? 'disabled' : ''} title="Última página">»</button>
      </div>
    `;
  }

  contenedor.innerHTML = `
    <div class="paginacion-info">
      Mostrando <strong>${meta.inicio}–${meta.fin}</strong> de <strong>${meta.total}</strong> registros
      <span class="paginacion-detalle">· Página ${meta.pagina} de ${meta.totalPaginas}</span>
    </div>
    ${botonesHtml}
  `;
}

function cambiarPagina(clave, nuevaPagina) {
  if (!estadoPaginacion[clave]) return;
  estadoPaginacion[clave].pagina = nuevaPagina;

  const mapaRenders = {
    avances: { fn: renderizarAvances, tbodyId: 'tabla-avances-body' },
    avancePromotores: { fn: renderizarAvancePromotores, tbodyId: 'tabla-avance-promotores-body' },
    simpatizantes: { fn: renderizarSimpatizantes, tbodyId: 'tabla-simpatizantes-body' },
    paseLista: { fn: renderizarPaseLista, tbodyId: 'tabla-pase-lista-body' },
    promotores: { fn: renderizarPromotores, tbodyId: 'tabla-promotores-body' },
    estructura: { fn: renderizarEstructura, tbodyId: 'tabla-estructura-body' },
    usuarios: { fn: renderizarUsuariosTabla, tbodyId: 'tabla-usuarios-body' },
    auditoriaRespuestas: { fn: renderizarRespuestasAuditoria, tbodyId: 'aud-tabla-respuestas-body' },
    auditoriaPromotores: { fn: renderizarEnlacesPromotoresAuditoria, tbodyId: 'aud-tabla-promotores-body' }
  };

  const destino = mapaRenders[clave];
  if (!destino || typeof destino.fn !== 'function') return;

  destino.fn();

  const tbody = document.getElementById(destino.tbodyId);
  const tarjeta = tbody ? tbody.closest('.card') : null;
  if (tarjeta) {
    tarjeta.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// ==========================================
// AJUSTE DE VIEWPORT Y ACCESOS MÓVILES
// ==========================================
function asegurarViewportMovil() {
  let meta = document.querySelector('meta[name="viewport"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'viewport';
    document.head.appendChild(meta);
  }
  meta.content = 'width=device-width, initial-scale=1.0, viewport-fit=cover';
}

function asegurarBotonCerrarSesionTopbar() {
  const topbar = document.querySelector('.topbar');
  if (!topbar) return;

  let btnSalir = document.getElementById('btn-topbar-salir');
  if (!btnSalir) {
    btnSalir = document.createElement('button');
    btnSalir.id = 'btn-topbar-salir';
    btnSalir.type = 'button';
    btnSalir.className = 'btn btn-sm btn-rojo btn-salir-movil no-print';
    btnSalir.textContent = 'Cerrar sesión';
    btnSalir.onclick = cerrarSesion;
    topbar.appendChild(btnSalir);
  }
}

// ==========================================
// GENERADOR DE REPORTES PDF (LOGO PARTIDO A LA IZQUIERDA)
// ==========================================
async function generarPDFTabla({ titulo, subtitulo, columnas, filas, nombreArchivo, orientacion = 'landscape' }) {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    alert('La librería PDF aún está cargando. Intenta de nuevo en un segundo.');
    return;
  }

  const logos = await obtenerLogosPDF();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: orientacion, unit: 'mm', format: 'letter' });
  const anchoPagina = doc.internal.pageSize.getWidth();
  const fechaHora = new Date().toLocaleString('es-MX', {
    dateStyle: 'short',
    timeStyle: 'short'
  });

  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, anchoPagina, 24, 'F');
  doc.setFillColor(59, 7, 100);
  doc.rect(0, 22.5, anchoPagina, 1.5, 'F');

  const dimPar = calcularDimensionesLogo(logos.partido, 36, 16);
  if (dimPar) {
    doc.addImage(logos.partido.dataUrl, 'PNG', 14, (22.5 - dimPar.alto) / 2, dimPar.ancho, dimPar.alto);
  }

  doc.setTextColor(59, 7, 100);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(`Cunduacán 2027 · ${titulo}`, anchoPagina / 2, 10, { align: 'center' });

  doc.setTextColor(88, 28, 135);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`${subtitulo}  |  Registros: ${filas.length}  |  Generado: ${fechaHora}`, anchoPagina / 2, 16.5, { align: 'center' });

  doc.autoTable({
    head: [columnas],
    body: filas,
    startY: 28,
    theme: 'grid',
    styles: {
      fontSize: 7.4,
      cellPadding: 2.1,
      textColor: [31, 41, 55],
      lineColor: [233, 213, 255],
      lineWidth: 0.2
    },
    headStyles: {
      fillColor: [107, 33, 168],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.6
    },
    alternateRowStyles: {
      fillColor: [250, 247, 255]
    },
    margin: { left: 12, right: 12, bottom: 16 },
    didDrawPage: (data) => {
      const totalPaginas = doc.internal.getNumberOfPages();
      const altoPagina = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(107, 114, 128);
      doc.text(
        `Organización Territorial Cunduacán · Página ${data.pageNumber} de ${totalPaginas}`,
        anchoPagina - 12,
        altoPagina - 7,
        { align: 'right' }
      );
    }
  });

  doc.save(nombreArchivo);
}

// ==========================================
// INICIALIZACIÓN, CATÁLOGOS Y NAVEGACIÓN
// ==========================================
document.addEventListener('DOMContentLoaded', async () => {
  asegurarViewportMovil();

  // Si es enlace público (?promotor=..., ?encuesta=... o ?ubicar-estructura=...), abrir directamente sin login
  if (typeof inicializarVistaPublicaAuditoria === 'function' && inicializarVistaPublicaAuditoria()) {
    return;
  }

  registrarServiceWorkerOffline();
  poblarCatalogosIniciales();
  inicializarTextosCedulaPDF();
  configurarEventosFormularios();
  configurarListenerCamaraINE();
  configurarProteccionAutofillEstructura();
  configurarBloqueoAcentosNombres();
  configurarListenersRedOffline();
  actualizarVistaPreviaLogos();

  await hidratarEstadoOfflineDesdeIndexedDB();

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      cerrarDetalleSeccion();
      if (typeof cerrarModalEvidenciaFoto === 'function') cerrarModalEvidenciaFoto();
      if (typeof cerrarModalZonasAuditoriaUsuario === 'function') cerrarModalZonasAuditoriaUsuario();
    }
  });

  const guardado = localStorage.getItem('usuario_territorial');
  if (guardado) {
    try {
      usuarioActual = JSON.parse(guardado);
      iniciarSesionUI();
    } catch {
      localStorage.removeItem('usuario_territorial');
    }
  }
});

function poblarCatalogosIniciales() {
  const dl = document.getElementById('lista-secciones-cunduacan');
  if (dl) {
    dl.innerHTML = SECCIONES_CUNDUACAN.map(sec => `<option value="${sec}"></option>`).join('');
  }

  const filtroZona = document.getElementById('filtro-est-zona');
  const usuZona = document.getElementById('usu-zona');
  const czSelectorZona = document.getElementById('cz-selector-zona');

  if (usuZona) usuZona.innerHTML = '<option value="">Selecciona zona...</option>';
  if (czSelectorZona) czSelectorZona.innerHTML = '';

  for (let z = 1; z <= 20; z++) {
    if (filtroZona) filtroZona.innerHTML += `<option value="${z}">Zona ${z}</option>`;
    if (usuZona) usuZona.innerHTML += `<option value="${z}">Zona ${z}</option>`;
    if (czSelectorZona) czSelectorZona.innerHTML += `<option value="${z}">Zona ${z}</option>`;
  }

  poblarSelectorZonasConfig();
  renderizarEditorConfigZona();
  alCambiarRolEstructura();
  if (typeof inicializarChipsZonasAuditoriaUsuarios === 'function') {
    inicializarChipsZonasAuditoriaUsuarios();
  }
}

function poblarSelectorZonasConfig() {
  const cfgZona = document.getElementById('cfg-zona');
  if (!cfgZona) return;
  const valorPrevio = cfgZona.value || '1';
  const armadasMap = new Map(cacheZonasConfig.map(c => [Number(c.zona), parsearDetalleRutas(c)]));

  cfgZona.innerHTML = '';
  for (let z = 1; z <= 20; z++) {
    const detalle = armadasMap.get(z);
    const etiqueta = detalle
      ? `Zona ${z} (Armada · ${detalle.length} ruta${detalle.length === 1 ? '' : 's'})`
      : `Zona ${z} (Disponible)`;
    cfgZona.innerHTML += `<option value="${z}">${etiqueta}</option>`;
  }
  if (valorPrevio) cfgZona.value = valorPrevio;
}

function abrirSidebarMovil() {
  document.getElementById('sidebar').classList.add('abierta');
  document.getElementById('overlay-sidebar').classList.add('activa');
}

function cerrarSidebarMovil() {
  document.getElementById('sidebar').classList.remove('abierta');
  document.getElementById('overlay-sidebar').classList.remove('activa');
}

function navegarA(idSeccion, titulo) {
  document.querySelectorAll('.vista-seccion').forEach(sec => sec.classList.add('oculto'));
  document.querySelectorAll('.menu-item').forEach(btn => btn.classList.remove('activo'));

  const sec = document.getElementById(idSeccion);
  const btn = document.querySelector(`.menu-item[data-vista="${idSeccion}"]`);
  if (sec) sec.classList.remove('oculto');
  if (btn) btn.classList.add('activo');
  if (titulo) document.getElementById('titulo-vista-actual').textContent = titulo;

  cerrarSidebarMovil();

  if (idSeccion === 'sec-avances') cargarTodo();
  if (idSeccion === 'sec-avance-promotores') {
    Promise.all([cargarPromotores(), cargarSimpatizantes()]).then(renderizarAvancePromotores);
  }
  if (idSeccion === 'sec-simpatizantes') {
    if (esCapturista()) {
      cargarPromotores();
    } else {
      Promise.all([cargarSimpatizantes(), cargarPromotores()]);
    }
  }
  if (idSeccion === 'sec-pase-lista') {
    if (typeof restaurarEvidenciasDesdeIndexedDB === 'function') {
      restaurarEvidenciasDesdeIndexedDB();
    }
    cargarSimpatizantes();
  }
  if (idSeccion === 'sec-promotores') {
    if (esCapturista()) {
      cargarPromotores();
    } else {
      Promise.all([cargarPromotores(), cargarSimpatizantes()]);
    }
  }
  if (idSeccion === 'sec-armado-zonas') {
    actualizarVistaPreviaLogos();
    verificarEstadoGeoJSON();
    cargarZonasConfig().then(() => {
      alCambiarZonaConfig();
    });
  }
  if (idSeccion === 'sec-estructura') {
    Promise.all([cargarEstructura(), cargarZonasConfig()]).then(() => {
      const rol = document.getElementById('est-rol')?.value || 'Coordinador Regional';
      if (rol === 'Coordinador Regional') {
        renderizarChipsZonasRegional();
      } else {
        poblarZonasDisponiblesEstructura(true);
      }
      actualizarEnlaceSuperiorEstructura();
      actualizarPreviewFolioEstructura();
    });
  }
  if (idSeccion === 'sec-mi-zona') {
    cargarMiZona();
  }
  if (idSeccion === 'sec-jornada' && typeof cargarJornadaElectoral === 'function') {
    cargarJornadaElectoral();
  }
  if (idSeccion === 'sec-auditoria' && (esSuperUsuario() || esCapturista()) && typeof cargarAuditoria === 'function') {
    cargarAuditoria();
  }
  if (idSeccion === 'sec-usuarios' && esSuperUsuario()) {
    if (typeof inicializarChipsZonasAuditoriaUsuarios === 'function') {
      inicializarChipsZonasAuditoriaUsuarios();
    }
    cargarUsuarios();
  }
}

// ==========================================
// LOGIN Y SESIÓN (ONLINE + RESPALDO OFFLINE)
// ==========================================
async function generarHashCredencialOffline(usuario, password) {
  const texto = `${String(usuario).trim().toLowerCase()}::${String(password)}`;
  if (window.crypto && window.crypto.subtle) {
    const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  return btoa(unescape(encodeURIComponent(texto)));
}

function configurarEventosFormularios() {
  document.getElementById('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const usuario = document.getElementById('login-usuario').value.trim();
    const password = document.getElementById('login-password').value;
    const errorEl = document.getElementById('login-error');
    errorEl.textContent = '';

    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario, password })
      });
      const data = await res.json();
      if (!res.ok) {
        errorEl.textContent = data.error || 'Usuario o contraseña incorrectos.';
        return;
      }

      usuarioActual = data;
      localStorage.setItem('usuario_territorial', JSON.stringify(data));
      const hashCred = await generarHashCredencialOffline(usuario, password);
      localStorage.setItem('credencial_offline_respaldo', JSON.stringify({
        hash: hashCred,
        perfil: data
      }));

      iniciarSesionUI();
    } catch (err) {
      if (esErrorDeRed(err)) {
        try {
          const respaldoRaw = localStorage.getItem('credencial_offline_respaldo');
          if (respaldoRaw) {
            const respaldo = JSON.parse(respaldoRaw);
            const hashIngresado = await generarHashCredencialOffline(usuario, password);
            if (respaldo.hash === hashIngresado && respaldo.perfil) {
              usuarioActual = respaldo.perfil;
              localStorage.setItem('usuario_territorial', JSON.stringify(respaldo.perfil));
              iniciarSesionUI();
              return;
            }
          }
        } catch (_) {}
        errorEl.textContent = 'Sin internet: solo puedes entrar offline con el último usuario que inició sesión con red en este equipo.';
      } else {
        errorEl.textContent = 'Error de conexión con el servidor.';
      }
    }
  });

  document.getElementById('form-cambiar-password').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nuevoPassword = document.getElementById('nuevo-password').value;
    const res = await fetch(`/api/usuarios/${usuarioActual.id}/password`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nuevoPassword })
    });
    if (res.ok) {
      usuarioActual.requiere_cambio = false;
      localStorage.setItem('usuario_territorial', JSON.stringify(usuarioActual));
      document.getElementById('modal-password').classList.add('oculto');
    }
  });

  document.getElementById('form-simpatizante').addEventListener('submit', guardarSimpatizante);
  document.getElementById('form-promotor').addEventListener('submit', guardarPromotor);
  document.getElementById('form-config-zona').addEventListener('submit', guardarConfigZona);
  document.getElementById('form-estructura').addEventListener('submit', guardarEstructura);
  document.getElementById('form-usuario').addEventListener('submit', crearUsuario);
}

function iniciarSesionUI() {
  asegurarViewportMovil();
  document.getElementById('vista-login').classList.add('oculto');
  document.getElementById('vista-app').classList.remove('oculto');
  asegurarBotonCerrarSesionTopbar();
  actualizarBannerOffline();

  document.getElementById('sidebar-nombre-usuario').textContent = usuarioActual.usuario;
  if (esSuperUsuario()) {
    document.getElementById('sidebar-rol-usuario').textContent = 'SUPER USUARIO · ADMIN';
  } else if (esCapturista()) {
    const zonasAud = String(usuarioActual.zonas_auditoria || '').trim();
    document.getElementById('sidebar-rol-usuario').textContent = zonasAud
      ? `CAPTURISTA · AUDITORÍA (Z: ${zonasAud})`
      : 'CAPTURISTA · CAPTURA Y AUDITORÍA';
  } else if (esPaseLista()) {
    const repTxt = usuarioActual.tipo_representacion ? ` (${usuarioActual.tipo_representacion})` : '';
    document.getElementById('sidebar-rol-usuario').textContent = `RC${repTxt} · Sec. ${usuarioActual.seccion_asignada || 'Sin asignar'}`;
  } else if (esCoordZona()) {
    document.getElementById('sidebar-rol-usuario').textContent = `Coord. de Zona · Zona ${usuarioActual.zona_asignada || 'Sin asignar'}`;
  } else {
    document.getElementById('sidebar-rol-usuario').textContent = usuarioActual.rol;
  }

  if (usuarioActual.requiere_cambio) {
    document.getElementById('modal-password').classList.remove('oculto');
  }

  document.querySelectorAll('#sidebar-menu .menu-item').forEach(btn => {
    btn.classList.remove('oculto');
  });

  const cardTablaSimp = document.getElementById('card-tabla-simpatizantes');
  const cardTablaProm = document.getElementById('card-tabla-promotores');
  const btnImprimir = document.getElementById('btn-topbar-imprimir');
  const plKpiGrid = document.getElementById('pl-kpi-grid');
  const plAccionesExport = document.getElementById('pl-acciones-export');
  const plFiltroSeccion = document.getElementById('pl-filtro-seccion');
  const plFiltroOrigen = document.getElementById('pl-filtro-origen');
  const plFiltroEstado = document.getElementById('pl-filtro-estado');
  const grupoExtSec = document.getElementById('grupo-pl-ext-seccion');
  const inputExtSec = document.getElementById('pl-ext-seccion');
  const czSelectorWrap = document.getElementById('cz-selector-zona-wrap');

  document.body.classList.remove('rol-pase-lista');
  if (cardTablaSimp) cardTablaSimp.classList.remove('oculto');
  if (cardTablaProm) cardTablaProm.classList.remove('oculto');
  if (btnImprimir) btnImprimir.classList.remove('oculto');
  if (plKpiGrid) plKpiGrid.classList.remove('oculto');
  if (plAccionesExport) plAccionesExport.classList.remove('oculto');
  if (plFiltroSeccion) {
    plFiltroSeccion.classList.remove('oculto');
    plFiltroSeccion.value = '';
  }
  if (plFiltroOrigen) plFiltroOrigen.classList.remove('oculto');
  if (plFiltroEstado) plFiltroEstado.classList.remove('oculto');
  if (grupoExtSec) grupoExtSec.classList.remove('oculto');
  if (inputExtSec) inputExtSec.required = true;

  if (czSelectorWrap) {
    if (esSuperUsuario()) {
      czSelectorWrap.classList.remove('oculto');
      czSelectorWrap.style.display = 'flex';
    } else {
      czSelectorWrap.classList.add('oculto');
      czSelectorWrap.style.display = 'none';
    }
  }

  const menuUsuarios = document.getElementById('menu-usuarios');
  const menuAuditoria = document.getElementById('menu-auditoria');
  if (!esSuperUsuario()) {
    if (menuUsuarios) menuUsuarios.classList.add('oculto');
  }
  if (!esSuperUsuario() && !esCapturista()) {
    if (menuAuditoria) menuAuditoria.classList.add('oculto');
  }

  if (esPaseLista()) {
    document.body.classList.add('rol-pase-lista');
    document.querySelectorAll('#sidebar-menu .menu-item').forEach(btn => {
      if (btn.dataset.vista !== 'sec-pase-lista') btn.classList.add('oculto');
    });
    if (plKpiGrid) plKpiGrid.classList.add('oculto');
    if (plAccionesExport) plAccionesExport.classList.add('oculto');
    if (plFiltroSeccion) plFiltroSeccion.classList.add('oculto');
    if (plFiltroOrigen) plFiltroOrigen.classList.add('oculto');
    if (plFiltroEstado) plFiltroEstado.classList.add('oculto');
    if (btnImprimir) btnImprimir.classList.add('oculto');
    if (grupoExtSec) grupoExtSec.classList.add('oculto');
    if (inputExtSec) inputExtSec.required = false;

    const repTxt = usuarioActual.tipo_representacion ? ` (${usuarioActual.tipo_representacion})` : '';
    navegarA('sec-pase-lista', `RC${repTxt} · Sección ${usuarioActual.seccion_asignada || ''}`);
  } else if (esCoordZona()) {
    document.querySelectorAll('#sidebar-menu .menu-item').forEach(btn => {
      if (btn.dataset.vista !== 'sec-mi-zona') btn.classList.add('oculto');
    });
    navegarA('sec-mi-zona', `Mi Zona · Zona ${usuarioActual.zona_asignada || ''}`);
  } else if (esCapturista()) {
    const vistasCapturista = new Set(['sec-simpatizantes', 'sec-promotores', 'sec-auditoria']);
    document.querySelectorAll('#sidebar-menu .menu-item').forEach(btn => {
      if (!vistasCapturista.has(btn.dataset.vista)) btn.classList.add('oculto');
    });
    if (cardTablaSimp) cardTablaSimp.classList.add('oculto');
    if (cardTablaProm) cardTablaProm.classList.add('oculto');
    if (btnImprimir) btnImprimir.classList.add('oculto');

    navegarA('sec-simpatizantes', 'Captura de Simpatizantes');
  } else {
    navegarA('sec-avances', 'Avances y Resumen General');
  }

  if (navigator.onLine && obtenerColaOffline().length > 0) {
    sincronizarColaOffline(false);
  }
}

function cerrarSesion() {
  localStorage.removeItem('usuario_territorial');
  usuarioActual = null;
  location.reload();
}

async function cargarTodo() {
  await Promise.all([
    cargarAvances(),
    cargarSimpatizantes(),
    cargarPromotores(),
    cargarEstructura(),
    cargarZonasConfig(),
    verificarEstadoGeoJSON(),
    typeof cargarJornadaElectoral === 'function' ? cargarJornadaElectoral() : Promise.resolve()
  ]);
  alCambiarZonaConfig();
  alCambiarRolEstructura();
  renderizarAvances();
  renderizarAvancePromotores();
  if (esSuperUsuario()) cargarUsuarios();
}