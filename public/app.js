// ==========================================
// CATÁLOGO OFICIAL DE 60 SECCIONES DE CUNDUACÁN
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

// Mapa: rutaNum (number) -> Set<string> (secciones de esa ruta en la zona actual)
let mapaRutasConfig = new Map();
let rutaActivaConfig = null;

let promotoresExpandidos = new Set();
let destinoINEActual = null;
let guardandoEstructura = false;
let guardandoVotoExterno = false;
let snapshotEscaneoEstructura = null;

// Estado del modal y gráfica de detalle por sección
let chartDetalleSeccion = null;
let seccionDetalleActual = null;
let tipoGraficaSeccion = 'bar';

// Estado de Mi Zona (rol coord_zona) y Mapa Leaflet
let cacheMiZona = null;
let cacheGeoJSONMapa = null;
let mapaLeafletMiZona = null;
let capaGeoJSONMiZona = null;
let capasPorSeccionMapa = new Map();
let seccionResaltadaMapa = null;

const estadoPaginacion = {
  avances: { pagina: 1, filtroHash: '' },
  avancePromotores: { pagina: 1, filtroHash: '' },
  simpatizantes: { pagina: 1, filtroHash: '' },
  paseLista: { pagina: 1, filtroHash: '' },
  promotores: { pagina: 1, filtroHash: '' },
  estructura: { pagina: 1, filtroHash: '' },
  usuarios: { pagina: 1, filtroHash: '' }
};

function esSuperUsuario() {
  return usuarioActual && usuarioActual.rol === 'admin';
}

function esCapturista() {
  return usuarioActual && usuarioActual.rol === 'capturista';
}

function esPaseLista() {
  return usuarioActual && usuarioActual.rol === 'pase_lista';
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
    usuarios: { fn: renderizarUsuariosTabla, tbodyId: 'tabla-usuarios-body' }
  };

  const destino = mapaRenders[clave];
  if (!destino) return;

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
// INICIALIZACIÓN
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  asegurarViewportMovil();
  poblarCatalogosIniciales();
  inicializarTextosCedulaPDF();
  configurarEventosFormularios();
  configurarListenerCamaraINE();
  configurarProteccionAutofillEstructura();
  configurarBloqueoAcentosNombres();
  actualizarVistaPreviaLogos();

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      cerrarDetalleSeccion();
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

// ==========================================
// NAVEGACIÓN BARRA LATERAL Y MÓVIL
// ==========================================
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
  if (idSeccion === 'sec-pase-lista') cargarSimpatizantes();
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
  if (idSeccion === 'sec-usuarios' && esSuperUsuario()) cargarUsuarios();
}

// ==========================================
// ESCANEO RÁPIDO DE CREDENCIAL INE CON VALIDACIÓN DE VIGENCIA
// ==========================================
function iniciarEscaneoINE(destino) {
  destinoINEActual = destino;
  if (destino === 'estructura') {
    const idEl = document.getElementById('est-id');
    if (idEl && idEl.value) {
      resetFormEstructura();
    }
    snapshotEscaneoEstructura = null;
  }
  const input = document.getElementById('input-foto-ine');
  if (!input) return;
  input.value = '';
  input.click();
}

function configurarProteccionAutofillEstructura() {
  const camposProtegidos = [
    { id: 'est-apellido-paterno', clave: 'apellido_paterno' },
    { id: 'est-apellido-materno', clave: 'apellido_materno' },
    { id: 'est-nombres', clave: 'nombres' },
    { id: 'est-curp', clave: 'curp' },
    { id: 'est-clave-elector', clave: 'clave_elector' }
  ];

  camposProtegidos.forEach(({ id, clave }) => {
    const el = document.getElementById(id);
    if (!el) return;

    el.addEventListener('input', (e) => {
      if (!snapshotEscaneoEstructura) return;
      if (e.inputType) {
        snapshotEscaneoEstructura[clave] = el.value;
      } else if (snapshotEscaneoEstructura[clave]) {
        el.value = snapshotEscaneoEstructura[clave];
      }
    });
  });
}

function optimizarImagenINE(archivo, maxAncho = 800, calidad = 0.72) {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let ancho = img.width;
        let alto = img.height;
        if (ancho > maxAncho) {
          alto = Math.round((alto * maxAncho) / ancho);
          ancho = maxAncho;
        }
        const canvas = document.createElement('canvas');
        canvas.width = ancho;
        canvas.height = alto;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, ancho, alto);
        resolve(canvas.toDataURL('image/jpeg', calidad));
      };
      img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      img.src = e.target.result;
    };
    lector.onerror = () => reject(new Error('Error al abrir la imagen.'));
    lector.readAsDataURL(archivo);
  });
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

function asignarValor(id, valor, bloquearEnCapturista = false) {
  const el = document.getElementById(id);
  if (!el) return;
  el.value = valor || '';
  if (bloquearEnCapturista && esCapturista() && valor) {
    el.readOnly = true;
    el.classList.add('campo-bloqueado-ine');
    el.title = 'Dato extraído de la INE (bloqueado)';
  }
}

function desbloquearCamposINE(ids) {
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.readOnly = false;
    el.classList.remove('campo-bloqueado-ine');
    el.removeAttribute('title');
  });
}

function limpiarCamposINEPorDestino(destino) {
  if (destino === 'simpatizante') {
    const ids = ['simp-nombre', 'simp-curp', 'simp-clave-elector', 'simp-seccion', 'simp-localidad'];
    desbloquearCamposINE(ids);
    ids.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
  } else if (destino === 'promotor') {
    const ids = ['prom-nombre', 'prom-seccion', 'prom-localidad'];
    desbloquearCamposINE(ids);
    ids.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
  } else if (destino === 'estructura') {
    snapshotEscaneoEstructura = null;
    [
      'est-apellido-paterno',
      'est-apellido-materno',
      'est-nombres',
      'est-fecha-nacimiento',
      'est-telefono',
      'est-correo',
      'est-curp',
      'est-clave-elector',
      'est-localidad',
      'est-cp',
      'est-seccion-principal'
    ].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const mun = document.getElementById('est-municipio');
    if (mun) mun.value = 'CUNDUACAN';
  }
}

function configurarListenerCamaraINE() {
  const input = document.getElementById('input-foto-ine');
  if (!input) return;

  input.addEventListener('change', async (e) => {
    const archivo = e.target.files && e.target.files[0];
    if (!archivo || !destinoINEActual) return;

    const destino = destinoINEActual;
    const inicio = performance.now();

    try {
      mostrarEstadoINE(destino, 'Leyendo credencial INE y verificando vigencia...', 'info');
      const imagenBase64 = await optimizarImagenINE(archivo);

      const res = await fetch('/api/ine/escanear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imagenBase64, mimeType: 'image/jpeg' })
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        limpiarCamposINEPorDestino(destino);
        mostrarEstadoINE(destino, data.error || 'No se pudo leer la credencial.', 'error');
        return;
      }

      const {
        nombres,
        apellido_paterno,
        apellido_materno,
        apellidos,
        fecha_nacimiento,
        curp,
        clave_elector,
        seccion,
        vigencia,
        localidad,
        municipio,
        codigo_postal,
        es_seccion_cunduacan
      } = data.datos;

      const nombreCompleto = quitarAcentosPreservandoEnie(`${apellidos || ''} ${nombres || ''}`).trim();

      if (destino === 'simpatizante') {
        desbloquearCamposINE(['simp-nombre', 'simp-curp', 'simp-clave-elector', 'simp-seccion', 'simp-localidad']);
        asignarValor('simp-nombre', nombreCompleto, true);
        asignarValor('simp-curp', curp, true);
        asignarValor('simp-clave-elector', clave_elector, true);
        asignarValor('simp-seccion', seccion, true);
        asignarValor('simp-localidad', localidad, true);
      } else if (destino === 'promotor') {
        desbloquearCamposINE(['prom-nombre', 'prom-seccion', 'prom-localidad']);
        asignarValor('prom-nombre', nombreCompleto, true);
        asignarValor('prom-seccion', seccion, true);
        asignarValor('prom-localidad', localidad, true);
      } else if (destino === 'estructura') {
        let pat = quitarAcentosPreservandoEnie(apellido_paterno || '');
        let mat = quitarAcentosPreservandoEnie(apellido_materno || '');
        const nomSinAcento = quitarAcentosPreservandoEnie(nombres || '');
        if (!pat && apellidos) {
          const partes = quitarAcentosPreservandoEnie(apellidos).split(/\s+/);
          pat = partes[0] || '';
          mat = partes.slice(1).join(' ');
        }

        document.getElementById('est-id').value = '';
        document.getElementById('titulo-form-est').textContent = 'Registrar Integrante en Estructura Principal';
        document.getElementById('btn-cancelar-est').classList.add('oculto');
        document.getElementById('est-telefono').value = '';
        document.getElementById('est-correo').value = '';
        actualizarPreviewFolioEstructura();

        asignarValor('est-apellido-paterno', pat);
        asignarValor('est-apellido-materno', mat);
        asignarValor('est-nombres', nomSinAcento);
        asignarValor('est-fecha-nacimiento', fecha_nacimiento);
        asignarValor('est-curp', curp);
        asignarValor('est-clave-elector', clave_elector);
        asignarValor('est-localidad', localidad);
        asignarValor('est-municipio', municipio || 'CUNDUACAN');
        asignarValor('est-cp', codigo_postal);
        asignarValor('est-seccion-principal', seccion);

        snapshotEscaneoEstructura = {
          apellido_paterno: pat,
          apellido_materno: mat,
          nombres: nomSinAcento,
          curp: curp || '',
          clave_elector: clave_elector || ''
        };

        if (seccion && SECCIONES_CUNDUACAN.includes(seccion)) {
          autocompletarZonaYRutaDesdeSeccion(seccion);
        }
      }

      const segundos = ((performance.now() - inicio) / 1000).toFixed(1);

      if (seccion && !es_seccion_cunduacan) {
        mostrarEstadoINE(
          destino,
          `Credencial vigente (${vigencia}) leída en ${segundos}s, pero la sección ${seccion} no pertenece a las 60 secciones de Cunduacán.`,
          'alerta'
        );
      } else if (esCapturista()) {
        mostrarEstadoINE(
          destino,
          `Credencial vigente (${vigencia}) leída en ${segundos}s. Datos de INE bloqueados; captura manualmente los campos restantes y guarda.`,
          'ok'
        );
      } else {
        mostrarEstadoINE(destino, `Credencial vigente (${vigencia}) leída en ${segundos}s. Verifica los datos y guarda.`, 'ok');
      }
    } catch (error) {
      console.error('Error escaneo INE:', error);
      limpiarCamposINEPorDestino(destino);
      mostrarEstadoINE(destino, 'Error de conexión al procesar la credencial.', 'error');
    }
  });
}

// ==========================================
// LOGIN Y SESIÓN
// ==========================================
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
      iniciarSesionUI();
    } catch {
      errorEl.textContent = 'Error de conexión con el servidor.';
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

  document.getElementById('sidebar-nombre-usuario').textContent = usuarioActual.usuario;
  if (esSuperUsuario()) {
    document.getElementById('sidebar-rol-usuario').textContent = 'SUPER USUARIO · ADMIN';
  } else if (esCapturista()) {
    document.getElementById('sidebar-rol-usuario').textContent = 'CAPTURISTA · SOLO CAPTURA';
  } else if (esPaseLista()) {
    document.getElementById('sidebar-rol-usuario').textContent = `Pase de Lista · Sec. ${usuarioActual.seccion_asignada || 'Sin asignar'}`;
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
  if (!esSuperUsuario()) {
    menuUsuarios.classList.add('oculto');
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

    cargarSimpatizantes();
    navegarA('sec-pase-lista', `Pase de Lista · Sección ${usuarioActual.seccion_asignada || ''}`);
  } else if (esCoordZona()) {
    document.querySelectorAll('#sidebar-menu .menu-item').forEach(btn => {
      if (btn.dataset.vista !== 'sec-mi-zona') btn.classList.add('oculto');
    });
    navegarA('sec-mi-zona', `Mi Zona · Zona ${usuarioActual.zona_asignada || ''}`);
  } else if (esCapturista()) {
    const vistasCapturista = new Set(['sec-simpatizantes', 'sec-promotores']);
    document.querySelectorAll('#sidebar-menu .menu-item').forEach(btn => {
      if (!vistasCapturista.has(btn.dataset.vista)) btn.classList.add('oculto');
    });
    if (cardTablaSimp) cardTablaSimp.classList.add('oculto');
    if (cardTablaProm) cardTablaProm.classList.add('oculto');
    if (btnImprimir) btnImprimir.classList.add('oculto');

    cargarPromotores();
    navegarA('sec-simpatizantes', 'Captura de Simpatizantes');
  } else {
    cargarTodo();
    navegarA('sec-avances', 'Avances y Resumen General');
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
    verificarEstadoGeoJSON()
  ]);
  alCambiarZonaConfig();
  alCambiarRolEstructura();
  renderizarAvances();
  renderizarAvancePromotores();
  if (esSuperUsuario()) cargarUsuarios();
}

// ==========================================
// 1. AVANCES Y RESUMEN GENERAL (GLOBAL + NUESTROS VS EXTERNOS + GRÁFICA POR SECCIÓN)
// ==========================================
async function cargarAvances() {
  const res = await fetch('/api/avances');
  if (res.ok) {
    cacheAvances = await res.json();
    renderizarAvances();
    if (seccionDetalleActual) {
      actualizarContenidoDetalleSeccion(seccionDetalleActual);
    }
  }
}

function obtenerDatosUnaSeccion(sec) {
  const mapaAvances = new Map(cacheAvances.map(a => [a.seccion, a]));
  const dato = mapaAvances.get(sec) || {
    propios_registrados: 0,
    propios_asistieron: 0,
    externos_asistieron: 0,
    total_votantes_global: 0
  };
  const propiosReg = Number(dato.propios_registrados ?? dato.total_registrados ?? 0);
  const propiosAsis = Number(dato.propios_asistieron ?? 0);
  const externosAsis = Number(dato.externos_asistieron ?? 0);
  const totalGlobal = propiosAsis + externosAsis;
  const pendientes = Math.max(0, propiosReg - propiosAsis);
  const pct = propiosReg > 0
    ? ((propiosAsis / propiosReg) * 100).toFixed(1)
    : '0.0';

  const promsSec = cachePromotores.filter(p => p.seccion === sec).length;
  const coordSec = cacheEstructura.find(
    e => (e.rol === 'Jefe de Sección' || e.rol === 'Coordinador de Sección') &&
         String(e.seccion).split(',').map(s => s.trim()).includes(sec)
  );

  return {
    seccion: sec,
    coordinador: coordSec ? `${coordSec.nombres} ${coordSec.apellidos}` : 'Sin asignar',
    promotores: promsSec,
    propiosReg,
    propiosAsis,
    externosAsis,
    totalGlobal,
    pendientes,
    pct
  };
}

function obtenerFilasAvances() {
  const fSec = (document.getElementById('filtro-avances-seccion')?.value || '').trim();
  const fEst = document.getElementById('filtro-avances-estado')?.value || 'todas';

  return SECCIONES_CUNDUACAN
    .map(sec => obtenerDatosUnaSeccion(sec))
    .filter(r => {
      const tieneActividad = r.propiosReg > 0 || r.externosAsis > 0;
      if (fSec && !r.seccion.includes(fSec)) return false;
      if (fEst === 'con' && !tieneActividad) return false;
      if (fEst === 'sin' && tieneActividad) return false;
      return true;
    });
}

function renderizarAvances() {
  const tbody = document.getElementById('tabla-avances-body');
  if (!tbody) return;

  let totalPropiosReg = 0;
  let totalPropiosAsis = 0;
  let totalExternosAsis = 0;
  let seccionesActivas = 0;

  cacheAvances.forEach(a => {
    const pReg = Number(a.propios_registrados ?? a.total_registrados ?? 0);
    const pAsis = Number(a.propios_asistieron ?? 0);
    const eAsis = Number(a.externos_asistieron ?? 0);
    totalPropiosReg += pReg;
    totalPropiosAsis += pAsis;
    totalExternosAsis += eAsis;
    if (pReg > 0 || eAsis > 0) seccionesActivas++;
  });

  const totalVotantesGlobal = totalPropiosAsis + totalExternosAsis;
  const pctGlobal = totalPropiosReg > 0 ? ((totalPropiosAsis / totalPropiosReg) * 100).toFixed(1) : '0.0';
  const pctSecciones = ((seccionesActivas / 60) * 100).toFixed(1);

  const elGlobal = document.getElementById('kpi-votantes-global');
  if (elGlobal) elGlobal.textContent = totalVotantesGlobal;

  document.getElementById('kpi-registrados').textContent = totalPropiosReg;
  document.getElementById('kpi-asistieron').textContent = totalPropiosAsis;

  const elExt = document.getElementById('kpi-externos');
  if (elExt) elExt.textContent = totalExternosAsis;

  document.getElementById('kpi-porcentaje').textContent = `${pctGlobal}%`;
  document.getElementById('barra-asistencia-global').style.width = `${pctGlobal}%`;
  document.getElementById('kpi-promotores').textContent = cachePromotores.length;
  document.getElementById('kpi-secciones').textContent = `${seccionesActivas} / 60`;
  document.getElementById('barra-secciones-activas').style.width = `${pctSecciones}%`;

  const filas = obtenerFilasAvances();
  const fSec = (document.getElementById('filtro-avances-seccion')?.value || '').trim();
  const fEst = document.getElementById('filtro-avances-estado')?.value || 'todas';
  const meta = paginarLista('avances', filas, `${fSec}|${fEst}`);

  tbody.innerHTML = meta.itemsPagina.map(r => `
    <tr class="fila-promotor-click" style="cursor:pointer;" onclick="abrirDetalleSeccion('${r.seccion}')" title="Haz clic para ver el global, efectividad y gráfica de la sección ${r.seccion}">
      <td><span class="badge badge-morado">${r.seccion}</span></td>
      <td>${r.coordinador === 'Sin asignar' ? '<span style="color:#9ca3af;">Sin asignar</span>' : r.coordinador}</td>
      <td>${r.promotores}</td>
      <td><strong>${r.propiosReg}</strong></td>
      <td style="color:var(--morado-oscuro); font-weight:700;">${r.propiosAsis}</td>
      <td style="color:#ea580c; font-weight:700;">${r.externosAsis}</td>
      <td style="color:var(--verde); font-weight:800;">${r.totalGlobal}</td>
      <td>${r.pendientes}</td>
      <td>
        <div style="display:flex; align-items:center; gap:8px;">
          <div class="progreso-wrap" style="margin-top:0;"><div class="progreso-barra verde" style="width:${r.pct}%;"></div></div>
          <span style="font-size:0.82rem; font-weight:700;">${r.pct}%</span>
        </div>
      </td>
    </tr>
  `).join('');

  renderizarPaginacion('avances', tbody, meta);
}

// ==========================================
// MODAL DETALLE Y GRÁFICA INTERACTIVA POR SECCIÓN
// ==========================================
function abrirDetalleSeccion(sec) {
  const modal = document.getElementById('modal-detalle-seccion');
  if (!modal) return;
  seccionDetalleActual = sec;
  modal.classList.remove('oculto');
  actualizarContenidoDetalleSeccion(sec);
}

function cerrarDetalleSeccion() {
  const modal = document.getElementById('modal-detalle-seccion');
  if (modal) modal.classList.add('oculto');
  seccionDetalleActual = null;
  if (chartDetalleSeccion) {
    chartDetalleSeccion.destroy();
    chartDetalleSeccion = null;
  }
}

function cambiarTipoGraficaSeccion(tipo) {
  tipoGraficaSeccion = tipo === 'doughnut' ? 'doughnut' : 'bar';
  const btnBar = document.getElementById('btn-graf-bar');
  const btnDoughnut = document.getElementById('btn-graf-doughnut');
  if (btnBar && btnDoughnut) {
    btnBar.className = `btn btn-sm ${tipoGraficaSeccion === 'bar' ? 'btn-morado' : 'btn-gris'}`;
    btnDoughnut.className = `btn btn-sm ${tipoGraficaSeccion === 'doughnut' ? 'btn-morado' : 'btn-gris'}`;
  }
  if (seccionDetalleActual) {
    renderizarGraficaDetalleSeccion(obtenerDatosUnaSeccion(seccionDetalleActual));
  }
}

function actualizarContenidoDetalleSeccion(sec) {
  const datos = obtenerDatosUnaSeccion(sec);

  const pctPropiosDelGlobal = datos.totalGlobal > 0
    ? ((datos.propiosAsis / datos.totalGlobal) * 100).toFixed(1)
    : '0.0';
  const pctExternosDelGlobal = datos.totalGlobal > 0
    ? ((datos.externosAsis / datos.totalGlobal) * 100).toFixed(1)
    : '0.0';

  const tituloEl = document.getElementById('det-sec-titulo');
  const subtituloEl = document.getElementById('det-sec-subtitulo');
  const globalEl = document.getElementById('det-sec-global');
  const efecEl = document.getElementById('det-sec-efectividad');
  const barraEl = document.getElementById('det-sec-barra');
  const padronEl = document.getElementById('det-sec-padron');
  const propiosEl = document.getElementById('det-sec-propios');
  const propiosPctEl = document.getElementById('det-sec-propios-pct');
  const externosEl = document.getElementById('det-sec-externos');
  const externosPctEl = document.getElementById('det-sec-externos-pct');

  if (tituloEl) tituloEl.textContent = `Sección ${datos.seccion}`;
  if (subtituloEl) {
    subtituloEl.textContent = `Jefe de Sección: ${datos.coordinador} · Promotores: ${datos.promotores} · Pendientes propios: ${datos.pendientes}`;
  }
  if (globalEl) globalEl.textContent = datos.totalGlobal;
  if (efecEl) efecEl.textContent = `${datos.pct}%`;
  if (barraEl) barraEl.style.width = `${Math.min(100, Number(datos.pct))}%`;
  if (padronEl) padronEl.textContent = `${datos.propiosAsis} de ${datos.propiosReg} en padrón`;
  if (propiosEl) propiosEl.textContent = datos.propiosAsis;
  if (propiosPctEl) propiosPctEl.textContent = `${pctPropiosDelGlobal}% del global`;
  if (externosEl) externosEl.textContent = datos.externosAsis;
  if (externosPctEl) externosPctEl.textContent = `${pctExternosDelGlobal}% del global`;

  const btnBar = document.getElementById('btn-graf-bar');
  const btnDoughnut = document.getElementById('btn-graf-doughnut');
  if (btnBar && btnDoughnut) {
    btnBar.className = `btn btn-sm ${tipoGraficaSeccion === 'bar' ? 'btn-morado' : 'btn-gris'}`;
    btnDoughnut.className = `btn btn-sm ${tipoGraficaSeccion === 'doughnut' ? 'btn-morado' : 'btn-gris'}`;
  }

  renderizarGraficaDetalleSeccion(datos);
}

function renderizarGraficaDetalleSeccion(datos) {
  const sinVotosEl = document.getElementById('det-sec-sin-votos');
  const canvasWrap = document.getElementById('det-sec-canvas-wrap');
  const canvas = document.getElementById('grafica-detalle-seccion');
  if (!canvas || !sinVotosEl || !canvasWrap) return;

  if (chartDetalleSeccion) {
    chartDetalleSeccion.destroy();
    chartDetalleSeccion = null;
  }

  if (datos.totalGlobal === 0) {
    sinVotosEl.classList.remove('oculto');
    canvasWrap.classList.add('oculto');
    return;
  }

  sinVotosEl.classList.add('oculto');
  canvasWrap.classList.remove('oculto');

  if (typeof window.Chart === 'undefined') {
    sinVotosEl.textContent = 'La librería de gráficas aún está cargando. Intenta de nuevo en un segundo.';
    sinVotosEl.classList.remove('oculto');
    canvasWrap.classList.add('oculto');
    return;
  }

  const etiquetas = ['Votos Nuestros', 'Votos Externos'];
  const valores = [datos.propiosAsis, datos.externosAsis];
  const coloresFondo = ['rgba(107, 33, 168, 0.85)', 'rgba(234, 88, 12, 0.85)'];
  const coloresBorde = ['#581c87', '#c2410c'];

  const ctx = canvas.getContext('2d');
  chartDetalleSeccion = new window.Chart(ctx, {
    type: tipoGraficaSeccion,
    data: {
      labels: etiquetas,
      datasets: [
        {
          label: `Votos Sección ${datos.seccion}`,
          data: valores,
          backgroundColor: coloresFondo,
          borderColor: coloresBorde,
          borderWidth: 2,
          borderRadius: tipoGraficaSeccion === 'bar' ? 8 : 0,
          maxBarThickness: 84
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: tipoGraficaSeccion === 'doughnut',
          position: 'bottom',
          labels: {
            font: { size: 12, weight: 'bold' },
            color: '#374151',
            padding: 16
          }
        },
        tooltip: {
          callbacks: {
            label: (context) => {
              const val = Number(context.raw || 0);
              const pct = datos.totalGlobal > 0 ? ((val / datos.totalGlobal) * 100).toFixed(1) : '0.0';
              return ` ${context.label}: ${val} voto${val === 1 ? '' : 's'} (${pct}%)`;
            }
          }
        }
      },
      scales: tipoGraficaSeccion === 'bar'
        ? {
            y: {
              beginAtZero: true,
              ticks: {
                precision: 0,
                color: '#4b5563'
              },
              grid: {
                color: 'rgba(107, 33, 168, 0.08)'
              }
            },
            x: {
              ticks: {
                color: '#1f2937',
                font: { weight: 'bold', size: 12 }
              },
              grid: {
                display: false
              }
            }
          }
        : undefined
    }
  });
}

function exportarExcelAvances() {
  const filas = obtenerFilasAvances().map(r => ({
    Seccion: r.seccion,
    Jefe_Seccion: r.coordinador,
    Promotores: r.promotores,
    Padron_Nuestro: r.propiosReg,
    Votos_Nuestros: r.propiosAsis,
    Votos_Externos: r.externosAsis,
    Total_Votantes_Global: r.totalGlobal,
    Pendientes_Nuestros: r.pendientes,
    Efectividad_Propia: `${r.pct}%`
  }));
  const ws = XLSX.utils.json_to_sheet(filas);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Avances_60_Secciones');
  XLSX.writeFile(wb, 'Avances_Secciones_Cunduacan_2027.xlsx');
}

function exportarPDFAvances() {
  const filas = obtenerFilasAvances().map(r => [
    r.seccion,
    r.coordinador,
    String(r.promotores),
    String(r.propiosReg),
    String(r.propiosAsis),
    String(r.externosAsis),
    String(r.totalGlobal),
    String(r.pendientes),
    `${r.pct}%`
  ]);
  generarPDFTabla({
    titulo: 'Avances Generales · Votación Global (Nuestros vs. Externos)',
    subtitulo: 'Desglose de las 60 secciones electorales',
    columnas: ['Sección', 'Jefe de Sección', 'Prom.', 'Padrón Nuestro', 'V. Nuestros', 'V. Externos', 'Total Global', 'Pend.', '% Propio'],
    filas,
    nombreArchivo: 'Avances_Secciones_Cunduacan_2027.pdf'
  });
}

// ==========================================
// 1B. AVANCE POR PROMOTOR (100% = 15 SIMPATIZANTES)
// ==========================================
function calcularEstadisticasPromotores() {
  const referidosPorPromotor = new Map();
  cacheSimpatizantes.forEach(s => {
    if (s.es_externo) return;
    const ref = String(s.referencia || '').trim().toUpperCase();
    if (!ref) return;
    if (!referidosPorPromotor.has(ref)) {
      referidosPorPromotor.set(ref, []);
    }
    referidosPorPromotor.get(ref).push(s);
  });

  return cachePromotores.map(p => {
    const nombreNorm = String(p.nombre || '').trim().toUpperCase();
    const referidos = (referidosPorPromotor.get(nombreNorm) || []).slice().sort((a, b) =>
      String(a.nombre || '').localeCompare(String(b.nombre || ''))
    );
    const cantidad = referidos.length;
    const asistieron = referidos.filter(s => Boolean(s.asistio)).length;
    const faltantes = Math.max(0, META_SIMPATIZANTES_PROMOTOR - cantidad);
    const porcentaje = (cantidad / META_SIMPATIZANTES_PROMOTOR) * 100;
    return {
      ...p,
      referidos,
      cantidad,
      asistieron,
      faltantes,
      porcentaje
    };
  });
}

function obtenerAvancePromotoresFiltrados() {
  const listaCompleta = calcularEstadisticasPromotores();
  const fSec = (document.getElementById('filtro-ap-seccion')?.value || '').trim();
  const fBusq = (document.getElementById('filtro-ap-busqueda')?.value || '').trim().toUpperCase();
  const fEst = document.getElementById('filtro-ap-estado')?.value || 'todos';

  return listaCompleta
    .filter(p => {
      if (fSec && !String(p.seccion).includes(fSec)) return false;
      if (fBusq && !`${p.nombre} ${p.localidad}`.toUpperCase().includes(fBusq)) return false;
      if (fEst === 'cumplida' && p.cantidad < META_SIMPATIZANTES_PROMOTOR) return false;
      if (fEst === 'proceso' && (p.cantidad === 0 || p.cantidad >= META_SIMPATIZANTES_PROMOTOR)) return false;
      if (fEst === 'cero' && p.cantidad > 0) return false;
      return true;
    })
    .sort((a, b) => b.cantidad - a.cantidad || String(a.seccion).localeCompare(String(b.seccion)));
}

function toggleDetallePromotor(idPromotor) {
  const clave = String(idPromotor);
  if (promotoresExpandidos.has(clave)) {
    promotoresExpandidos.delete(clave);
  } else {
    promotoresExpandidos.add(clave);
  }
  renderizarAvancePromotores();
}

function renderizarAvancePromotores() {
  const tbody = document.getElementById('tabla-avance-promotores-body');
  if (!tbody) return;

  const listaCompleta = calcularEstadisticasPromotores();
  const totalPromotores = listaCompleta.length;
  const totalVinculados = listaCompleta.reduce((acc, p) => acc + p.cantidad, 0);
  const cumplidos = listaCompleta.filter(p => p.cantidad >= META_SIMPATIZANTES_PROMOTOR).length;
  const metaTotalGlobal = totalPromotores * META_SIMPATIZANTES_PROMOTOR;
  const pctGlobal = metaTotalGlobal > 0 ? ((totalVinculados / metaTotalGlobal) * 100).toFixed(1) : '0.0';

  document.getElementById('ap-kpi-total-promotores').textContent = totalPromotores;
  document.getElementById('ap-kpi-total-referidos').textContent = totalVinculados;
  document.getElementById('ap-kpi-cumplidos').textContent = `${cumplidos} / ${totalPromotores}`;
  document.getElementById('ap-kpi-porcentaje-global').textContent = `${pctGlobal}%`;
  document.getElementById('ap-barra-global').style.width = `${Math.min(100, Number(pctGlobal))}%`;

  const filtrados = obtenerAvancePromotoresFiltrados();
  const fSec = (document.getElementById('filtro-ap-seccion')?.value || '').trim();
  const fBusq = (document.getElementById('filtro-ap-busqueda')?.value || '').trim().toUpperCase();
  const fEst = document.getElementById('filtro-ap-estado')?.value || 'todos';
  const meta = paginarLista('avancePromotores', filtrados, `${fSec}|${fBusq}|${fEst}`);

  tbody.innerHTML = meta.itemsPagina.map(p => {
    const pctTexto = `${p.porcentaje.toFixed(1)}%`;
    const anchoBarra = Math.min(100, p.porcentaje).toFixed(1);
    const badgeClase = p.cantidad >= META_SIMPATIZANTES_PROMOTOR
      ? 'badge-verde'
      : (p.cantidad > 0 ? 'badge-morado' : 'badge-ambar');
    const estaExpandido = promotoresExpandidos.has(String(p.id));
    const pendientesPart = p.cantidad - p.asistieron;

    const filaPromotor = `
      <tr class="fila-promotor-click ${estaExpandido ? 'expandida' : ''}" onclick="toggleDetallePromotor(${p.id})" title="Haz clic para ver o ocultar el listado de simpatizantes">
        <td>
          <span class="indicador-expandir">${estaExpandido ? '▼' : '▶'}</span>
          <span class="badge badge-morado">${p.seccion}</span>
        </td>
        <td>
          <strong>${p.nombre}</strong>
          <div class="subtexto-participacion">${p.asistieron} de ${p.cantidad} participaron</div>
        </td>
        <td>${p.telefono || ''}</td>
        <td>${p.localidad || ''}</td>
        <td><span class="badge ${badgeClase}">${p.cantidad} / ${META_SIMPATIZANTES_PROMOTOR}</span></td>
        <td>${p.faltantes === 0 ? '<span style="color:var(--verde); font-weight:700;">Meta cumplida</span>' : p.faltantes}</td>
        <td>
          <div style="display:flex; align-items:center; gap:8px;">
            <div class="progreso-wrap" style="margin-top:0;"><div class="progreso-barra verde" style="width:${anchoBarra}%;"></div></div>
            <span style="font-size:0.82rem; font-weight:700;">${pctTexto}</span>
          </div>
        </td>
      </tr>
    `;

    if (!estaExpandido) return filaPromotor;

    const contenidoDetalle = p.referidos.length === 0
      ? `<p class="detalle-vacio">Este promotor aún no tiene simpatizantes registrados a su nombre.</p>`
      : `
        <div class="tabla-wrap">
          <table class="subtabla-detalle">
            <thead>
              <tr>
                <th>#</th>
                <th>Sección</th>
                <th>Nombre Completo</th>
                <th>Teléfono</th>
                <th>Localidad / Dirección</th>
                <th>Status de Participación</th>
              </tr>
            </thead>
            <tbody>
              ${p.referidos.map((s, idx) => `
                <tr>
                  <td><strong>${idx + 1}</strong></td>
                  <td><span class="badge badge-morado">${s.seccion}</span></td>
                  <td><strong>${s.nombre}</strong></td>
                  <td>${s.telefono || '-'}</td>
                  <td>${s.localidad || '-'}</td>
                  <td>
                    ${s.asistio
                      ? '<span class="badge badge-verde">✓ Participó</span>'
                      : '<span class="badge badge-ambar">Pendiente</span>'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;

    const filaDetalle = `
      <tr class="fila-detalle-promotor">
        <td colspan="7">
          <div class="panel-detalle-promotor">
            <div class="panel-detalle-header">
              <span>📋 Listado a nombre de <strong>${p.nombre}</strong></span>
              <div class="panel-detalle-badges">
                <span class="badge badge-morado">Total: ${p.cantidad}</span>
                <span class="badge badge-verde">Participaron: ${p.asistieron}</span>
                <span class="badge badge-ambar">Pendientes: ${pendientesPart}</span>
              </div>
            </div>
            ${contenidoDetalle}
          </div>
        </td>
      </tr>
    `;

    return filaPromotor + filaDetalle;
  }).join('');

  renderizarPaginacion('avancePromotores', tbody, meta);
}

function exportarExcelAvancePromotores() {
  const lista = obtenerAvancePromotoresFiltrados();
  const filasResumen = lista.map(p => ({
    Seccion: p.seccion,
    Promotor: p.nombre,
    Telefono: p.telefono || '',
    Localidad: p.localidad || '',
    Simpatizantes: p.cantidad,
    Participaron: p.asistieron,
    Pendientes_Participacion: p.cantidad - p.asistieron,
    Meta: META_SIMPATIZANTES_PROMOTOR,
    Faltantes_Meta: p.faltantes,
    Porcentaje_Avance: `${p.porcentaje.toFixed(1)}%`
  }));

  const filasDetalle = [];
  lista.forEach(p => {
    if (p.referidos.length === 0) {
      filasDetalle.push({
        Promotor: p.nombre,
        Seccion_Promotor: p.seccion,
        No: 0,
        Simpatizante: 'SIN REGISTROS',
        Seccion_Simpatizante: '',
        Telefono: '',
        Localidad: '',
        Status_Participacion: ''
      });
    } else {
      p.referidos.forEach((s, idx) => {
        filasDetalle.push({
          Promotor: p.nombre,
          Seccion_Promotor: p.seccion,
          No: idx + 1,
          Simpatizante: s.nombre,
          Seccion_Simpatizante: s.seccion,
          Telefono: s.telefono || '',
          Localidad: s.localidad || '',
          Status_Participacion: s.asistio ? 'PARTICIPO' : 'PENDIENTE'
        });
      });
    }
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filasResumen), 'Resumen_Promotores');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filasDetalle), 'Detalle_Por_Promotor');
  XLSX.writeFile(wb, 'Avance_Por_Promotor_Cunduacan_2027.xlsx');
}

async function exportarPDFAvancePromotores() {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    alert('La librería PDF aún está cargando. Intenta de nuevo en un segundo.');
    return;
  }

  const logos = await obtenerLogosPDF();
  const lista = obtenerAvancePromotoresFiltrados();
  const totalSimp = lista.reduce((acc, p) => acc + p.cantidad, 0);
  const totalPart = lista.reduce((acc, p) => acc + p.asistieron, 0);

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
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
  doc.text('Cunduacán 2027 · Avance por Promotor y Listado de Participación', anchoPagina / 2, 10, { align: 'center' });

  doc.setTextColor(88, 28, 135);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Meta: 15 = 100%  |  Promotores: ${lista.length}  |  Simpatizantes: ${totalSimp}  |  Participaron: ${totalPart}  |  Generado: ${fechaHora}`,
    anchoPagina / 2,
    16.5,
    { align: 'center' }
  );

  const filasCuerpo = [];
  const metaFilas = [];

  lista.forEach(p => {
    filasCuerpo.push([
      `Sec. ${p.seccion}`,
      `PROMOTOR: ${p.nombre}`,
      p.telefono || '-',
      p.localidad || '-',
      `${p.cantidad} / ${META_SIMPATIZANTES_PROMOTOR}`,
      p.faltantes === 0 ? 'Cumplida' : String(p.faltantes),
      `${p.porcentaje.toFixed(1)}% (${p.asistieron} part.)`
    ]);
    metaFilas.push({ tipo: 'promotor' });

    if (p.referidos.length === 0) {
      filasCuerpo.push([
        '',
        '   Sin simpatizantes registrados a su nombre',
        '',
        '',
        '',
        '',
        ''
      ]);
      metaFilas.push({ tipo: 'vacio' });
    } else {
      p.referidos.forEach((s, idx) => {
        filasCuerpo.push([
          `   #${idx + 1} (Sec. ${s.seccion})`,
          `   • ${s.nombre}`,
          s.telefono || '-',
          s.localidad || '-',
          '',
          '',
          s.asistio ? 'PARTICIPÓ' : 'PENDIENTE'
        ]);
        metaFilas.push({ tipo: 'simpatizante', asistio: Boolean(s.asistio) });
      });
    }
  });

  doc.autoTable({
    head: [['Sección / #', 'Promotor / Simpatizante', 'Teléfono', 'Localidad / Dirección', 'Meta', 'Faltantes', 'Avance / Participación']],
    body: filasCuerpo,
    startY: 28,
    theme: 'grid',
    styles: {
      fontSize: 7.8,
      cellPadding: 2.3,
      textColor: [31, 41, 55],
      lineColor: [233, 213, 255],
      lineWidth: 0.2
    },
    headStyles: {
      fillColor: [107, 33, 168],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8
    },
    didParseCell: (data) => {
      if (data.section !== 'body') return;
      const meta = metaFilas[data.row.index];
      if (!meta) return;

      if (meta.tipo === 'promotor') {
        data.cell.styles.fillColor = [243, 232, 255];
        data.cell.styles.textColor = [59, 7, 100];
        data.cell.styles.fontStyle = 'bold';
      } else if (meta.tipo === 'vacio') {
        data.cell.styles.fillColor = [255, 255, 255];
        data.cell.styles.textColor = [107, 114, 128];
        data.cell.styles.fontStyle = 'italic';
      } else if (meta.tipo === 'simpatizante') {
        data.cell.styles.fillColor = [255, 255, 255];
        if (data.column.index === 6) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = meta.asistio ? [21, 128, 61] : [180, 83, 9];
        }
      }
    },
    margin: { left: 14, right: 14, bottom: 16 },
    didDrawPage: (data) => {
      const totalPaginas = doc.internal.getNumberOfPages();
      const altoPagina = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(107, 114, 128);
      doc.text(
        `Organización Territorial Cunduacán · Página ${data.pageNumber} de ${totalPaginas}`,
        anchoPagina - 14,
        altoPagina - 7,
        { align: 'right' }
      );
    }
  });

  doc.save('Avance_Por_Promotor_Detallado_Cunduacan_2027.pdf');
}

// ==========================================
// 2. SIMPATIZANTES, PASE DE LISTA Y VOTO EXTERNO
// ==========================================
async function cargarSimpatizantes() {
  if (esCapturista() || esCoordZona()) return;

  if (esPaseLista()) {
    if (!usuarioActual.seccion_asignada) {
      cacheSimpatizantes = [];
      renderizarPaseLista();
      return;
    }
    const res = await fetch(`/api/simpatizantes/${encodeURIComponent(usuarioActual.seccion_asignada)}?basico=1`);
    if (res.ok) {
      cacheSimpatizantes = await res.json();
      renderizarPaseLista();
    }
    return;
  }

  const res = await fetch('/api/simpatizantes-todos');
  if (res.ok) {
    cacheSimpatizantes = await res.json();
    renderizarSimpatizantes();
    renderizarPaseLista();
    renderizarPromotores();
    renderizarAvancePromotores();
  }
}

function obtenerSimpatizantesFiltrados() {
  const fSec = (document.getElementById('filtro-simp-seccion')?.value || '').trim();
  const fBusq = (document.getElementById('filtro-simp-busqueda')?.value || '').trim().toUpperCase();
  const fOrig = document.getElementById('filtro-simp-origen')?.value || 'todos';
  const fAsis = document.getElementById('filtro-simp-asistencia')?.value || 'todos';

  return cacheSimpatizantes.filter(s => {
    if (fSec && !String(s.seccion).includes(fSec)) return false;
    if (fOrig === 'propios' && s.es_externo) return false;
    if (fOrig === 'externos' && !s.es_externo) return false;
    if (fAsis === 'si' && !s.asistio) return false;
    if (fAsis === 'no' && s.asistio) return false;
    if (fBusq) {
      const texto = `${s.nombre} ${s.curp || ''} ${s.clave_elector || ''} ${s.localidad} ${s.referencia} ${s.telefono}`.toUpperCase();
      if (!texto.includes(fBusq)) return false;
    }
    return true;
  });
}

function renderizarSimpatizantes() {
  const tbody = document.getElementById('tabla-simpatizantes-body');
  if (!tbody) return;

  const filtrados = obtenerSimpatizantesFiltrados();
  document.getElementById('contador-simpatizantes').textContent = filtrados.length;

  const fSec = (document.getElementById('filtro-simp-seccion')?.value || '').trim();
  const fBusq = (document.getElementById('filtro-simp-busqueda')?.value || '').trim().toUpperCase();
  const fOrig = document.getElementById('filtro-simp-origen')?.value || 'todos';
  const fAsis = document.getElementById('filtro-simp-asistencia')?.value || 'todos';
  const meta = paginarLista('simpatizantes', filtrados, `${fSec}|${fBusq}|${fOrig}|${fAsis}`);

  tbody.innerHTML = meta.itemsPagina.map(s => `
    <tr>
      <td>
        <input type="checkbox" ${s.asistio ? 'checked' : ''} onchange="toggleAsistencia(${s.id}, this.checked)" style="width:18px; height:18px; accent-color: var(--morado-principal); cursor:pointer;" />
      </td>
      <td><span class="badge badge-morado">${s.seccion}</span></td>
      <td>
        ${s.es_externo
          ? '<span class="badge badge-ambar">Externo</span>'
          : '<span class="badge badge-verde">Nuestro</span>'}
      </td>
      <td><strong>${s.nombre}</strong></td>
      <td style="font-family:monospace; font-size:0.84rem;">${s.curp || '-'}</td>
      <td style="font-family:monospace; font-size:0.84rem;">${s.clave_elector || '-'}</td>
      <td>${s.telefono || ''}</td>
      <td>${s.localidad || ''}</td>
      <td>${s.referencia || ''}</td>
      <td class="no-print">
        <button type="button" class="btn btn-sm btn-editar" onclick="editarSimpatizante(${s.id})">Editar</button>
        <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarSimpatizante(${s.id})">Eliminar</button>
      </td>
    </tr>
  `).join('');

  renderizarPaginacion('simpatizantes', tbody, meta);
}

async function registrarVotoExternoRapido(e) {
  e.preventDefault();
  if (guardandoVotoExterno) return;

  const inputNombre = document.getElementById('pl-ext-nombre');
  const inputSeccion = document.getElementById('pl-ext-seccion');
  const btnGuardar = document.getElementById('btn-guardar-voto-externo');

  const nombreCrudo = String(inputNombre?.value || '').trim();
  if (!nombreCrudo) return;

  if (tieneAcentos(nombreCrudo)) {
    mostrarEstadoINE(
      'votoExterno',
      'No se permiten acentos en nombres ni apellidos (igual que en la credencial INE). Escríbelo sin acentos.',
      'error'
    );
    if (inputNombre) {
      inputNombre.value = quitarAcentosPreservandoEnie(nombreCrudo);
      inputNombre.focus();
    }
    return;
  }

  const nombre = quitarAcentosPreservandoEnie(nombreCrudo).trim();
  const seccion = esPaseLista()
    ? String(usuarioActual?.seccion_asignada || '').trim()
    : String(inputSeccion?.value || '').trim();

  if (!esPaseLista() && !seccion) {
    mostrarEstadoINE('votoExterno', 'Indica la sección electoral en la que vota el ciudadano externo.', 'alerta');
    if (inputSeccion) inputSeccion.focus();
    return;
  }

  guardandoVotoExterno = true;
  if (btnGuardar) btnGuardar.disabled = true;

  try {
    const res = await fetch('/api/simpatizantes/externo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombre,
        seccion,
        rol: usuarioActual ? usuarioActual.rol : '',
        seccion_asignada: usuarioActual ? usuarioActual.seccion_asignada : ''
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data.yaEnLista) {
        const filtroNombre = document.getElementById('pl-filtro-nombre');
        if (filtroNombre) filtroNombre.value = nombre;
        renderizarPaseLista();
        mostrarEstadoINE('votoExterno', data.error, 'alerta');
      } else {
        mostrarEstadoINE('votoExterno', data.error || 'No se pudo registrar el voto externo.', 'error');
      }
      return;
    }

    if (inputNombre) inputNombre.value = '';
    mostrarEstadoINE(
      'votoExterno',
      `✓ Voto externo registrado: ${data.registro?.nombre || nombre.toUpperCase()}.`,
      'ok'
    );

    await cargarSimpatizantes();
    if (esSuperUsuario()) await cargarAvances();
  } catch {
    mostrarEstadoINE('votoExterno', 'Error de conexión al registrar voto externo.', 'error');
  } finally {
    guardandoVotoExterno = false;
    if (btnGuardar) btnGuardar.disabled = false;
  }
}

function obtenerPaseListaFiltrado() {
  const fSec = (document.getElementById('pl-filtro-seccion')?.value || '').trim();
  const fNom = quitarAcentosPreservandoEnie(document.getElementById('pl-filtro-nombre')?.value || '').trim().toUpperCase();
  const fOrig = document.getElementById('pl-filtro-origen')?.value || 'todos';
  const fEst = document.getElementById('pl-filtro-estado')?.value || 'todos';

  return cacheSimpatizantes.filter(s => {
    if (esPaseLista()) {
      if (usuarioActual.seccion_asignada && String(s.seccion) !== String(usuarioActual.seccion_asignada)) {
        return false;
      }
      if (fNom && !String(s.nombre || '').toUpperCase().includes(fNom)) {
        return false;
      }
      return true;
    }

    if (fSec && !String(s.seccion).includes(fSec)) return false;
    if (fOrig === 'propios' && s.es_externo) return false;
    if (fOrig === 'externos' && !s.es_externo) return false;
    if (fEst === 'si' && !s.asistio) return false;
    if (fEst === 'no' && s.asistio) return false;
    if (fNom) {
      const textoBusqueda = `${s.nombre} ${s.localidad || ''}`;
      if (!textoBusqueda.toUpperCase().includes(fNom)) return false;
    }
    return true;
  });
}

function renderizarPaseLista() {
  const tbody = document.getElementById('tabla-pase-lista-body');
  if (!tbody) return;

  const tabla = tbody.closest('table');
  const thead = tabla ? tabla.querySelector('thead') : null;
  const soloBasicoPaseLista = esPaseLista();

  if (thead) {
    if (soloBasicoPaseLista) {
      thead.innerHTML = `
        <tr>
          <th>Nombre Completo</th>
          <th>Confirmación</th>
        </tr>
      `;
    } else {
      thead.innerHTML = `
        <tr>
          <th>Status</th>
          <th>Sección</th>
          <th>Origen</th>
          <th>Nombre Completo</th>
          <th>Localidad</th>
          <th>Promotor / Referencia</th>
          <th>Acción</th>
        </tr>
      `;
    }
  }

  const filtrados = obtenerPaseListaFiltrado();

  if (soloBasicoPaseLista) {
    const fNom = quitarAcentosPreservandoEnie(document.getElementById('pl-filtro-nombre')?.value || '').trim().toUpperCase();
    const secFija = String(usuarioActual.seccion_asignada || '');
    const meta = paginarLista('paseLista', filtrados, `${secFija}|${fNom}`);

    tbody.innerHTML = meta.itemsPagina.map(s => `
      <tr>
        <td class="celda-nombre-pl"><strong>${s.nombre}</strong></td>
        <td>
          ${s.asistio
            ? '<button type="button" class="btn btn-sm btn-gris" disabled style="opacity:0.78; cursor:not-allowed;">🔒 Confirmado</button>'
            : `<button type="button" class="btn btn-sm btn-verde" onclick="toggleAsistencia(${s.id}, true)">✓ Confirmar</button>`}
        </td>
      </tr>
    `).join('');
    renderizarPaginacion('paseLista', tbody, meta);
    return;
  }

  const propios = filtrados.filter(s => !s.es_externo);
  const externos = filtrados.filter(s => Boolean(s.es_externo));

  const propiosAsistieron = propios.filter(s => s.asistio).length;
  const externosAsistieron = externos.filter(s => s.asistio).length;
  const totalGlobal = propiosAsistieron + externosAsistieron;
  const pendientesPropios = propios.filter(s => !s.asistio).length;

  const plGlobalEl = document.getElementById('pl-global');
  const plAsisEl = document.getElementById('pl-asistieron');
  const plExtEl = document.getElementById('pl-externos');
  const plPendEl = document.getElementById('pl-pendientes');
  if (plGlobalEl) plGlobalEl.textContent = totalGlobal;
  if (plAsisEl) plAsisEl.textContent = propiosAsistieron;
  if (plExtEl) plExtEl.textContent = externosAsistieron;
  if (plPendEl) plPendEl.textContent = pendientesPropios;

  const fSec = (document.getElementById('pl-filtro-seccion')?.value || '').trim();
  const fNom = quitarAcentosPreservandoEnie(document.getElementById('pl-filtro-nombre')?.value || '').trim().toUpperCase();
  const fOrig = document.getElementById('pl-filtro-origen')?.value || 'todos';
  const fEst = document.getElementById('pl-filtro-estado')?.value || 'todos';
  const meta = paginarLista('paseLista', filtrados, `${fSec}|${fNom}|${fOrig}|${fEst}`);

  tbody.innerHTML = meta.itemsPagina.map(s => `
    <tr>
      <td>
        ${s.asistio
          ? '<span class="badge badge-verde">Asistió</span>'
          : '<span class="badge badge-ambar">Pendiente</span>'}
      </td>
      <td><span class="badge badge-morado">${s.seccion}</span></td>
      <td>
        ${s.es_externo
          ? '<span class="badge badge-ambar">Externo</span>'
          : '<span class="badge badge-verde">Nuestro</span>'}
      </td>
      <td><strong>${s.nombre}</strong></td>
      <td>${s.localidad || ''}</td>
      <td>${s.referencia || ''}</td>
      <td>
        <button type="button" class="btn btn-sm ${s.asistio ? 'btn-gris' : 'btn-verde'}" onclick="toggleAsistencia(${s.id}, ${!s.asistio})">
          ${s.asistio ? 'Desmarcar' : '✓ Confirmar Asistencia'}
        </button>
      </td>
    </tr>
  `).join('');

  renderizarPaginacion('paseLista', tbody, meta);
}

function exportarExcelPaseLista() {
  if (esPaseLista()) return;

  const datos = obtenerPaseListaFiltrado().map(s => ({
    Estado: s.asistio ? 'ASISTIO' : 'PENDIENTE',
    Origen: s.es_externo ? 'EXTERNO' : 'NUESTRO',
    Seccion: s.seccion,
    Nombre: s.nombre,
    CURP: s.curp || '',
    Clave_Elector: s.clave_elector || '',
    Localidad: s.localidad || '',
    Referencia: s.referencia || ''
  }));

  const ws = XLSX.utils.json_to_sheet(datos);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Pase_de_Lista');
  XLSX.writeFile(wb, 'Pase_de_Lista_Cunduacan_2027.xlsx');
}

function exportarPDFPaseLista() {
  if (esPaseLista()) return;

  const filas = obtenerPaseListaFiltrado().map(s => [
    s.asistio ? 'ASISTIÓ' : 'PENDIENTE',
    s.es_externo ? 'EXTERNO' : 'NUESTRO',
    s.seccion,
    s.nombre,
    s.localidad || '-',
    s.referencia || '-'
  ]);
  generarPDFTabla({
    titulo: 'Pase de Lista · Control de Asistencia (Nuestros y Externos)',
    subtitulo: 'Padrón de verificación territorial',
    columnas: ['Status', 'Origen', 'Sección', 'Nombre Completo', 'Localidad', 'Promotor / Referencia'],
    filas,
    nombreArchivo: 'Pase_de_Lista_Cunduacan_2027.pdf'
  });
}

async function guardarSimpatizante(e) {
  e.preventDefault();
  const nombreVal = document.getElementById('simp-nombre').value;
  if (tieneAcentos(nombreVal)) {
    alert('No se permiten acentos en nombres ni apellidos (igual que en la credencial INE).');
    return;
  }

  const id = document.getElementById('simp-id').value;
  const payload = {
    nombre: quitarAcentosPreservandoEnie(nombreVal),
    curp: document.getElementById('simp-curp').value,
    clave_elector: document.getElementById('simp-clave-elector').value,
    telefono: document.getElementById('simp-telefono').value,
    seccion: document.getElementById('simp-seccion').value,
    localidad: document.getElementById('simp-localidad').value,
    referencia: document.getElementById('simp-referencia').value
  };

  const url = id ? `/api/simpatizantes/${id}/editar` : '/api/simpatizantes';
  const method = id ? 'PATCH' : 'POST';

  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (res.ok) {
    resetFormSimpatizante();
    if (esCapturista()) {
      mostrarEstadoINE('simpatizante', 'Simpatizante guardado correctamente. Listo para el siguiente registro.', 'ok');
    } else {
      await cargarSimpatizantes();
      if (esSuperUsuario()) await cargarAvances();
    }
  } else {
    const data = await res.json().catch(() => ({}));
    alert(data.error || 'Error al guardar simpatizante.');
  }
}

function editarSimpatizante(id) {
  const s = cacheSimpatizantes.find(item => item.id === id);
  if (!s) return;
  desbloquearCamposINE(['simp-nombre', 'simp-curp', 'simp-clave-elector', 'simp-seccion', 'simp-localidad']);
  document.getElementById('simp-id').value = s.id;
  document.getElementById('simp-nombre').value = s.nombre;
  document.getElementById('simp-curp').value = s.curp || '';
  document.getElementById('simp-clave-elector').value = s.clave_elector || '';
  document.getElementById('simp-telefono').value = s.telefono || '';
  document.getElementById('simp-seccion').value = s.seccion;
  document.getElementById('simp-localidad').value = s.localidad || '';
  document.getElementById('simp-referencia').value = s.referencia || '';
  document.getElementById('titulo-form-simp').textContent = 'Editar Simpatizante';
  document.getElementById('btn-cancelar-simp').classList.remove('oculto');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetFormSimpatizante() {
  document.getElementById('form-simpatizante').reset();
  desbloquearCamposINE(['simp-nombre', 'simp-curp', 'simp-clave-elector', 'simp-seccion', 'simp-localidad']);
  document.getElementById('simp-id').value = '';
  document.getElementById('titulo-form-simp').textContent = 'Registrar Simpatizante';
  document.getElementById('btn-cancelar-simp').classList.add('oculto');
  document.getElementById('estado-ine-simpatizante').classList.add('oculto');
}

async function toggleAsistencia(id, asistio) {
  const item = cacheSimpatizantes.find(s => s.id === id);

  if (!esSuperUsuario()) {
    if (item && item.asistio) return;
    if (!asistio) return;

    const nombreComp = item ? item.nombre : 'este simpatizante';
    const seccionComp = item ? item.seccion : (usuarioActual.seccion_asignada || '');
    const confirmado = confirm(
      `¿Confirmar la asistencia de "${nombreComp}" (Sección ${seccionComp})?\n\nUna vez confirmada, el registro quedará bloqueado.`
    );
    if (!confirmado) return;
  }

  const res = await fetch(`/api/simpatizantes/${id}/asistencia`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      asistio: Boolean(asistio),
      rol: usuarioActual ? usuarioActual.rol : '',
      seccion_asignada: usuarioActual ? usuarioActual.seccion_asignada : ''
    })
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    alert(data.error || 'No se pudo actualizar el estatus.');
    await cargarSimpatizantes();
    return;
  }

  if (item) item.asistio = Boolean(asistio);
  renderizarSimpatizantes();
  renderizarPaseLista();
  renderizarAvancePromotores();
  if (esSuperUsuario()) cargarAvances();
}

async function eliminarSimpatizante(id) {
  if (!confirm('¿Eliminar este simpatizante?')) return;
  const res = await fetch(`/api/simpatizantes/${id}`, { method: 'DELETE' });
  if (res.ok) {
    await cargarSimpatizantes();
    if (esSuperUsuario()) await cargarAvances();
  }
}

function descargarPlantillaSimpatizantes() {
  const ejemplo = [
    {
      Seccion: '0615',
      Nombre: 'PEREZ LOPEZ JUAN',
      CURP: 'PELJ850412HTCRRN09',
      Clave_Elector: 'PRLPJN85041227H100',
      Telefono: '9141234567',
      Localidad: 'R/A. HUIMANGO 1RA',
      Referencia: 'GOMEZ MARIA',
      Asistio: 'NO'
    }
  ];
  const ws = XLSX.utils.json_to_sheet(ejemplo);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Plantilla');
  XLSX.writeFile(wb, 'Plantilla_Simpatizantes.xlsx');
}

function exportarExcelSimpatizantes() {
  const datos = obtenerSimpatizantesFiltrados().map(s => ({
    Seccion: s.seccion,
    Origen: s.es_externo ? 'EXTERNO' : 'NUESTRO',
    Nombre: s.nombre,
    CURP: s.curp || '',
    Clave_Elector: s.clave_elector || '',
    Telefono: s.telefono || '',
    Localidad: s.localidad || '',
    Referencia: s.referencia || '',
    Asistio: s.asistio ? 'SI' : 'NO'
  }));
  const ws = XLSX.utils.json_to_sheet(datos);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Simpatizantes');
  XLSX.writeFile(wb, 'Simpatizantes_Cunduacan_2027.xlsx');
}

function exportarPDFSimpatizantes() {
  const filas = obtenerSimpatizantesFiltrados().map(s => [
    s.seccion,
    s.es_externo ? 'EXTERNO' : 'NUESTRO',
    s.nombre,
    s.curp || '-',
    s.clave_elector || '-',
    s.telefono || '-',
    s.localidad || '-',
    s.referencia || '-',
    s.asistio ? 'SÍ' : 'NO'
  ]);
  generarPDFTabla({
    titulo: 'Base de Datos de Simpatizantes',
    subtitulo: 'Padrón electoral municipal (Nuestros y Externos)',
    columnas: ['Sección', 'Origen', 'Nombre Completo', 'CURP', 'Clave Elector', 'Teléfono', 'Localidad', 'Promotor / Ref.', 'Asistió'],
    filas,
    nombreArchivo: 'Simpatizantes_Cunduacan_2027.pdf'
  });
}

async function importarExcelSimpatizantes(e) {
  const archivo = e.target.files[0];
  if (!archivo) return;
  const buffer = await archivo.arrayBuffer();
  const wb = XLSX.read(buffer);
  const hoja = wb.Sheets[wb.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json(hoja);

  const registros = filas.map(f => ({
    nombre: f.Nombre || f.nombre || f.NOMBRE,
    curp: f.CURP || f.curp || f.Curp || '',
    clave_elector: f.Clave_Elector || f.clave_elector || f['Clave de Elector'] || f.CLAVE_ELECTOR || '',
    telefono: f.Telefono || f.telefono || f.TELEFONO || '',
    seccion: f.Seccion || f.seccion || f.SECCION,
    localidad: f.Localidad || f.localidad || f.LOCALIDAD || '',
    referencia: f.Referencia || f.referencia || f.REFERENCIA || '',
    asistio: String(f.Asistio || f.asistio || '').toUpperCase() === 'SI'
  }));

  const res = await fetch('/api/simpatizantes/importar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ registros })
  });
  const data = await res.json();
  alert(data.mensaje || data.error);
  e.target.value = '';
  await cargarSimpatizantes();
  if (esSuperUsuario()) await cargarAvances();
}

// ==========================================
// 3. PROMOTORES
// ==========================================
async function cargarPromotores() {
  const res = await fetch('/api/promotores');
  if (res.ok) {
    cachePromotores = await res.json();
    actualizarDatalistPromotores();
    if (!esCapturista()) {
      renderizarPromotores();
      renderizarAvancePromotores();
    }
  }
}

function actualizarDatalistPromotores() {
  const dl = document.getElementById('lista-promotores-registrados');
  if (!dl) return;
  dl.innerHTML = cachePromotores.map(p => `<option value="${p.nombre}"></option>`).join('');
}

function obtenerPromotoresFiltrados() {
  const fSec = (document.getElementById('filtro-prom-seccion')?.value || '').trim();
  const fBusq = (document.getElementById('filtro-prom-busqueda')?.value || '').trim().toUpperCase();

  return cachePromotores.filter(p => {
    if (fSec && !String(p.seccion).includes(fSec)) return false;
    if (fBusq && !`${p.nombre} ${p.localidad}`.toUpperCase().includes(fBusq)) return false;
    return true;
  });
}

function renderizarPromotores() {
  const tbody = document.getElementById('tabla-promotores-body');
  if (!tbody) return;

  const filtrados = obtenerPromotoresFiltrados();
  document.getElementById('contador-promotores').textContent = filtrados.length;

  const fSec = (document.getElementById('filtro-prom-seccion')?.value || '').trim();
  const fBusq = (document.getElementById('filtro-prom-busqueda')?.value || '').trim().toUpperCase();
  const meta = paginarLista('promotores', filtrados, `${fSec}|${fBusq}`);

  tbody.innerHTML = meta.itemsPagina.map(p => {
    const nombreProm = String(p.nombre || '').trim().toUpperCase();
    const totalReferidos = cacheSimpatizantes.filter(
      s => !s.es_externo && String(s.referencia || '').trim().toUpperCase() === nombreProm
    ).length;

    return `
      <tr>
        <td><span class="badge badge-morado">${p.seccion}</span></td>
        <td><strong>${p.nombre}</strong></td>
        <td>${p.telefono || ''}</td>
        <td>${p.localidad || ''}</td>
        <td><span class="badge badge-verde">${totalReferidos} / ${META_SIMPATIZANTES_PROMOTOR}</span></td>
        <td class="no-print">
          <button type="button" class="btn btn-sm btn-editar" onclick="editarPromotor(${p.id})">Editar</button>
          <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarPromotor(${p.id})">Eliminar</button>
        </td>
      </tr>
    `;
  }).join('');

  renderizarPaginacion('promotores', tbody, meta);
}

async function guardarPromotor(e) {
  e.preventDefault();
  const nombreVal = document.getElementById('prom-nombre').value;
  if (tieneAcentos(nombreVal)) {
    alert('No se permiten acentos en nombres ni apellidos (igual que en la credencial INE).');
    return;
  }

  const id = document.getElementById('prom-id').value;
  const payload = {
    nombre: quitarAcentosPreservandoEnie(nombreVal),
    telefono: document.getElementById('prom-telefono').value,
    seccion: document.getElementById('prom-seccion').value,
    localidad: document.getElementById('prom-localidad').value
  };

  const url = id ? `/api/promotores/${id}/editar` : '/api/promotores';
  const method = id ? 'PATCH' : 'POST';

  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (res.ok) {
    resetFormPromotor();
    await cargarPromotores();
    if (esCapturista()) {
      mostrarEstadoINE('promotor', 'Promotor guardado correctamente. Listo para el siguiente registro.', 'ok');
    } else if (esSuperUsuario()) {
      renderizarAvances();
    }
  } else {
    const data = await res.json().catch(() => ({}));
    alert(data.error || 'Error al guardar promotor.');
  }
}

function editarPromotor(id) {
  const p = cachePromotores.find(item => item.id === id);
  if (!p) return;
  desbloquearCamposINE(['prom-nombre', 'prom-seccion', 'prom-localidad']);
  document.getElementById('prom-id').value = p.id;
  document.getElementById('prom-nombre').value = p.nombre;
  document.getElementById('prom-telefono').value = p.telefono || '';
  document.getElementById('prom-seccion').value = p.seccion;
  document.getElementById('prom-localidad').value = p.localidad || '';
  document.getElementById('titulo-form-prom').textContent = 'Editar Promotor';
  document.getElementById('btn-cancelar-prom').classList.remove('oculto');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetFormPromotor() {
  document.getElementById('form-promotor').reset();
  desbloquearCamposINE(['prom-nombre', 'prom-seccion', 'prom-localidad']);
  document.getElementById('prom-id').value = '';
  document.getElementById('titulo-form-prom').textContent = 'Registrar Promotor';
  document.getElementById('btn-cancelar-prom').classList.add('oculto');
  document.getElementById('estado-ine-promotor').classList.add('oculto');
}

async function eliminarPromotor(id) {
  if (!confirm('¿Eliminar este promotor?')) return;
  const res = await fetch(`/api/promotores/${id}`, { method: 'DELETE' });
  if (res.ok) {
    await cargarPromotores();
    if (esSuperUsuario()) renderizarAvances();
  }
}

function exportarExcelPromotores() {
  const datos = obtenerPromotoresFiltrados().map(p => {
    const nombreProm = String(p.nombre || '').trim().toUpperCase();
    const totalReferidos = cacheSimpatizantes.filter(
      s => !s.es_externo && String(s.referencia || '').trim().toUpperCase() === nombreProm
    ).length;
    return {
      Seccion: p.seccion,
      Nombre: p.nombre,
      Telefono: p.telefono || '',
      Localidad: p.localidad || '',
      Simpatizantes: totalReferidos
    };
  });
  const ws = XLSX.utils.json_to_sheet(datos);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Promotores');
  XLSX.writeFile(wb, 'Promotores_Cunduacan_2027.xlsx');
}

function exportarPDFPromotores() {
  const filas = obtenerPromotoresFiltrados().map(p => {
    const nombreProm = String(p.nombre || '').trim().toUpperCase();
    const totalReferidos = cacheSimpatizantes.filter(
      s => !s.es_externo && String(s.referencia || '').trim().toUpperCase() === nombreProm
    ).length;
    return [
      p.seccion,
      p.nombre,
      p.telefono || '-',
      p.localidad || '-',
      `${totalReferidos} / ${META_SIMPATIZANTES_PROMOTOR}`
    ];
  });
  generarPDFTabla({
    titulo: 'Base de Datos de Promotores',
    subtitulo: 'Red de promoción territorial',
    columnas: ['Sección', 'Nombre del Promotor', 'Teléfono', 'Localidad', 'Simpatizantes'],
    filas,
    nombreArchivo: 'Promotores_Cunduacan_2027.pdf'
  });
}

async function importarExcelPromotores(e) {
  const archivo = e.target.files[0];
  if (!archivo) return;
  const buffer = await archivo.arrayBuffer();
  const wb = XLSX.read(buffer);
  const hoja = wb.Sheets[wb.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json(hoja);

  const registros = filas.map(f => ({
    nombre: f.Nombre || f.nombre || f.NOMBRE,
    telefono: f.Telefono || f.telefono || f.TELEFONO || '',
    seccion: f.Seccion || f.seccion || f.SECCION,
    localidad: f.Localidad || f.localidad || f.LOCALIDAD || ''
  }));

  const res = await fetch('/api/promotores/importar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ registros })
  });
  const data = await res.json();
  alert(data.mensaje || data.error);
  e.target.value = '';
  await cargarPromotores();
}

// --- FIN DE LA PARTE 1 DE 2 (PEGAR PARTE 2 JUSTO DEBAJO) ---
// ==========================================
// 4A. CONFIGURACIÓN TERRITORIAL DE ZONAS, RUTAS Y CARTOGRAFÍA GEOJSON
// ==========================================
async function verificarEstadoGeoJSON() {
  const estadoEl = document.getElementById('estado-geojson-mapa');
  const btnQuitar = document.getElementById('btn-quitar-geojson-mapa');
  try {
    const res = await fetch('/api/mapa/geojson');
    if (!res.ok) return;
    const data = await res.json();
    if (data.ok && data.geojson) {
      cacheGeoJSONMapa = data.geojson;
      if (estadoEl) {
        estadoEl.textContent = `Cargado (${data.total_secciones} secciones de Cunduacán listas)`;
        estadoEl.style.color = 'var(--verde)';
      }
      if (btnQuitar) {
        if (data.origen === 'bd') btnQuitar.classList.remove('oculto');
        else btnQuitar.classList.add('oculto');
      }
    } else {
      cacheGeoJSONMapa = null;
      if (estadoEl) {
        estadoEl.textContent = 'Sin cargar (sube un .geojson WGS84 de Tabasco o Cunduacán)';
        estadoEl.style.color = 'var(--texto-suave)';
      }
      if (btnQuitar) btnQuitar.classList.add('oculto');
    }
  } catch (err) {
    console.error('Error al verificar GeoJSON:', err);
  }
}

async function subirGeoJSONMapa(e) {
  const archivo = e.target.files && e.target.files[0];
  if (!archivo) return;

  const estadoEl = document.getElementById('estado-geojson-mapa');
  if (estadoEl) {
    estadoEl.textContent = 'Procesando y filtrando las 60 secciones de Cunduacán...';
    estadoEl.style.color = 'var(--morado-principal)';
  }

  try {
    const texto = await archivo.text();
    const objeto = JSON.parse(texto);

    const res = await fetch('/api/mapa/geojson', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ geojson: objeto })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(data.error || 'No se pudo cargar el archivo GeoJSON.');
      await verificarEstadoGeoJSON();
      return;
    }

    alert(data.mensaje || 'Cartografía GeoJSON cargada correctamente.');
    await verificarEstadoGeoJSON();
    if (cacheMiZona && mapaLeafletMiZona) {
      renderizarMapaMiZona();
    }
  } catch (err) {
    console.error(err);
    alert('El archivo seleccionado no es un JSON/GeoJSON válido.');
    await verificarEstadoGeoJSON();
  } finally {
    e.target.value = '';
  }
}

async function eliminarGeoJSONMapa() {
  if (!confirm('¿Eliminar la cartografía GeoJSON guardada en el servidor?')) return;
  const res = await fetch('/api/mapa/geojson', { method: 'DELETE' });
  if (res.ok) {
    cacheGeoJSONMapa = null;
    await verificarEstadoGeoJSON();
    if (mapaLeafletMiZona && capaGeoJSONMiZona) {
      mapaLeafletMiZona.removeLayer(capaGeoJSONMiZona);
      capaGeoJSONMiZona = null;
      capasPorSeccionMapa.clear();
    }
  }
}

async function cargarZonasConfig() {
  const res = await fetch('/api/zonas-config');
  if (res.ok) {
    cacheZonasConfig = await res.json();
    poblarSelectorZonasConfig();
    renderizarTablaZonasConfig();
    renderizarEditorConfigZona();
    const rol = document.getElementById('est-rol')?.value || 'Coordinador Regional';
    if (rol === 'Coordinador Regional') {
      renderizarChipsZonasRegional();
    } else {
      poblarZonasDisponiblesEstructura(true);
    }
  }
}

function obtenerOcupacionOtrasZonas(zonaActual) {
  const rutasOtrasZonas = new Map();
  const seccionesOtrasZonas = new Map();

  cacheZonasConfig.forEach(cfg => {
    if (Number(cfg.zona) === Number(zonaActual)) return;
    const detalle = parsearDetalleRutas(cfg);
    detalle.forEach(item => {
      rutasOtrasZonas.set(Number(item.ruta), cfg.zona);
      item.secciones.forEach(sec => {
        seccionesOtrasZonas.set(sec, `Zona ${cfg.zona} · Ruta ${item.ruta}`);
      });
    });
  });

  return { rutasOtrasZonas, seccionesOtrasZonas };
}

function alCambiarZonaConfig() {
  const zonaNum = Number(document.getElementById('cfg-zona')?.value || 1);
  const existente = cacheZonasConfig.find(c => Number(c.zona) === zonaNum);

  mapaRutasConfig.clear();
  rutaActivaConfig = null;

  if (existente) {
    const detalle = parsearDetalleRutas(existente);
    detalle.forEach(item => {
      mapaRutasConfig.set(item.ruta, new Set(item.secciones));
    });
    if (detalle.length > 0) {
      rutaActivaConfig = detalle[0].ruta;
    }
  }

  renderizarEditorConfigZona();
}

function seleccionarOAgregarRutaConfig(rutaNum) {
  const zonaActual = Number(document.getElementById('cfg-zona')?.value || 1);
  const { rutasOtrasZonas } = obtenerOcupacionOtrasZonas(zonaActual);

  if (!mapaRutasConfig.has(rutaNum) && rutasOtrasZonas.has(Number(rutaNum))) {
    alert(`La Ruta ${rutaNum} ya está asignada a la Zona ${rutasOtrasZonas.get(Number(rutaNum))} y no se puede volver a asignar.`);
    return;
  }

  if (!mapaRutasConfig.has(rutaNum)) {
    mapaRutasConfig.set(rutaNum, new Set());
  }
  rutaActivaConfig = rutaNum;
  renderizarEditorConfigZona();
}

function quitarRutaActivaDeZona() {
  if (!rutaActivaConfig) return;
  mapaRutasConfig.delete(rutaActivaConfig);
  const restantes = Array.from(mapaRutasConfig.keys()).sort((a, b) => a - b);
  rutaActivaConfig = restantes.length > 0 ? restantes[0] : null;
  renderizarEditorConfigZona();
}

function toggleChipSeccionRutaConfig(sec) {
  if (!rutaActivaConfig || !mapaRutasConfig.has(rutaActivaConfig)) return;

  const zonaActual = Number(document.getElementById('cfg-zona')?.value || 1);
  const { seccionesOtrasZonas } = obtenerOcupacionOtrasZonas(zonaActual);

  if (seccionesOtrasZonas.has(sec)) {
    alert(`La sección ${sec} ya está asignada a ${seccionesOtrasZonas.get(sec)} y no se puede volver a asignar.`);
    return;
  }

  let otraRutaAqui = null;
  mapaRutasConfig.forEach((setSecs, rNum) => {
    if (rNum !== rutaActivaConfig && setSecs.has(sec)) {
      otraRutaAqui = rNum;
    }
  });

  if (otraRutaAqui) {
    alert(`La sección ${sec} ya está asignada a la Ruta ${otraRutaAqui} de esta misma zona.`);
    return;
  }

  const setSecs = mapaRutasConfig.get(rutaActivaConfig);
  if (setSecs.has(sec)) {
    setSecs.delete(sec);
  } else {
    setSecs.add(sec);
  }
  renderizarEditorConfigZona();
}

function renderizarEditorConfigZona() {
  const gridRutas = document.getElementById('grid-rutas-config');
  const bloqueRutaActiva = document.getElementById('bloque-editor-ruta-activa');
  const gridSecciones = document.getElementById('grid-secciones-config');
  const resumenBox = document.getElementById('resumen-rutas-zona-actual');
  if (!gridRutas || !bloqueRutaActiva || !gridSecciones || !resumenBox) return;

  const zonaActual = Number(document.getElementById('cfg-zona')?.value || 1);
  const { rutasOtrasZonas, seccionesOtrasZonas } = obtenerOcupacionOtrasZonas(zonaActual);

  const seccionesOtrasRutasMismaZona = new Map();
  mapaRutasConfig.forEach((setSecs, rNum) => {
    if (rNum === rutaActivaConfig) return;
    setSecs.forEach(sec => {
      seccionesOtrasRutasMismaZona.set(sec, rNum);
    });
  });

  gridRutas.innerHTML = RUTAS_CUNDUACAN.map(r => {
    const enZona = mapaRutasConfig.has(r);
    const esActiva = rutaActivaConfig === r;
    const zonaDuena = rutasOtrasZonas.get(r);
    const bloqueada = !enZona && Boolean(zonaDuena);

    const clases = [
      'chip-seccion',
      enZona ? 'seleccionada' : '',
      esActiva ? 'ruta-en-edicion' : '',
      bloqueada ? 'ocupada' : ''
    ].filter(Boolean).join(' ');

    const countSecs = enZona ? mapaRutasConfig.get(r).size : 0;
    const etiqueta = bloqueada
      ? `🔒 R-${r}`
      : (enZona ? `R-${r} (${countSecs})` : `R-${r}`);

    const titulo = esActiva
      ? `Editando secciones de Ruta ${r}`
      : enZona
        ? `Clic para editar secciones de Ruta ${r}`
        : bloqueada
          ? `Bloqueada: ya asignada a Zona ${zonaDuena}`
          : `Agregar Ruta ${r} a Zona ${zonaActual}`;

    const estiloExtra = bloqueada ? 'style="opacity:0.48; cursor:not-allowed;"' : '';
    const accionClick = bloqueada ? '' : `onclick="seleccionarOAgregarRutaConfig(${r})"`;

    return `<div class="${clases}" ${estiloExtra} title="${titulo}" ${accionClick}>${etiqueta}</div>`;
  }).join('');

  if (rutaActivaConfig && mapaRutasConfig.has(rutaActivaConfig)) {
    bloqueRutaActiva.classList.remove('oculto');
    const secsDeEstaRuta = mapaRutasConfig.get(rutaActivaConfig);

    document.getElementById('titulo-ruta-activa').textContent =
      `3. Secciones que componen la Ruta ${rutaActivaConfig} (Zona ${zonaActual}):`;

    const arrSecs = Array.from(secsDeEstaRuta).sort();
    document.getElementById('texto-secciones-ruta-activa').textContent =
      arrSecs.length > 0 ? `Seleccionadas (${arrSecs.length}): ${arrSecs.join(', ')}` : 'Ninguna sección seleccionada aún';

    gridSecciones.innerHTML = SECCIONES_CUNDUACAN.map(sec => {
      const sel = secsDeEstaRuta.has(sec);
      const otraRutaAqui = seccionesOtrasRutasMismaZona.get(sec);
      const otraZona = seccionesOtrasZonas.get(sec);
      const bloqueada = !sel && Boolean(otraRutaAqui || otraZona);

      const clases = [
        'chip-seccion',
        sel ? 'seleccionada' : '',
        bloqueada ? 'ocupada' : ''
      ].filter(Boolean).join(' ');

      const etiqueta = bloqueada ? `🔒 ${sec}` : sec;
      const titulo = sel
        ? `Sección ${sec} asignada a Ruta ${rutaActivaConfig}`
        : otraRutaAqui
          ? `Bloqueada: ya asignada a Ruta ${otraRutaAqui} de esta misma Zona`
          : otraZona
            ? `Bloqueada: ya asignada a ${otraZona}`
            : `Asignar Sección ${sec} a Ruta ${rutaActivaConfig}`;

      const estiloExtra = bloqueada ? 'style="opacity:0.48; cursor:not-allowed;"' : '';
      const accionClick = bloqueada ? '' : `onclick="toggleChipSeccionRutaConfig('${sec}')"`;

      return `<div class="${clases}" ${estiloExtra} title="${titulo}" ${accionClick}>${etiqueta}</div>`;
    }).join('');
  } else {
    bloqueRutaActiva.classList.add('oculto');
  }

  const rutasOrdenadas = Array.from(mapaRutasConfig.keys()).sort((a, b) => a - b);
  if (rutasOrdenadas.length === 0) {
    resumenBox.innerHTML = `<span style="color:#6b7280;">Selecciona al menos una ruta disponible arriba para asignarle sus secciones.</span>`;
  } else {
    resumenBox.innerHTML = rutasOrdenadas.map(r => {
      const secs = Array.from(mapaRutasConfig.get(r) || []).sort();
      const esActiva = r === rutaActivaConfig;
      return `
        <div class="resumen-ruta-fila ${esActiva ? 'activa' : ''}" onclick="seleccionarOAgregarRutaConfig(${r})">
          <span class="badge badge-morado">Ruta ${r}</span>
          <span>${secs.length > 0 ? `Secciones: <strong>${secs.join(', ')}</strong>` : '<em style="color:#b45309;">Sin secciones asignadas (clic para asignar)</em>'}</span>
        </div>
      `;
    }).join('');
  }
}

function renderizarTablaZonasConfig() {
  const tbody = document.getElementById('tabla-zonas-config-body');
  if (!tbody) return;

  if (cacheZonasConfig.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="4" style="text-align:center; color:#6b7280; padding:14px;">
          Aún no hay zonas armadas. Selecciona una Zona arriba, agrega sus Rutas con sus Secciones y guarda.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = cacheZonasConfig.map(cfg => {
    const detalle = parsearDetalleRutas(cfg);
    const totalSecciones = detalle.reduce((acc, item) => acc + item.secciones.length, 0);
    const desgloseHtml = detalle.map(item =>
      `<div style="margin-bottom:3px;"><strong>Ruta ${item.ruta}:</strong> ${item.secciones.length > 0 ? item.secciones.join(', ') : 'Sin secciones'}</div>`
    ).join('');

    return `
      <tr>
        <td><strong>Zona ${cfg.zona}</strong></td>
        <td>${desgloseHtml || '<span style="color:#9ca3af;">Sin rutas</span>'}</td>
        <td><span class="badge badge-morado">${totalSecciones}</span></td>
        <td class="no-print">
          <button type="button" class="btn btn-sm btn-morado" onclick="descargarPDFFormatoUnaZona(${cfg.zona})">📄 PDF Formato</button>
          <button type="button" class="btn btn-sm btn-editar" onclick="editarConfigZona(${cfg.zona})">Editar</button>
          <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarConfigZona(${cfg.zona})">Eliminar</button>
        </td>
      </tr>
    `;
  }).join('');
}

async function guardarConfigZona(e) {
  e.preventDefault();
  const zona = Number(document.getElementById('cfg-zona').value);
  const detalle_rutas = Array.from(mapaRutasConfig.entries())
    .map(([ruta, setSecs]) => ({
      ruta: Number(ruta),
      secciones: Array.from(setSecs).sort()
    }))
    .sort((a, b) => a.ruta - b.ruta);

  if (detalle_rutas.length === 0) {
    alert('Selecciona al menos una ruta para armar esta zona.');
    return;
  }

  const sinSecciones = detalle_rutas.find(d => d.secciones.length === 0);
  if (sinSecciones) {
    seleccionarOAgregarRutaConfig(sinSecciones.ruta);
    alert(`Asigna al menos una sección a la Ruta ${sinSecciones.ruta} antes de guardar.`);
    return;
  }

  const res = await fetch('/api/zonas-config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ zona, detalle_rutas })
  });

  const data = await res.json();
  if (res.ok) {
    await cargarZonasConfig();
    alCambiarZonaConfig();
    alert(`Zona ${zona} guardada correctamente con ${detalle_rutas.length} ruta(s).`);
  } else {
    alert(data.error || 'No se pudo guardar la configuración de la zona.');
  }
}

function editarConfigZona(zonaNum) {
  const sel = document.getElementById('cfg-zona');
  if (!sel) return;
  sel.value = String(zonaNum);
  alCambiarZonaConfig();
  sel.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetFormConfigZona() {
  mapaRutasConfig.clear();
  rutaActivaConfig = null;
  renderizarEditorConfigZona();
}

async function eliminarConfigZona(zonaNum) {
  if (!confirm(`¿Eliminar la configuración territorial de la Zona ${zonaNum}?`)) return;
  const res = await fetch(`/api/zonas-config/${zonaNum}`, { method: 'DELETE' });
  if (res.ok) {
    await cargarZonasConfig();
    alCambiarZonaConfig();
  }
}

// ==========================================
// GENERADOR DE PDF RELLENABLE POR ZONA (LOGO PARTIDO A LA IZQUIERDA)
// ==========================================
function descargarPDFFormatoZonaActual() {
  const zonaNum = Number(document.getElementById('cfg-zona')?.value || 1);
  const detalleActual = Array.from(mapaRutasConfig.entries())
    .map(([ruta, setSecs]) => ({
      ruta: Number(ruta),
      secciones: Array.from(setSecs).sort()
    }))
    .sort((a, b) => a.ruta - b.ruta);

  if (detalleActual.length > 0) {
    generarPDFFormatosZonas([{ zona: zonaNum, detalle_rutas: detalleActual }], `Formato_Estructura_Zona_${zonaNum}.pdf`);
    return;
  }

  descargarPDFFormatoUnaZona(zonaNum);
}

function descargarPDFFormatoUnaZona(zonaNum) {
  const cfg = cacheZonasConfig.find(c => Number(c.zona) === Number(zonaNum));
  if (!cfg) {
    alert(`La Zona ${zonaNum} aún no tiene rutas ni secciones asignadas.`);
    return;
  }
  const detalle = parsearDetalleRutas(cfg);
  generarPDFFormatosZonas([{ zona: Number(zonaNum), detalle_rutas: detalle }], `Formato_Estructura_Zona_${zonaNum}.pdf`);
}

function descargarPDFFormatoTodasZonas() {
  if (cacheZonasConfig.length === 0) {
    alert('Primero arma y guarda al menos una Zona con sus Rutas y Secciones.');
    return;
  }
  const lista = cacheZonasConfig.map(cfg => ({
    zona: Number(cfg.zona),
    detalle_rutas: parsearDetalleRutas(cfg)
  }));
  generarPDFFormatosZonas(lista, 'Formato_Estructura_Todas_Las_Zonas_Cunduacan_2027.pdf');
}

async function generarPDFFormatosZonas(listaZonas, nombreArchivo) {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    alert('La librería PDF aún está cargando. Intenta de nuevo en un segundo.');
    return;
  }

  const logos = await obtenerLogosPDF();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
  const margenX = 14;
  const anchoUtil = doc.internal.pageSize.getWidth() - margenX * 2;
  const limiteInferior = 264;

  function dibujarEncabezadoZona(y, zonaNum, esContinuacion = false) {
    const altoBanner = 18;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(107, 33, 168);
    doc.setLineWidth(0.45);
    doc.roundedRect(margenX, y, anchoUtil, altoBanner, 2, 2, 'FD');

    doc.setFillColor(59, 7, 100);
    doc.rect(margenX, y + altoBanner - 1.5, anchoUtil, 1.5, 'F');

    const dimPar = calcularDimensionesLogo(logos.partido, 36, 13);
    if (dimPar) {
      doc.addImage(logos.partido.dataUrl, 'PNG', margenX + 3, y + (altoBanner - 1.5 - dimPar.alto) / 2, dimPar.ancho, dimPar.alto);
    }

    doc.setTextColor(59, 7, 100);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(
      esContinuacion ? `ZONA ${zonaNum} (Continuación)` : `ZONA ${zonaNum}`,
      margenX + anchoUtil / 2,
      y + 7.5,
      { align: 'center' }
    );

    doc.setTextColor(107, 33, 168);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text('Cunduacán 2027 · Estructura Principal', margenX + anchoUtil / 2, y + 13, { align: 'center' });

    return y + altoBanner + 3;
  }

  function dibujarBloqueFormulario(y, tituloCargo, detalleTerritorial, colorFondoHeader) {
    const altoHeader = 6.8;
    const altoFila = 8.2;
    const altoTotal = altoHeader + altoFila * 3;

    doc.setFillColor(...colorFondoHeader);
    doc.rect(margenX, y, anchoUtil, altoHeader, 'F');
    doc.setDrawColor(140, 140, 150);
    doc.setLineWidth(0.25);
    doc.rect(margenX, y, anchoUtil, altoTotal, 'S');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.text(tituloCargo, margenX + 3.5, y + 4.7);

    if (detalleTerritorial) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.text(detalleTerritorial, margenX + anchoUtil - 3.5, y + 4.7, { align: 'right' });
    }

    let yFila = y + altoHeader;
    doc.setTextColor(75, 85, 99);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);

    const mitad = anchoUtil / 2;
    doc.rect(margenX, yFila, mitad, altoFila, 'S');
    doc.rect(margenX + mitad, yFila, mitad, altoFila, 'S');
    doc.text('NOMBRES:', margenX + 2.5, yFila + 3.1);
    doc.text('APELLIDOS:', margenX + mitad + 2.5, yFila + 3.1);

    yFila += altoFila;
    const anchoTel = anchoUtil * 0.36;
    const anchoCorreo = anchoUtil - anchoTel;
    doc.rect(margenX, yFila, anchoTel, altoFila, 'S');
    doc.rect(margenX + anchoTel, yFila, anchoCorreo, altoFila, 'S');
    doc.text('TELÉFONO:', margenX + 2.5, yFila + 3.1);
    doc.text('CORREO ELECTRÓNICO:', margenX + anchoTel + 2.5, yFila + 3.1);

    yFila += altoFila;
    const anchoLoc = anchoUtil * 0.72;
    const anchoFirma = anchoUtil - anchoLoc;
    doc.rect(margenX, yFila, anchoLoc, altoFila, 'S');
    doc.rect(margenX + anchoLoc, yFila, anchoFirma, altoFila, 'S');
    doc.text('LOCALIDAD / DIRECCIÓN:', margenX + 2.5, yFila + 3.1);
    doc.text('FIRMA:', margenX + anchoLoc + 2.5, yFila + 3.1);

    return y + altoTotal + 3.5;
  }

  listaZonas.forEach((zonaObj, idxZona) => {
    if (idxZona > 0) doc.addPage();
    let y = 10;

    const totalRutas = zonaObj.detalle_rutas.length;
    const todasSeccionesZona = Array.from(
      new Set(zonaObj.detalle_rutas.flatMap(r => r.secciones))
    ).sort();

    y = dibujarEncabezadoZona(y, zonaObj.zona, false);

    const resumenZonaTxt = `Rutas: ${zonaObj.detalle_rutas.map(r => r.ruta).join(', ')}  |  Secciones (${todasSeccionesZona.length}): ${todasSeccionesZona.join(', ')}`;
    y = dibujarBloqueFormulario(
      y,
      `COORDINADOR DE ZONA ${zonaObj.zona}`,
      resumenZonaTxt.length > 78 ? `${totalRutas} Rutas · ${todasSeccionesZona.length} Secciones` : resumenZonaTxt,
      [107, 33, 168]
    );

    zonaObj.detalle_rutas.forEach(rutaObj => {
      if (y + 44 > limiteInferior) {
        doc.addPage();
        y = dibujarEncabezadoZona(10, zonaObj.zona, true);
      }

      doc.setFillColor(243, 232, 255);
      doc.rect(margenX, y, anchoUtil, 6.5, 'F');
      doc.setDrawColor(126, 34, 206);
      doc.setLineWidth(0.3);
      doc.rect(margenX, y, anchoUtil, 6.5, 'S');
      doc.setTextColor(59, 7, 100);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(
        `RUTA ${rutaObj.ruta}  (Secciones: ${rutaObj.secciones.join(', ')})`,
        margenX + 3.5,
        y + 4.5
      );
      y += 8;

      y = dibujarBloqueFormulario(
        y,
        `COORDINADOR DE RUTA ${rutaObj.ruta}`,
        `Zona ${zonaObj.zona} · Secciones: ${rutaObj.secciones.join(', ')}`,
        [126, 34, 206]
      );

      rutaObj.secciones.forEach(sec => {
        if (y + 35 > limiteInferior) {
          doc.addPage();
          y = dibujarEncabezadoZona(10, zonaObj.zona, true);
        }
        y = dibujarBloqueFormulario(
          y,
          `JEFE DE SECCIÓN · SECCIÓN ${sec}`,
          `Zona ${zonaObj.zona} · Ruta ${rutaObj.ruta}`,
          [75, 85, 99]
        );
      });

      y += 2;
    });
  });

  const totalPaginas = doc.internal.getNumberOfPages();
  const altoPagina = doc.internal.pageSize.getHeight();
  const anchoPagina = doc.internal.pageSize.getWidth();
  for (let p = 1; p <= totalPaginas; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(107, 114, 128);
    doc.text(
      `Organización Territorial Cunduacán 2027 · Formato de Estructura · Página ${p} de ${totalPaginas}`,
      anchoPagina - margenX,
      altoPagina - 7,
      { align: 'right' }
    );
  }

  doc.save(nombreArchivo);
}

// ==========================================
// 4B. ESTRUCTURA PRINCIPAL: BLOQUEO ANTI-DUPLICADOS POR ROL, ZONA, RUTA Y SECCIÓN
// ==========================================
function obtenerZonasOcupadasPorRegional(editId) {
  const ocupadas = new Set();
  cacheEstructura.forEach(item => {
    if (editId && String(item.id) === String(editId)) return;
    if (item.rol === 'Coordinador Regional') {
      parsearZonasRegistro(item).forEach(z => ocupadas.add(z));
    }
  });
  return ocupadas;
}

function obtenerZonasDisponiblesParaRegional(editId) {
  const ocupadas = obtenerZonasOcupadasPorRegional(editId);
  return [...cacheZonasConfig]
    .sort((a, b) => Number(a.zona) - Number(b.zona))
    .filter(cfg => !ocupadas.has(Number(cfg.zona)));
}

function renderizarChipsZonasRegional() {
  const grid = document.getElementById('grid-zonas-regional');
  const txt = document.getElementById('texto-zonas-regional-seleccionadas');
  const btnTodas = document.getElementById('btn-aplicar-todas-zonas-regional');
  if (!grid) return;

  const editId = document.getElementById('est-id')?.value || '';
  const disponibles = obtenerZonasDisponiblesParaRegional(editId);
  const setDisp = new Set(disponibles.map(c => Number(c.zona)));

  Array.from(zonasRegionalSeleccionadasEst).forEach(z => {
    if (!setDisp.has(Number(z))) {
      zonasRegionalSeleccionadasEst.delete(z);
    }
  });

  if (btnTodas) {
    if (disponibles.length > 0) {
      btnTodas.textContent = `⚡ Seleccionar todas (${disponibles.length} disponibles)`;
      btnTodas.classList.remove('oculto');
    } else {
      btnTodas.classList.add('oculto');
    }
  }

  if (disponibles.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; color: #b45309; font-size: 0.85rem; font-weight: 600; padding: 4px;">
        No hay zonas armadas disponibles (todas las zonas armadas ya tienen Coordinador Regional).
      </div>
    `;
  } else {
    grid.innerHTML = disponibles.map(cfg => {
      const zNum = Number(cfg.zona);
      const sel = zonasRegionalSeleccionadasEst.has(zNum);
      const detalle = parsearDetalleRutas(cfg);
      const clases = ['chip-seccion', sel ? 'seleccionada' : ''].filter(Boolean).join(' ');
      return `<div class="${clases}" title="Zona ${zNum} (${detalle.length} rutas)" onclick="toggleChipZonaRegional(${zNum})">Zona ${zNum}</div>`;
    }).join('');
  }

  if (txt) {
    const arr = Array.from(zonasRegionalSeleccionadasEst).sort((a, b) => a - b);
    txt.textContent = arr.length > 0 ? arr.map(z => `Zona ${z}`).join(', ') : 'Ninguna';
  }
}

function toggleChipZonaRegional(zonaNum) {
  const z = Number(zonaNum);
  const editId = document.getElementById('est-id')?.value || '';
  const setDisp = new Set(obtenerZonasDisponiblesParaRegional(editId).map(c => Number(c.zona)));
  if (!setDisp.has(z)) return;

  if (zonasRegionalSeleccionadasEst.has(z)) {
    zonasRegionalSeleccionadasEst.delete(z);
  } else {
    zonasRegionalSeleccionadasEst.add(z);
  }
  renderizarChipsZonasRegional();
}

function aplicarTodasZonasRegional() {
  const editId = document.getElementById('est-id')?.value || '';
  const disponibles = obtenerZonasDisponiblesParaRegional(editId);
  zonasRegionalSeleccionadasEst = new Set(disponibles.map(c => Number(c.zona)));
  renderizarChipsZonasRegional();
}

function obtenerSeccionesOcupadasPorRol(rolActual, editId) {
  const ocupadas = new Set();
  cacheEstructura.forEach(item => {
    if (editId && String(item.id) === String(editId)) return;
    const mismoRol =
      item.rol === rolActual ||
      ((rolActual === 'Jefe de Sección' || rolActual === 'Coordinador de Sección') &&
       (item.rol === 'Jefe de Sección' || item.rol === 'Coordinador de Sección'));
    if (mismoRol && item.seccion) {
      String(item.seccion).split(',').forEach(s => {
        const norm = s.trim();
        if (norm) ocupadas.add(norm);
      });
    }
  });
  return ocupadas;
}

function obtenerRutasDisponiblesEnZona(zonaNum, rolActual, editId) {
  const cfg = cacheZonasConfig.find(c => Number(c.zona) === Number(zonaNum));
  if (!cfg) return [];

  const detalle = parsearDetalleRutas(cfg);
  if (rolActual === 'Coordinador de Zona') {
    return detalle;
  }

  if (rolActual === 'Coordinador de Ruta') {
    const rutasConCoord = new Set(
      cacheEstructura
        .filter(e =>
          e.rol === 'Coordinador de Ruta' &&
          (!editId || String(e.id) !== String(editId))
        )
        .map(e => Number(e.ruta))
    );
    return detalle.filter(item => !rutasConCoord.has(Number(item.ruta)));
  }

  const secsOcupadasJefe = obtenerSeccionesOcupadasPorRol('Jefe de Sección', editId);
  return detalle.filter(item => item.secciones.some(sec => !secsOcupadasJefe.has(sec)));
}

function poblarZonasDisponiblesEstructura(preservarActual = false) {
  const selZona = document.getElementById('est-zona');
  if (!selZona) return;

  const valorPrevio = preservarActual ? selZona.value : '';
  const rolActual = document.getElementById('est-rol')?.value || 'Coordinador Regional';
  const editId = document.getElementById('est-id')?.value || '';

  if (rolActual === 'Coordinador Regional') {
    selZona.innerHTML = '';
    renderizarChipsZonasRegional();
    return;
  }

  const zonasArmadas = [...cacheZonasConfig].sort((a, b) => Number(a.zona) - Number(b.zona));
  if (zonasArmadas.length === 0) {
    selZona.innerHTML = '<option value="">Primero arma zonas en el menú Armado de Zonas</option>';
    poblarRutasDisponiblesEstructura(false);
    renderizarChipsSeccionesEstructura();
    return;
  }

  const zonasFiltradas = zonasArmadas.filter(cfg => {
    const zNum = Number(cfg.zona);
    if (rolActual === 'Coordinador de Zona') {
      const yaTieneCoord = cacheEstructura.some(
        e => e.rol === 'Coordinador de Zona' &&
             Number(e.zona) === zNum &&
             (!editId || String(e.id) !== String(editId))
      );
      return !yaTieneCoord;
    }
    return obtenerRutasDisponiblesEnZona(zNum, rolActual, editId).length > 0;
  });

  if (zonasFiltradas.length === 0) {
    selZona.innerHTML = `<option value="">No hay zonas disponibles para ${rolActual}</option>`;
    poblarRutasDisponiblesEstructura(false);
    renderizarChipsSeccionesEstructura();
    return;
  }

  selZona.innerHTML = zonasFiltradas.map(cfg => {
    const detalle = parsearDetalleRutas(cfg);
    return `<option value="${cfg.zona}">Zona ${cfg.zona} (${detalle.length} ruta${detalle.length === 1 ? '' : 's'})</option>`;
  }).join('');

  if (valorPrevio && zonasFiltradas.some(c => String(c.zona) === String(valorPrevio))) {
    selZona.value = String(valorPrevio);
  }

  poblarRutasDisponiblesEstructura(preservarActual);
}

function poblarRutasDisponiblesEstructura(preservarActual = false) {
  const selZona = document.getElementById('est-zona');
  const selRuta = document.getElementById('est-ruta');
  if (!selZona || !selRuta) return;

  const valorPrevio = preservarActual ? selRuta.value : '';
  const rolActual = document.getElementById('est-rol')?.value || 'Coordinador Regional';
  const editId = document.getElementById('est-id')?.value || '';
  const zonaNum = Number(selZona.value);

  if (!zonaNum || rolActual === 'Coordinador de Zona' || rolActual === 'Coordinador Regional') {
    selRuta.innerHTML = '';
    seccionesSeleccionadasEst.clear();
    if (rolActual === 'Coordinador de Zona' && zonaNum) {
      obtenerSeccionesDisponiblesActuales().forEach(sec => seccionesSeleccionadasEst.add(sec));
    }
    actualizarBotonConfigEnEstructura();
    actualizarEnlaceSuperiorEstructura();
    renderizarChipsSeccionesEstructura();
    return;
  }

  const rutasDisp = obtenerRutasDisponiblesEnZona(zonaNum, rolActual, editId);
  if (rutasDisp.length === 0) {
    selRuta.innerHTML = `<option value="">Sin rutas disponibles en Zona ${zonaNum}</option>`;
    seccionesSeleccionadasEst.clear();
    actualizarBotonConfigEnEstructura();
    actualizarEnlaceSuperiorEstructura();
    renderizarChipsSeccionesEstructura();
    return;
  }

  const secsOcupadasJefe = rolActual === 'Jefe de Sección'
    ? obtenerSeccionesOcupadasPorRol('Jefe de Sección', editId)
    : new Set();

  selRuta.innerHTML = rutasDisp.map(item => {
    const secsLibres = item.secciones.filter(s => !secsOcupadasJefe.has(s));
    return `<option value="${item.ruta}">Ruta ${item.ruta} (${secsLibres.length} sec. disp.)</option>`;
  }).join('');

  if (valorPrevio && rutasDisp.some(r => String(r.ruta) === String(valorPrevio))) {
    selRuta.value = String(valorPrevio);
  }

  if (!preservarActual) {
    seccionesSeleccionadasEst.clear();
    if (rolActual === 'Coordinador de Ruta') {
      obtenerSeccionesDisponiblesActuales().forEach(sec => seccionesSeleccionadasEst.add(sec));
    }
  }

  actualizarBotonConfigEnEstructura();
  actualizarEnlaceSuperiorEstructura();
  renderizarChipsSeccionesEstructura();
}

function obtenerSeccionesDisponiblesActuales() {
  const rolActual = document.getElementById('est-rol')?.value || 'Coordinador Regional';
  const editId = document.getElementById('est-id')?.value || '';

  if (rolActual === 'Coordinador Regional') {
    const secs = new Set();
    zonasRegionalSeleccionadasEst.forEach(zNum => {
      const cfg = cacheZonasConfig.find(c => Number(c.zona) === Number(zNum));
      if (cfg) {
        parsearDetalleRutas(cfg).flatMap(d => d.secciones).forEach(s => secs.add(s));
      }
    });
    return Array.from(secs).sort();
  }

  const zonaNum = Number(document.getElementById('est-zona')?.value || 0);
  const rutaNum = Number(document.getElementById('est-ruta')?.value || 0);

  if (!zonaNum) return [];
  const cfg = cacheZonasConfig.find(c => Number(c.zona) === zonaNum);
  if (!cfg) return [];

  const detalle = parsearDetalleRutas(cfg);
  let seccionesDeZonaORuta = [];

  if (rolActual === 'Coordinador de Zona') {
    seccionesDeZonaORuta = Array.from(new Set(detalle.flatMap(d => d.secciones))).sort();
  } else {
    if (!rutaNum) return [];
    const rutaObj = detalle.find(d => Number(d.ruta) === rutaNum);
    seccionesDeZonaORuta = rutaObj ? [...rutaObj.secciones].sort() : [];
  }

  const ocupadas = obtenerSeccionesOcupadasPorRol(rolActual, editId);
  return seccionesDeZonaORuta.filter(sec => !ocupadas.has(sec));
}

function autocompletarZonaYRutaDesdeSeccion(sec) {
  const secNorm = String(sec || '').trim().padStart(4, '0');
  if (!secNorm) return;

  const rolActual = document.getElementById('est-rol')?.value || 'Coordinador Regional';
  const editId = document.getElementById('est-id')?.value || '';

  for (const cfg of cacheZonasConfig) {
    const detalle = parsearDetalleRutas(cfg);
    for (const item of detalle) {
      if (item.secciones.includes(secNorm)) {
        if (rolActual === 'Coordinador Regional') {
          const dispZonas = new Set(obtenerZonasDisponiblesParaRegional(editId).map(c => Number(c.zona)));
          if (dispZonas.has(Number(cfg.zona))) {
            zonasRegionalSeleccionadasEst.add(Number(cfg.zona));
            renderizarChipsZonasRegional();
          }
          return;
        }

        poblarZonasDisponiblesEstructura(false);
        const selZona = document.getElementById('est-zona');
        if (selZona && Array.from(selZona.options).some(o => o.value === String(cfg.zona))) {
          selZona.value = String(cfg.zona);
        }
        poblarRutasDisponiblesEstructura(false);
        const selRuta = document.getElementById('est-ruta');
        if (selRuta && Array.from(selRuta.options).some(o => o.value === String(item.ruta))) {
          selRuta.value = String(item.ruta);
        }
        seccionesSeleccionadasEst.clear();
        const disponibles = obtenerSeccionesDisponiblesActuales();
        if (rolActual === 'Coordinador de Zona' || rolActual === 'Coordinador de Ruta') {
          disponibles.forEach(s => seccionesSeleccionadasEst.add(s));
        } else if (disponibles.includes(secNorm)) {
          seccionesSeleccionadasEst.add(secNorm);
        }
        actualizarBotonConfigEnEstructura();
        actualizarEnlaceSuperiorEstructura();
        renderizarChipsSeccionesEstructura();
        return;
      }
    }
  }
}

function alCambiarSeccionPrincipalEst() {
  const sec = String(document.getElementById('est-seccion-principal')?.value || '').trim();
  if (sec.length === 4 && SECCIONES_CUNDUACAN.includes(sec)) {
    autocompletarZonaYRutaDesdeSeccion(sec);
  }
}

function obtenerCadenaJerarquicaRegistro(reg) {
  const rol = reg.rol === 'Coordinador de Sección' ? 'Jefe de Sección' : String(reg.rol || '');
  const zonaNum = Number(reg.zona);
  const rutaNum = reg.ruta ? Number(reg.ruta) : null;

  if (rol === 'Coordinador Regional') {
    return {
      rol,
      coordRegional: null,
      coordZona: null,
      coordRuta: null,
      resumenTexto: 'Sin superior jerárquico (Nivel máximo regional)'
    };
  }

  const coordRegionalObj = cacheEstructura.find(
    e => e.rol === 'Coordinador Regional' && parsearZonasRegistro(e).includes(zonaNum)
  );
  const coordRegional = {
    cargo: 'Coordinador Regional',
    nombre: coordRegionalObj
      ? `${coordRegionalObj.nombres} ${coordRegionalObj.apellidos}`.trim()
      : 'PENDIENTE DE ASIGNAR EN REGIÓN'
  };

  if (rol === 'Coordinador de Zona') {
    return {
      rol,
      coordRegional,
      coordZona: null,
      coordRuta: null,
      resumenTexto: `Regional: ${coordRegional.nombre}`
    };
  }

  const coordZonaObj = cacheEstructura.find(
    e => e.rol === 'Coordinador de Zona' && Number(e.zona) === zonaNum
  );
  const coordZona = {
    cargo: `Coordinador de Zona ${zonaNum || ''}`.trim(),
    nombre: coordZonaObj
      ? `${coordZonaObj.nombres} ${coordZonaObj.apellidos}`.trim()
      : 'PENDIENTE DE ASIGNAR EN ZONA'
  };

  if (rol === 'Coordinador de Ruta') {
    return {
      rol,
      coordRegional,
      coordZona,
      coordRuta: null,
      resumenTexto: `Zona: ${coordZona.nombre} | Regional: ${coordRegional.nombre}`
    };
  }

  const coordRutaObj = cacheEstructura.find(
    e => e.rol === 'Coordinador de Ruta' && Number(e.zona) === zonaNum && Number(e.ruta) === rutaNum
  );
  const coordRuta = {
    cargo: rutaNum ? `Coordinador de Ruta ${rutaNum}` : 'Coordinador de Ruta',
    nombre: coordRutaObj
      ? `${coordRutaObj.nombres} ${coordRutaObj.apellidos}`.trim()
      : 'PENDIENTE DE ASIGNAR EN RUTA'
  };

  return {
    rol,
    coordRegional,
    coordZona,
    coordRuta,
    resumenTexto: `Ruta: ${coordRuta.nombre} | Zona: ${coordZona.nombre} | Regional: ${coordRegional.nombre}`
  };
}

function actualizarEnlaceSuperiorEstructura() {
  const span = document.getElementById('texto-enlace-superior');
  if (!span) return;

  const rol = document.getElementById('est-rol')?.value || 'Coordinador Regional';
  const zona = document.getElementById('est-zona')?.value || '';
  const ruta = document.getElementById('est-ruta')?.value || '';

  const jerarquia = obtenerCadenaJerarquicaRegistro({ rol, zona, ruta });
  span.textContent = jerarquia.resumenTexto;
}

function actualizarPreviewFolioEstructura() {
  const badge = document.getElementById('preview-folio-estructura');
  if (!badge) return;
  const rol = document.getElementById('est-rol')?.value || 'Coordinador Regional';
  const editId = document.getElementById('est-id')?.value;
  if (editId) {
    badge.textContent = `Folio: ${construirFolioEstructura(rol, editId)}`;
    return;
  }
  const maxId = cacheEstructura.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
  badge.textContent = `Folio: ${construirFolioEstructura(rol, maxId + 1)}`;
}

function alCambiarRolEstructura() {
  const rol = document.getElementById('est-rol')?.value || 'Coordinador Regional';
  const grupoZona = document.getElementById('grupo-est-zona');
  const inputZona = document.getElementById('est-zona');
  const grupoRuta = document.getElementById('grupo-est-ruta');
  const inputRuta = document.getElementById('est-ruta');
  const grupoRegional = document.getElementById('grupo-est-zonas-regional');
  const grupoSecciones = document.getElementById('grupo-est-secciones');

  if (rol === 'Coordinador Regional') {
    if (grupoZona) grupoZona.classList.add('oculto');
    if (inputZona) inputZona.required = false;
    if (grupoRuta) grupoRuta.classList.add('oculto');
    if (inputRuta) inputRuta.required = false;
    if (grupoRegional) grupoRegional.classList.remove('oculto');
    if (grupoSecciones) grupoSecciones.classList.add('oculto');

    renderizarChipsZonasRegional();
    actualizarEnlaceSuperiorEstructura();
    actualizarPreviewFolioEstructura();
    return;
  }

  if (grupoRegional) grupoRegional.classList.add('oculto');
  if (grupoZona) grupoZona.classList.remove('oculto');
  if (inputZona) inputZona.required = true;
  if (grupoSecciones) grupoSecciones.classList.remove('oculto');

  if (rol === 'Coordinador de Zona') {
    if (grupoRuta) grupoRuta.classList.add('oculto');
    if (inputRuta) inputRuta.required = false;
  } else {
    if (grupoRuta) grupoRuta.classList.remove('oculto');
    if (inputRuta) inputRuta.required = true;
  }

  seccionesSeleccionadasEst.clear();
  poblarZonasDisponiblesEstructura(false);
  actualizarPreviewFolioEstructura();
}

function alCambiarZonaEstructura() {
  seccionesSeleccionadasEst.clear();
  poblarRutasDisponiblesEstructura(false);
}

function alCambiarRutaEstructura() {
  const rol = document.getElementById('est-rol')?.value || 'Coordinador Regional';
  seccionesSeleccionadasEst.clear();
  if (rol === 'Coordinador de Ruta') {
    obtenerSeccionesDisponiblesActuales().forEach(sec => seccionesSeleccionadasEst.add(sec));
  }
  actualizarBotonConfigEnEstructura();
  actualizarEnlaceSuperiorEstructura();
  renderizarChipsSeccionesEstructura();
}

function actualizarBotonConfigEnEstructura() {
  const btn = document.getElementById('btn-aplicar-config-zona');
  if (!btn) return;

  const disponibles = obtenerSeccionesDisponiblesActuales();
  if (disponibles.length > 0) {
    btn.textContent = `⚡ Seleccionar todas (${disponibles.length} disponibles)`;
    btn.classList.remove('oculto');
  } else {
    btn.classList.add('oculto');
  }
}

function aplicarConfigZonaAFormulario() {
  const disponibles = obtenerSeccionesDisponiblesActuales();
  seccionesSeleccionadasEst = new Set(disponibles);
  renderizarChipsSeccionesEstructura();
}

function renderizarChipsSeccionesEstructura() {
  const grid = document.getElementById('grid-secciones-estructura');
  if (!grid) return;

  const rolActual = document.getElementById('est-rol')?.value || 'Coordinador Regional';
  if (rolActual === 'Coordinador Regional') return;

  const disponibles = obtenerSeccionesDisponiblesActuales();
  const setDisponibles = new Set(disponibles);

  Array.from(seccionesSeleccionadasEst).forEach(sec => {
    if (!setDisponibles.has(sec)) {
      seccionesSeleccionadasEst.delete(sec);
    }
  });

  if (disponibles.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; color: #b45309; font-size: 0.85rem; font-weight: 600; padding: 4px;">
        No hay secciones disponibles para este rol en la zona o ruta seleccionada.
      </div>
    `;
  } else {
    grid.innerHTML = disponibles.map(sec => {
      const sel = seccionesSeleccionadasEst.has(sec);
      const clases = ['chip-seccion', sel ? 'seleccionada' : ''].filter(Boolean).join(' ');
      return `<div class="${clases}" onclick="toggleChipSeccion('${sec}')">${sec}</div>`;
    }).join('');
  }

  const txt = document.getElementById('texto-secciones-seleccionadas');
  if (txt) {
    const arr = Array.from(seccionesSeleccionadasEst).sort();
    txt.textContent = arr.length > 0 ? arr.join(', ') : 'Ninguna';
  }
}

function toggleChipSeccion(sec) {
  const setDisponibles = new Set(obtenerSeccionesDisponiblesActuales());
  if (!setDisponibles.has(sec)) return;

  if (seccionesSeleccionadasEst.has(sec)) {
    seccionesSeleccionadasEst.delete(sec);
  } else {
    seccionesSeleccionadasEst.add(sec);
  }
  renderizarChipsSeccionesEstructura();
}

async function cargarEstructura() {
  const res = await fetch('/api/estructura');
  if (res.ok) {
    cacheEstructura = await res.json();
    renderizarEstructura();
    const rol = document.getElementById('est-rol')?.value || 'Coordinador Regional';
    if (rol === 'Coordinador Regional') {
      renderizarChipsZonasRegional();
    } else {
      poblarZonasDisponiblesEstructura(true);
    }
    actualizarEnlaceSuperiorEstructura();
    actualizarPreviewFolioEstructura();
  }
}

function obtenerEstructuraFiltrada() {
  const fZona = document.getElementById('filtro-est-zona')?.value || '';
  const fRol = document.getElementById('filtro-est-rol')?.value || '';
  const fBusq = (document.getElementById('filtro-est-busqueda')?.value || '').trim().toUpperCase();

  return cacheEstructura.filter(e => {
    if (fZona) {
      const zFiltro = Number(fZona);
      const zonasReg = parsearZonasRegistro(e);
      if (Number(e.zona) !== zFiltro && !zonasReg.includes(zFiltro)) return false;
    }
    if (fRol) {
      if (fRol === 'Jefe de Sección') {
        if (e.rol !== 'Jefe de Sección' && e.rol !== 'Coordinador de Sección') return false;
      } else if (e.rol !== fRol) {
        return false;
      }
    }
    const folio = e.folio || construirFolioEstructura(e.rol, e.id);
    if (fBusq && !`${folio} ${e.nombres} ${e.apellidos} ${e.curp || ''} ${e.clave_elector || ''} ${e.correo || ''} ${e.zonas || e.zona} ${e.seccion} ${e.seccion_ine || ''} ${e.localidad}`.toUpperCase().includes(fBusq)) return false;
    return true;
  });
}

function renderizarEstructura() {
  const tbody = document.getElementById('tabla-estructura-body');
  if (!tbody) return;

  const zonasCubiertas = new Set(cacheEstructura.map(e => Number(e.zona)).filter(Boolean));
  const rutasCubiertas = new Set(cacheEstructura.map(e => Number(e.ruta)).filter(Boolean));
  const seccionesCubiertas = new Set();
  cacheEstructura.forEach(e => {
    String(e.seccion || '').split(',').map(s => s.trim()).filter(Boolean).forEach(s => seccionesCubiertas.add(s));
  });

  document.getElementById('est-kpi-zonas').textContent = `${zonasCubiertas.size} / 20`;
  document.getElementById('est-barra-zonas').style.width = `${((zonasCubiertas.size / 20) * 100).toFixed(1)}%`;

  document.getElementById('est-kpi-rutas').textContent = `${rutasCubiertas.size} / 37`;
  document.getElementById('est-barra-rutas').style.width = `${((rutasCubiertas.size / 37) * 100).toFixed(1)}%`;

  document.getElementById('est-kpi-secciones').textContent = `${seccionesCubiertas.size} / 60`;
  document.getElementById('est-barra-secciones').style.width = `${((seccionesCubiertas.size / 60) * 100).toFixed(1)}%`;

  const filtrados = obtenerEstructuraFiltrada();
  document.getElementById('contador-estructura').textContent = filtrados.length;

  const fZona = document.getElementById('filtro-est-zona')?.value || '';
  const fRol = document.getElementById('filtro-est-rol')?.value || '';
  const fBusq = (document.getElementById('filtro-est-busqueda')?.value || '').trim().toUpperCase();
  const meta = paginarLista('estructura', filtrados, `${fZona}|${fRol}|${fBusq}`);

  tbody.innerHTML = meta.itemsPagina.map(e => {
    const folio = construirFolioEstructura(e.rol, e.id);
    const jerarquia = obtenerCadenaJerarquicaRegistro(e);
    const secIne = e.seccion_ine || '-';
    const zonasReg = parsearZonasRegistro(e);

    const etiquetaZonaRuta = e.rol === 'Coordinador Regional'
      ? `<strong>${zonasReg.map(z => `Zona ${z}`).join(', ')}</strong><br><small style="color:#6b7280;">Coordinación Regional</small>`
      : `<strong>Zona ${e.zona}</strong><br><small style="color:#6b7280;">${e.ruta ? 'Ruta ' + e.ruta : 'Todas las rutas'}</small>`;

    let supHtml = '<span style="color:#6b7280;">Nivel máximo regional</span>';
    if (jerarquia.rol === 'Coordinador de Zona') {
      supHtml = `<strong>Regional:</strong> ${jerarquia.coordRegional?.nombre || '-'}`;
    } else if (jerarquia.rol === 'Coordinador de Ruta') {
      supHtml = `<strong>Zona:</strong> ${jerarquia.coordZona?.nombre || '-'}<br><small style="color:#6b7280;"><strong>Regional:</strong> ${jerarquia.coordRegional?.nombre || '-'}</small>`;
    } else if (jerarquia.rol === 'Jefe de Sección') {
      supHtml = `<strong>Ruta:</strong> ${jerarquia.coordRuta?.nombre || '-'}<br><small style="color:#6b7280;"><strong>Zona:</strong> ${jerarquia.coordZona?.nombre || '-'} · <strong>Reg:</strong> ${jerarquia.coordRegional?.nombre || '-'}</small>`;
    }

    return `
      <tr>
        <td><strong>${folio}</strong></td>
        <td>${etiquetaZonaRuta}</td>
        <td><span class="badge badge-morado">${e.rol}</span></td>
        <td><strong>INE:</strong> ${secIne}<br><small style="color:#6b7280;"><strong>Asig:</strong> ${e.seccion || '-'}</small></td>
        <td>
          <strong>${e.nombres} ${e.apellidos}</strong>
          <div style="font-family:monospace; font-size:0.76rem; color:#6b7280;">
            CURP: ${e.curp || '-'}<br>Clave: ${e.clave_elector || '-'}
          </div>
        </td>
        <td>${e.telefono || '-'}<br><small style="color:#6b7280;">${e.correo || e.localidad || ''}</small></td>
        <td>${supHtml}</td>
        <td class="no-print">
          <button type="button" class="btn btn-sm btn-verde" onclick="descargarCedulaPDFPorId(${e.id})" title="Descargar Cédula PDF">📄 Cédula</button>
          <button type="button" class="btn btn-sm btn-editar" onclick="editarEstructura(${e.id})">Editar</button>
          <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarEstructura(${e.id})">Eliminar</button>
        </td>
      </tr>
    `;
  }).join('');

  renderizarPaginacion('estructura', tbody, meta);
}

function alternarBotonesGuardadoEstructura(deshabilitado) {
  const btn1 = document.getElementById('btn-guardar-est');
  const btn2 = document.getElementById('btn-guardar-cedula-est');
  if (btn1) btn1.disabled = deshabilitado;
  if (btn2) btn2.disabled = deshabilitado;
}

async function enviarRegistroEstructura() {
  if (guardandoEstructura) return null;

  const id = String(document.getElementById('est-id').value || '').trim();
  const rol = document.getElementById('est-rol').value;
  const secIne = String(document.getElementById('est-seccion-principal').value || '').trim().padStart(4, '0');

  let zonaPrincipal = document.getElementById('est-zona').value;
  let zonasArr = [];
  let rutaFinal = null;
  let secciones = [];

  if (rol === 'Coordinador Regional') {
    const dispZonasSet = new Set(obtenerZonasDisponiblesParaRegional(id).map(c => Number(c.zona)));
    zonasArr = Array.from(zonasRegionalSeleccionadasEst)
      .map(Number)
      .filter(z => dispZonasSet.has(z))
      .sort((a, b) => a - b);

    if (zonasArr.length === 0) {
      alert('Selecciona al menos una Zona armada disponible para el Coordinador Regional.');
      return null;
    }
    zonaPrincipal = zonasArr[0];
    secciones = obtenerSeccionesDisponiblesActuales();
  } else {
    if (!zonaPrincipal) {
      alert('Selecciona una Zona armada disponible.');
      return null;
    }
    zonasArr = [Number(zonaPrincipal)];

    const rutaVal = document.getElementById('est-ruta').value;
    if (rol !== 'Coordinador de Zona') {
      if (!rutaVal) {
        alert('Selecciona una Ruta disponible en esta Zona.');
        return null;
      }
      rutaFinal = rutaVal;
    }

    const disponiblesSet = new Set(obtenerSeccionesDisponiblesActuales());
    secciones = Array.from(seccionesSeleccionadasEst).filter(s => disponiblesSet.has(s)).sort();

    if (secciones.length === 0 && (rol === 'Coordinador de Zona' || rol === 'Coordinador de Ruta')) {
      secciones = Array.from(disponiblesSet).sort();
    }

    if (secciones.length === 0) {
      alert('Selecciona al menos una sección disponible en la cuadrícula.');
      return null;
    }
  }

  const apPaternoRaw = snapshotEscaneoEstructura?.apellido_paterno || document.getElementById('est-apellido-paterno').value;
  const apMaternoRaw = snapshotEscaneoEstructura?.apellido_materno || document.getElementById('est-apellido-materno').value;
  const nombresRaw = snapshotEscaneoEstructura?.nombres || document.getElementById('est-nombres').value;

  if (tieneAcentos(apPaternoRaw) || tieneAcentos(apMaternoRaw) || tieneAcentos(nombresRaw)) {
    alert('No se permiten acentos en nombres ni apellidos (igual que en la credencial INE).');
    return null;
  }

  const apPaterno = quitarAcentosPreservandoEnie(apPaternoRaw);
  const apMaterno = quitarAcentosPreservandoEnie(apMaternoRaw);
  const nombres = quitarAcentosPreservandoEnie(nombresRaw);
  const curp = snapshotEscaneoEstructura?.curp || document.getElementById('est-curp').value;
  const claveElector = snapshotEscaneoEstructura?.clave_elector || document.getElementById('est-clave-elector').value;

  const payload = {
    rol,
    zona: zonaPrincipal,
    zonas: zonasArr,
    ruta: rutaFinal,
    secciones,
    seccion_ine: secIne,
    curp,
    clave_elector: claveElector,
    apellido_paterno: apPaterno,
    apellido_materno: apMaterno,
    nombres,
    fecha_nacimiento: document.getElementById('est-fecha-nacimiento').value,
    telefono: document.getElementById('est-telefono').value,
    correo: document.getElementById('est-correo').value,
    localidad: document.getElementById('est-localidad').value,
    municipio: document.getElementById('est-municipio').value,
    codigo_postal: document.getElementById('est-cp').value
  };

  const url = id ? `/api/estructura/${id}/editar` : '/api/estructura';
  const method = id ? 'PATCH' : 'POST';

  guardandoEstructura = true;
  alternarBotonesGuardadoEstructura(true);

  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (!res.ok) {
      alert(data.error || 'No se pudo guardar el registro.');
      return null;
    }

    resetFormEstructura();
    await Promise.all([cargarEstructura(), cargarSimpatizantes(), cargarAvances()]);
    return data.registro;
  } finally {
    guardandoEstructura = false;
    alternarBotonesGuardadoEstructura(false);
  }
}

async function guardarEstructura(e) {
  e.preventDefault();
  await enviarRegistroEstructura();
}

async function guardarYDescargarCedulaPDF() {
  const form = document.getElementById('form-estructura');
  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }
  const registro = await enviarRegistroEstructura();
  if (registro) {
    await generarCedulaActivismoPDF(registro, { vacia: false });
  }
}

function descargarCedulaPDFPorId(id) {
  const reg = cacheEstructura.find(item => Number(item.id) === Number(id));
  if (reg) {
    generarCedulaActivismoPDF(reg, { vacia: false });
  }
}

function descargarCedulaVaciaPDF() {
  generarCedulaActivismoPDF({}, { vacia: true });
}

// ==========================================
// GENERADOR DE CÉDULA PDF DE ACTIVISMO Y MOVILIZACIÓN (1 HOJA TAMAÑO CARTA)
// ==========================================
async function generarCedulaActivismoPDF(reg = {}, opciones = { vacia: false }) {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    alert('La librería PDF aún está cargando. Intenta de nuevo en un segundo.');
    return;
  }

  const esVacia = Boolean(opciones && opciones.vacia);
  const logos = await obtenerLogosPDF();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
  const anchoPagina = doc.internal.pageSize.getWidth();
  const altoPagina = doc.internal.pageSize.getHeight();
  const margenX = 14;
  const anchoUtil = anchoPagina - margenX * 2;

  const folio = esVacia
    ? 'CRE / CZ / CR / JS - 2027 - ______'
    : construirFolioEstructura(reg.rol, reg.id);

  const fechaTexto = esVacia
    ? '____ / ____ / 202__'
    : (reg.creado_en
        ? new Date(reg.creado_en).toLocaleDateString('es-MX', { year: 'numeric', month: '2-digit', day: '2-digit' })
        : new Date().toLocaleDateString('es-MX', { year: 'numeric', month: '2-digit', day: '2-digit' }));

  const jerarquia = esVacia
    ? { rol: 'VACIA', coordRegional: null, coordZona: null, coordRuta: null }
    : obtenerCadenaJerarquicaRegistro(reg);

  const nombreCompleto = esVacia
    ? ''
    : (`${reg.nombres || ''} ${reg.apellido_paterno || ''} ${reg.apellido_materno || ''}`.trim()
        || `${reg.nombres || ''} ${reg.apellidos || ''}`.trim());

  const seccionINE = esVacia ? '' : (String(reg.seccion_ine || '').trim() || '-');
  const curpTexto = esVacia ? '' : (String(reg.curp || '').trim() || '-');
  const claveElectorTexto = esVacia ? '' : (String(reg.clave_elector || '').trim() || '-');

  const rolNormalizado = jerarquia.rol;
  const zonasReg = esVacia ? [] : parsearZonasRegistro(reg);

  let etiquetaTerritorialRol = 'ZONA ASIGNADA:';
  let valorTerritorialRol = `ZONA ${reg.zona || '-'}`;

  if (esVacia) {
    etiquetaTerritorialRol = 'ZONA(S) / RUTA / SECCIÓN ASIGNADA:';
    valorTerritorialRol = '';
  } else if (rolNormalizado === 'Coordinador Regional') {
    etiquetaTerritorialRol = 'ZONAS COORDINADAS:';
    valorTerritorialRol = zonasReg.length > 0 ? zonasReg.map(z => `ZONA ${z}`).join(', ') : 'SIN ZONAS ASIGNADAS';
  } else if (rolNormalizado === 'Coordinador de Ruta') {
    etiquetaTerritorialRol = 'RUTA ASIGNADA:';
    valorTerritorialRol = reg.ruta ? `RUTA ${reg.ruta}` : 'SIN RUTA ASIGNADA';
  } else if (rolNormalizado === 'Jefe de Sección') {
    etiquetaTerritorialRol = 'SECCIÓN ASIGNADA:';
    valorTerritorialRol = reg.seccion ? `SECCIÓN ${reg.seccion}` : 'SIN SECCIÓN ASIGNADA';
  }

  doc.setDrawColor(233, 213, 255);
  doc.setLineWidth(0.4);
  doc.rect(8, 8, anchoPagina - 16, altoPagina - 16, 'S');

  let y = 10;
  const altoHeaderBox = 20;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(107, 33, 168);
  doc.setLineWidth(0.55);
  doc.roundedRect(margenX, y, anchoUtil, altoHeaderBox, 2, 2, 'FD');

  doc.setFillColor(59, 7, 100);
  doc.rect(margenX, y + altoHeaderBox - 2.2, anchoUtil / 2, 2.2, 'F');
  doc.setFillColor(249, 115, 22);
  doc.rect(margenX + anchoUtil / 2, y + altoHeaderBox - 2.2, anchoUtil / 2, 2.2, 'F');

  const dimPar = calcularDimensionesLogo(logos.partido, 34, 15);
  if (dimPar) {
    doc.addImage(logos.partido.dataUrl, 'PNG', margenX + 4, y + (altoHeaderBox - 2.2 - dimPar.alto) / 2, dimPar.ancho, dimPar.alto);
  }

  doc.setTextColor(59, 7, 100);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.2);
  doc.text('CÉDULA DE ACTIVISMO Y MOVILIZACIÓN', anchoPagina / 2, y + 7.2, { align: 'center' });

  doc.setTextColor(234, 88, 12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.text('MOVIMIENTO CIUDADANO', anchoPagina / 2, y + 12.5, { align: 'center' });

  doc.setTextColor(107, 33, 168);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.text('ESTRUCTURA TERRITORIAL PRINCIPAL · CUNDUACÁN, TABASCO', anchoPagina / 2, y + 16.8, { align: 'center' });

  y += altoHeaderBox + 2;
  doc.setFillColor(255, 247, 237);
  doc.setDrawColor(249, 115, 22);
  doc.setLineWidth(0.4);
  doc.roundedRect(margenX, y, anchoUtil, 7.8, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(59, 7, 100);
  doc.text(`FOLIO: ${folio}`, margenX + 4, y + 5.1);

  doc.setTextColor(234, 88, 12);
  doc.text(`FECHA: ${fechaTexto}`, margenX + anchoUtil - 4, y + 5.1, { align: 'right' });

  y += 10;
  doc.setFillColor(59, 7, 100);
  doc.rect(margenX, y, anchoUtil, 5.8, 'F');
  doc.setFillColor(249, 115, 22);
  doc.rect(margenX, y, 3, 5.8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.text('I. DATOS PERSONALES DEL INTEGRANTE', margenX + 5, y + 4.1);

  y += 5.8;
  doc.setDrawColor(192, 132, 252);
  doc.setLineWidth(0.3);
  const tercio = anchoUtil / 3;
  const mitad = anchoUtil / 2;
  const altoCelda = 9;

  doc.rect(margenX, y, tercio, altoCelda, 'S');
  doc.rect(margenX + tercio, y, tercio, altoCelda, 'S');
  doc.rect(margenX + tercio * 2, y, tercio, altoCelda, 'S');

  doc.setTextColor(107, 33, 168);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  doc.text('APELLIDO PATERNO:', margenX + 2.2, y + 3);
  doc.text('APELLIDO MATERNO:', margenX + tercio + 2.2, y + 3);
  doc.text('NOMBRE(S):', margenX + tercio * 2 + 2.2, y + 3);

  if (!esVacia) {
    doc.setTextColor(31, 41, 55);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    doc.text(reg.apellido_paterno || '-', margenX + 2.2, y + 7.3);
    doc.text(reg.apellido_materno || '-', margenX + tercio + 2.2, y + 7.3);
    doc.text(reg.nombres || '-', margenX + tercio * 2 + 2.2, y + 7.3);
  }

  y += altoCelda;
  doc.rect(margenX, y, tercio, altoCelda, 'S');
  doc.rect(margenX + tercio, y, tercio, altoCelda, 'S');
  doc.rect(margenX + tercio * 2, y, tercio, altoCelda, 'S');

  doc.setTextColor(107, 33, 168);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  doc.text('FECHA DE NACIMIENTO:', margenX + 2.2, y + 3);
  doc.text('TELÉFONO DE CONTACTO:', margenX + tercio + 2.2, y + 3);
  doc.text('CORREO ELECTRÓNICO:', margenX + tercio * 2 + 2.2, y + 3);

  if (!esVacia) {
    doc.setTextColor(31, 41, 55);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.6);
    doc.text(reg.fecha_nacimiento || '-', margenX + 2.2, y + 7.3);
    doc.text(reg.telefono || '-', margenX + tercio + 2.2, y + 7.3);

    const correoTexto = String(reg.correo || '').trim() || '-';
    doc.setFontSize(correoTexto.length > 26 ? 7.1 : 8.3);
    const correoLineas = doc.splitTextToSize(correoTexto, tercio - 4);
    doc.text(correoLineas[0] || '-', margenX + tercio * 2 + 2.2, y + 7.3);
  }

  y += altoCelda + 2.2;
  doc.setFillColor(107, 33, 168);
  doc.rect(margenX, y, anchoUtil, 5.8, 'F');
  doc.setFillColor(249, 115, 22);
  doc.rect(margenX, y, 3, 5.8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.text('II. DATOS ELECTORALES (INE), UBICACIÓN Y ADSCRIPCIÓN TERRITORIAL', margenX + 5, y + 4.1);

  y += 5.8;
  doc.setDrawColor(192, 132, 252);
  doc.rect(margenX, y, tercio, altoCelda, 'S');
  doc.rect(margenX + tercio, y, tercio, altoCelda, 'S');
  doc.rect(margenX + tercio * 2, y, tercio, altoCelda, 'S');

  doc.setTextColor(107, 33, 168);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  doc.text('CURP:', margenX + 2.2, y + 3);
  doc.text('CLAVE DE ELECTOR:', margenX + tercio + 2.2, y + 3);
  doc.text('SECCIÓN ELECTORAL (INE):', margenX + tercio * 2 + 2.2, y + 3);

  if (!esVacia) {
    doc.setTextColor(31, 41, 55);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.text(curpTexto, margenX + 2.2, y + 7.3);
    doc.text(claveElectorTexto, margenX + tercio + 2.2, y + 7.3);
    doc.setFontSize(8.8);
    doc.text(seccionINE, margenX + tercio * 2 + 2.2, y + 7.3);
  }

  y += altoCelda;
  doc.rect(margenX, y, anchoUtil, 9.5, 'S');
  doc.setTextColor(107, 33, 168);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  doc.text('DOMICILIO INE:', margenX + 2.2, y + 3);

  if (!esVacia) {
    doc.setTextColor(31, 41, 55);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    const domLineas = doc.splitTextToSize(reg.localidad || '-', anchoUtil - 4.5);
    doc.text(domLineas.slice(0, 2), margenX + 2.2, y + 7);
  }

  y += 9.5;
  doc.rect(margenX, y, tercio, altoCelda, 'S');
  doc.rect(margenX + tercio, y, tercio, altoCelda, 'S');
  doc.rect(margenX + tercio * 2, y, tercio, altoCelda, 'S');

  doc.setTextColor(107, 33, 168);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  doc.text('MUNICIPIO:', margenX + 2.2, y + 3);
  doc.text('CÓDIGO POSTAL:', margenX + tercio + 2.2, y + 3);
  doc.setTextColor(234, 88, 12);
  doc.text('ROL EN LA ESTRUCTURA:', margenX + tercio * 2 + 2.2, y + 3);

  if (!esVacia) {
    doc.setTextColor(31, 41, 55);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.6);
    doc.text(reg.municipio || 'CUNDUACAN', margenX + 2.2, y + 7.3);
    doc.text(reg.codigo_postal || '-', margenX + tercio + 2.2, y + 7.3);
    doc.setTextColor(59, 7, 100);
    doc.setFont('helvetica', 'bold');
    doc.text(rolNormalizado.toUpperCase(), margenX + tercio * 2 + 2.2, y + 7.3);
  }

  y += altoCelda;
  if (esVacia) {
    doc.setFillColor(250, 247, 255);
    doc.rect(margenX, y, mitad, altoCelda, 'FD');
    doc.setFillColor(255, 247, 237);
    doc.rect(margenX + mitad, y, mitad, altoCelda, 'FD');
    doc.setTextColor(234, 88, 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.text('ZONA(S) / RUTA / SECCIÓN ASIGNADA:', margenX + 2.2, y + 3);
    doc.setTextColor(107, 33, 168);
    doc.text('COORDINADOR DE RUTA (SI APLICA):', margenX + mitad + 2.2, y + 3);
    y += altoCelda;

    doc.setFillColor(255, 247, 237);
    doc.rect(margenX, y, mitad, altoCelda, 'FD');
    doc.rect(margenX + mitad, y, mitad, altoCelda, 'FD');
    doc.text('COORDINADOR DE ZONA (SI APLICA):', margenX + 2.2, y + 3);
    doc.text('COORDINADOR REGIONAL (SI APLICA):', margenX + mitad + 2.2, y + 3);
    y += altoCelda;
  } else if (rolNormalizado === 'Coordinador Regional') {
    doc.setFillColor(250, 247, 255);
    doc.rect(margenX, y, anchoUtil, altoCelda, 'FD');
    doc.setTextColor(234, 88, 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.text(etiquetaTerritorialRol, margenX + 2.2, y + 3);
    doc.setTextColor(59, 7, 100);
    doc.setFontSize(8.6);
    const zonasLine = doc.splitTextToSize(valorTerritorialRol, anchoUtil - 4.5);
    doc.text(zonasLine[0] || valorTerritorialRol, margenX + 2.2, y + 7.3);
    y += altoCelda;
  } else if (rolNormalizado === 'Coordinador de Zona') {
    doc.setFillColor(250, 247, 255);
    doc.rect(margenX, y, mitad, altoCelda, 'FD');
    doc.setFillColor(255, 247, 237);
    doc.rect(margenX + mitad, y, mitad, altoCelda, 'FD');

    doc.setTextColor(234, 88, 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.text(etiquetaTerritorialRol, margenX + 2.2, y + 3);
    doc.text('COORDINADOR REGIONAL ASIGNADO:', margenX + mitad + 2.2, y + 3);

    doc.setTextColor(59, 7, 100);
    doc.setFontSize(8.6);
    doc.text(valorTerritorialRol, margenX + 2.2, y + 7.3);
    const nomRegLine = doc.splitTextToSize((jerarquia.coordRegional?.nombre || '-').toUpperCase(), mitad - 4.5);
    doc.text(nomRegLine[0] || '-', margenX + mitad + 2.2, y + 7.3);
    y += altoCelda;
  } else if (rolNormalizado === 'Coordinador de Ruta') {
    doc.setFillColor(250, 247, 255);
    doc.rect(margenX, y, tercio, altoCelda, 'FD');
    doc.setFillColor(255, 247, 237);
    doc.rect(margenX + tercio, y, tercio, altoCelda, 'FD');
    doc.rect(margenX + tercio * 2, y, tercio, altoCelda, 'FD');

    doc.setTextColor(234, 88, 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.text(etiquetaTerritorialRol, margenX + 2.2, y + 3);
    doc.text(`${(jerarquia.coordZona?.cargo || 'COORDINADOR DE ZONA').toUpperCase()}:`, margenX + tercio + 2.2, y + 3);
    doc.text('COORDINADOR REGIONAL:', margenX + tercio * 2 + 2.2, y + 3);

    doc.setTextColor(59, 7, 100);
    doc.setFontSize(8);
    const nomZonaLine = doc.splitTextToSize((jerarquia.coordZona?.nombre || '-').toUpperCase(), tercio - 4);
    const nomRegLine = doc.splitTextToSize((jerarquia.coordRegional?.nombre || '-').toUpperCase(), tercio - 4);
    doc.text(valorTerritorialRol, margenX + 2.2, y + 7.3);
    doc.text(nomZonaLine[0] || '-', margenX + tercio + 2.2, y + 7.3);
    doc.text(nomRegLine[0] || '-', margenX + tercio * 2 + 2.2, y + 7.3);
    y += altoCelda;
  } else {
    doc.setFillColor(250, 247, 255);
    doc.rect(margenX, y, mitad, altoCelda, 'FD');
    doc.setFillColor(255, 247, 237);
    doc.rect(margenX + mitad, y, mitad, altoCelda, 'FD');

    doc.setTextColor(234, 88, 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    doc.text(etiquetaTerritorialRol, margenX + 2.2, y + 3);
    doc.text(`${(jerarquia.coordRuta?.cargo || 'COORDINADOR DE RUTA').toUpperCase()}:`, margenX + mitad + 2.2, y + 3);

    doc.setTextColor(59, 7, 100);
    doc.setFontSize(8.3);
    const secAsigLine = doc.splitTextToSize(valorTerritorialRol, mitad - 4.5);
    const nomRutaLine = doc.splitTextToSize((jerarquia.coordRuta?.nombre || '-').toUpperCase(), mitad - 4.5);
    doc.text(secAsigLine[0] || valorTerritorialRol, margenX + 2.2, y + 7.3);
    doc.text(nomRutaLine[0] || '-', margenX + mitad + 2.2, y + 7.3);
    y += altoCelda;

    doc.setFillColor(255, 247, 237);
    doc.rect(margenX, y, mitad, altoCelda, 'FD');
    doc.rect(margenX + mitad, y, mitad, altoCelda, 'FD');

    doc.setTextColor(234, 88, 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    doc.text(`${(jerarquia.coordZona?.cargo || 'COORDINADOR DE ZONA').toUpperCase()}:`, margenX + 2.2, y + 3);
    doc.text('COORDINADOR REGIONAL:', margenX + mitad + 2.2, y + 3);

    doc.setTextColor(59, 7, 100);
    doc.setFontSize(8.3);
    const nomZonaLine = doc.splitTextToSize((jerarquia.coordZona?.nombre || '-').toUpperCase(), mitad - 4.5);
    const nomRegLine = doc.splitTextToSize((jerarquia.coordRegional?.nombre || '-').toUpperCase(), mitad - 4.5);
    doc.text(nomZonaLine[0] || '-', margenX + 2.2, y + 7.3);
    doc.text(nomRegLine[0] || '-', margenX + mitad + 2.2, y + 7.3);
    y += altoCelda;
  }

  y += 2.2;
  doc.setFillColor(234, 88, 12);
  doc.rect(margenX, y, anchoUtil, 5.8, 'F');
  doc.setFillColor(59, 7, 100);
  doc.rect(margenX, y, 3, 5.8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.text('III. DECLARACIÓN DE COMPROMISO Y PARTICIPACIÓN CIUDADANA', margenX + 5, y + 4.1);

  y += 5.8;
  const firmaY = altoPagina - 41;
  const altoCajaCompromiso = firmaY - y - 11.5;

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(233, 213, 255);
  doc.setLineWidth(0.35);
  doc.rect(margenX, y, anchoUtil, altoCajaCompromiso, 'FD');

  let yTexto = y + 4.8;
  doc.setTextColor(31, 41, 55);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);

  const textoDeclaracion = (document.getElementById('est-declaracion-txt')?.value || DECLARACION_COMPROMISO_DEFAULT).trim();
  const parrafos = textoDeclaracion.split('\n').map(p => p.trim()).filter(Boolean);

  const totalLineasAprox = parrafos.reduce((acc, p) => acc + doc.splitTextToSize(p, anchoUtil - 9).length, 0);
  const espacioDisponible = altoCajaCompromiso - 7.5;
  const pasoLinea = Math.min(4.6, Math.max(3.4, espacioDisponible / Math.max(1, totalLineasAprox + parrafos.length * 0.4)));
  const gapParrafo = Math.min(1.8, Math.max(0.95, pasoLinea * 0.35));

  parrafos.forEach(p => {
    const lineas = doc.splitTextToSize(p, anchoUtil - 9);
    doc.text(lineas, margenX + 4.5, yTexto);
    yTexto += lineas.length * pasoLinea + gapParrafo;
  });

  function dibujarColumnaFirma(xInicio, anchoCol, nombreFirma, cargoFirma, esNaranja = false) {
    doc.setDrawColor(esNaranja ? 234 : 59, esNaranja ? 88 : 7, esNaranja ? 12 : 100);
    doc.setLineWidth(0.42);
    doc.line(xInicio + 1.5, firmaY, xInicio + anchoCol - 1.5, firmaY);

    if (nombreFirma) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(anchoCol < 50 ? 6.6 : (nombreFirma.length > 26 ? 7.2 : 8.0));
      doc.setTextColor(59, 7, 100);
      const nomLineas = doc.splitTextToSize(nombreFirma.toUpperCase(), anchoCol - 2);
      doc.text(nomLineas[0] || '', xInicio + anchoCol / 2, firmaY + 4.0, { align: 'center' });
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(anchoCol < 50 ? 6.2 : 7.0);
    doc.setTextColor(234, 88, 12);
    const cargoLineas = doc.splitTextToSize(cargoFirma.toUpperCase(), anchoCol - 1.5);
    doc.text(cargoLineas.slice(0, 2), xInicio + anchoCol / 2, firmaY + (nombreFirma ? 7.6 : 4.2), { align: 'center' });
  }

  if (esVacia) {
    const gap4 = 4;
    const anchoCol4 = (anchoUtil - gap4 * 3) / 4;
    dibujarColumnaFirma(margenX, anchoCol4, '', 'FIRMA DEL INTEGRANTE', false);
    dibujarColumnaFirma(margenX + (anchoCol4 + gap4), anchoCol4, '', 'COORD. DE RUTA', true);
    dibujarColumnaFirma(margenX + (anchoCol4 + gap4) * 2, anchoCol4, '', 'COORD. DE ZONA', true);
    dibujarColumnaFirma(margenX + (anchoCol4 + gap4) * 3, anchoCol4, '', 'COORD. REGIONAL', true);
  } else if (rolNormalizado === 'Coordinador Regional') {
    const anchoCol1 = 96;
    const xCentrado = margenX + (anchoUtil - anchoCol1) / 2;
    dibujarColumnaFirma(xCentrado, anchoCol1, nombreCompleto, 'NOMBRE Y FIRMA · COORDINADOR REGIONAL', false);
  } else if (rolNormalizado === 'Coordinador de Zona') {
    const gap2 = 14;
    const anchoCol2 = (anchoUtil - gap2) / 2;
    dibujarColumnaFirma(margenX, anchoCol2, nombreCompleto, 'NOMBRE Y FIRMA · COORDINADOR DE ZONA', false);
    dibujarColumnaFirma(
      margenX + anchoCol2 + gap2,
      anchoCol2,
      jerarquia.coordRegional?.nombre || 'PENDIENTE DE ASIGNAR',
      'COORDINADOR REGIONAL',
      true
    );
  } else if (rolNormalizado === 'Coordinador de Ruta') {
    const gap3 = 7;
    const anchoCol3 = (anchoUtil - gap3 * 2) / 3;
    dibujarColumnaFirma(margenX, anchoCol3, nombreCompleto, 'FIRMA · COORDINADOR DE RUTA', false);
    dibujarColumnaFirma(
      margenX + anchoCol3 + gap3,
      anchoCol3,
      jerarquia.coordZona?.nombre || 'PENDIENTE',
      jerarquia.coordZona?.cargo || 'COORDINADOR DE ZONA',
      true
    );
    dibujarColumnaFirma(
      margenX + (anchoCol3 + gap3) * 2,
      anchoCol3,
      jerarquia.coordRegional?.nombre || 'PENDIENTE',
      'COORDINADOR REGIONAL',
      true
    );
  } else {
    const gap4 = 4;
    const anchoCol4 = (anchoUtil - gap4 * 3) / 4;
    dibujarColumnaFirma(margenX, anchoCol4, nombreCompleto, 'JEFE DE SECCIÓN', false);
    dibujarColumnaFirma(
      margenX + (anchoCol4 + gap4),
      anchoCol4,
      jerarquia.coordRuta?.nombre || 'PENDIENTE',
      jerarquia.coordRuta?.cargo || 'COORD. DE RUTA',
      true
    );
    dibujarColumnaFirma(
      margenX + (anchoCol4 + gap4) * 2,
      anchoCol4,
      jerarquia.coordZona?.nombre || 'PENDIENTE',
      jerarquia.coordZona?.cargo || 'COORD. DE ZONA',
      true
    );
    dibujarColumnaFirma(
      margenX + (anchoCol4 + gap4) * 3,
      anchoCol4,
      jerarquia.coordRegional?.nombre || 'PENDIENTE',
      'COORD. REGIONAL',
      true
    );
  }

  const footerY = altoPagina - 22;
  doc.setDrawColor(249, 115, 22);
  doc.setLineWidth(0.4);
  doc.line(margenX, footerY - 3, margenX + anchoUtil, footerY - 3);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(75, 85, 99);
  const textoAviso = (document.getElementById('est-aviso-privacidad')?.value || AVISO_PRIVACIDAD_DEFAULT).trim();
  const lineasAviso = doc.splitTextToSize(textoAviso, anchoUtil);
  doc.text(lineasAviso.slice(0, 3), margenX, footerY);

  const apellidoArchivo = String(reg.apellido_paterno || 'EST')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ñ/gi, 'N')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '') || 'EST';

  const nombreArchivo = esVacia
    ? 'Cedula_Activismo_Vacia_Cunduacan_2027.pdf'
    : `Cedula_Activismo_${folio}_${apellidoArchivo}.pdf`;

  doc.save(nombreArchivo);
}

function editarEstructura(id) {
  const e = cacheEstructura.find(item => item.id === id);
  if (!e) return;
  snapshotEscaneoEstructura = null;

  document.getElementById('est-id').value = e.id;
  const rolNormalizado = e.rol === 'Coordinador de Sección' ? 'Jefe de Sección' : e.rol;
  document.getElementById('est-rol').value = rolNormalizado;

  const grupoZona = document.getElementById('grupo-est-zona');
  const inputZona = document.getElementById('est-zona');
  const grupoRuta = document.getElementById('grupo-est-ruta');
  const inputRuta = document.getElementById('est-ruta');
  const grupoRegional = document.getElementById('grupo-est-zonas-regional');
  const grupoSecciones = document.getElementById('grupo-est-secciones');

  if (rolNormalizado === 'Coordinador Regional') {
    if (grupoZona) grupoZona.classList.add('oculto');
    if (inputZona) inputZona.required = false;
    if (grupoRuta) grupoRuta.classList.add('oculto');
    if (inputRuta) inputRuta.required = false;
    if (grupoRegional) grupoRegional.classList.remove('oculto');
    if (grupoSecciones) grupoSecciones.classList.add('oculto');

    zonasRegionalSeleccionadasEst = new Set(parsearZonasRegistro(e));
    renderizarChipsZonasRegional();
  } else {
    if (grupoRegional) grupoRegional.classList.add('oculto');
    if (grupoZona) grupoZona.classList.remove('oculto');
    if (inputZona) inputZona.required = true;
    if (grupoSecciones) grupoSecciones.classList.remove('oculto');

    if (rolNormalizado === 'Coordinador de Zona') {
      if (grupoRuta) grupoRuta.classList.add('oculto');
      if (inputRuta) inputRuta.required = false;
    } else {
      if (grupoRuta) grupoRuta.classList.remove('oculto');
      if (inputRuta) inputRuta.required = true;
    }

    poblarZonasDisponiblesEstructura(false);
    const selZona = document.getElementById('est-zona');
    if (selZona) selZona.value = String(e.zona);

    poblarRutasDisponiblesEstructura(false);
    const selRuta = document.getElementById('est-ruta');
    if (e.ruta && selRuta) selRuta.value = String(e.ruta);

    const secsArr = String(e.seccion || '').split(',').map(s => s.trim()).filter(Boolean);
    seccionesSeleccionadasEst = new Set(secsArr);
    actualizarBotonConfigEnEstructura();
    renderizarChipsSeccionesEstructura();
  }

  let pat = e.apellido_paterno || '';
  let mat = e.apellido_materno || '';
  if (!pat && e.apellidos) {
    const partes = String(e.apellidos).split(/\s+/);
    pat = partes[0] || '';
    mat = partes.slice(1).join(' ');
  }

  document.getElementById('est-apellido-paterno').value = pat;
  document.getElementById('est-apellido-materno').value = mat;
  document.getElementById('est-nombres').value = e.nombres || '';
  document.getElementById('est-fecha-nacimiento').value = e.fecha_nacimiento || '';
  document.getElementById('est-telefono').value = e.telefono || '';
  document.getElementById('est-correo').value = e.correo || '';
  document.getElementById('est-curp').value = e.curp || '';
  document.getElementById('est-clave-elector').value = e.clave_elector || '';
  document.getElementById('est-localidad').value = e.localidad || '';
  document.getElementById('est-municipio').value = e.municipio || 'CUNDUACAN';
  document.getElementById('est-cp').value = e.codigo_postal || '';

  const secsArr = String(e.seccion || '').split(',').map(s => s.trim()).filter(Boolean);
  document.getElementById('est-seccion-principal').value = e.seccion_ine || secsArr[0] || '';

  actualizarEnlaceSuperiorEstructura();
  actualizarPreviewFolioEstructura();

  document.getElementById('titulo-form-est').textContent = 'Editar Integrante de Estructura';
  document.getElementById('btn-cancelar-est').classList.remove('oculto');
  document.getElementById('form-estructura').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function resetFormEstructura() {
  snapshotEscaneoEstructura = null;
  document.getElementById('form-estructura').reset();
  document.getElementById('est-id').value = '';
  document.getElementById('est-municipio').value = 'CUNDUACAN';
  seccionesSeleccionadasEst.clear();
  zonasRegionalSeleccionadasEst.clear();
  alCambiarRolEstructura();
  actualizarPreviewFolioEstructura();
  document.getElementById('titulo-form-est').textContent = 'Registrar Integrante en Estructura Principal';
  document.getElementById('btn-cancelar-est').classList.add('oculto');
  document.getElementById('estado-ine-estructura').classList.add('oculto');
}

async function eliminarEstructura(id) {
  if (!confirm('¿Eliminar este integrante de la estructura (también se quitará su registro automático de simpatizantes)?')) return;
  const res = await fetch(`/api/estructura/${id}`, { method: 'DELETE' });
  if (res.ok) {
    await Promise.all([cargarEstructura(), cargarSimpatizantes(), cargarAvances()]);
  }
}

async function importarExcelEstructura(e) {
  const archivo = e.target.files[0];
  if (!archivo) return;
  const buffer = await archivo.arrayBuffer();
  const wb = XLSX.read(buffer);
  const hoja = wb.Sheets[wb.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json(hoja);

  const registros = filas.map(f => ({
    zona: f.Zona || f.zona || f.ZONA,
    zonas: f.Zonas || f.zonas || f.ZONAS || f.Zona || f.zona || '',
    ruta: f.Ruta || f.ruta || f.RUTA || null,
    rol: f.Cargo || f.cargo || f.CARGO || f.Rol || f.rol || 'Jefe de Sección',
    secciones: f.Secciones || f.secciones || f.SECCIONES || f.Seccion || f.seccion || '',
    seccion_ine: f.Seccion_INE || f.seccion_ine || f.Seccion || f.seccion || '',
    curp: f.CURP || f.curp || f.Curp || '',
    clave_elector: f.Clave_Elector || f.clave_elector || f['Clave de Elector'] || f.CLAVE_ELECTOR || '',
    apellido_paterno: f.Apellido_Paterno || f.apellido_paterno || '',
    apellido_materno: f.Apellido_Materno || f.apellido_materno || '',
    nombres: f.Nombres || f.nombres || f.NOMBRES || '',
    apellidos: f.Apellidos || f.apellidos || f.APELLIDOS || '',
    fecha_nacimiento: f.Fecha_Nacimiento || f.fecha_nacimiento || '',
    telefono: f.Telefono || f.telefono || f.TELEFONO || '',
    correo: f.Correo || f.correo || f.CORREO || f.Email || f.email || '',
    localidad: f.Localidad || f.localidad || f.LOCALIDAD || f.Domicilio || '',
    municipio: f.Municipio || f.municipio || 'CUNDUACAN',
    codigo_postal: f.CP || f.Codigo_Postal || f.codigo_postal || ''
  }));

  const res = await fetch('/api/estructura/importar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ registros })
  });
  const data = await res.json();
  alert(data.mensaje || data.error);
  e.target.value = '';
  await Promise.all([cargarEstructura(), cargarSimpatizantes(), cargarAvances()]);
}

function exportarPDFEstructura() {
  const filas = obtenerEstructuraFiltrada().map(e => {
    const folio = construirFolioEstructura(e.rol, e.id);
    const jerarquia = obtenerCadenaJerarquicaRegistro(e);
    const zonasReg = parsearZonasRegistro(e);
    const zonaRutaTxt = e.rol === 'Coordinador Regional'
      ? zonasReg.map(z => `Z-${z}`).join(', ')
      : `Zona ${e.zona}${e.ruta ? ' / R-' + e.ruta : ''}`;

    return [
      folio,
      zonaRutaTxt,
      e.rol,
      e.seccion,
      `${e.nombres} ${e.apellidos}`,
      e.curp || '-',
      e.clave_elector || '-',
      e.telefono || '-',
      jerarquia.resumenTexto
    ];
  });
  generarPDFTabla({
    titulo: 'Estructura Territorial Principal',
    subtitulo: 'Coordinación Regional · 20 Zonas · 37 Rutas · 60 Secciones',
    columnas: ['Folio', 'Zona(s) / Ruta', 'Cargo', 'Secciones', 'Nombre Completo', 'CURP', 'Clave Elector', 'Teléfono', 'Superiores Jerárquicos'],
    filas,
    nombreArchivo: 'Estructura_Principal_Cunduacan_2027.pdf'
  });
}

// ==========================================
// 4C. MI ZONA (SOLO LECTURA PARA COORDINADOR DE ZONA) + MAPA LEAFLET + PDF
// ==========================================
const PALETA_RUTAS_MAPA = [
  '#7e22ce', '#ea580c', '#0284c7', '#15803d', '#be185d',
  '#ca8a04', '#4f46e5', '#0d9488', '#b91c1c', '#65a30d'
];

function obtenerColorRutaMapa(indiceRuta) {
  return PALETA_RUTAS_MAPA[Math.abs(Number(indiceRuta) || 0) % PALETA_RUTAS_MAPA.length];
}

function obtenerZonaActivaMiZona() {
  if (esCoordZona()) {
    return Number(usuarioActual?.zona_asignada || 0);
  }
  const sel = document.getElementById('cz-selector-zona');
  return Number(sel?.value || 1);
}

function abrirSIGE8INE(secOpcional = '') {
  if (secOpcional && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(String(secOpcional)).catch(() => {});
  }
  window.open(URL_SIGE8_INE, '_blank', 'noopener,noreferrer');
}

async function cargarMiZona() {
  const zonaNum = obtenerZonaActivaMiZona();
  const contenedor = document.getElementById('cz-contenedor-rutas');
  if (!zonaNum) {
    if (contenedor) {
      contenedor.innerHTML = '<p style="color:#b45309; padding:12px;">Este usuario aún no tiene una Zona asignada. Solicita al administrador asignarle su zona.</p>';
    }
    return;
  }

  try {
    const [zonaRes] = await Promise.all([
      fetch(`/api/mi-zona/${zonaNum}`),
      cacheGeoJSONMapa ? Promise.resolve() : verificarEstadoGeoJSON()
    ]);

    const data = await zonaRes.json();
    if (!zonaRes.ok) {
      if (contenedor) {
        contenedor.innerHTML = `<p style="color:#b91c1c; padding:12px;">${data.error || 'No se pudo cargar la información de la zona.'}</p>`;
      }
      return;
    }

    cacheMiZona = data;
    seccionResaltadaMapa = null;

    const tituloEl = document.getElementById('cz-titulo-zona');
    if (tituloEl) tituloEl.textContent = `Zona ${data.zona} · Estructura Territorial y Promotores`;

    const regNom = document.getElementById('cz-regional-nombre');
    const regDet = document.getElementById('cz-regional-detalle');
    if (regNom && regDet) {
      if (data.coordinador_regional) {
        regNom.textContent = data.coordinador_regional.nombre_completo;
        regDet.textContent = [
          data.coordinador_regional.folio,
          data.coordinador_regional.telefono ? `Tel: ${data.coordinador_regional.telefono}` : ''
        ].filter(Boolean).join(' · ') || 'Coordinador Regional';
      } else {
        regNom.textContent = 'Sin asignar';
        regDet.textContent = 'Pendiente de registro';
      }
    }

    const zonNom = document.getElementById('cz-zona-nombre');
    const zonDet = document.getElementById('cz-zona-detalle');
    if (zonNom && zonDet) {
      if (data.coordinador_zona) {
        zonNom.textContent = data.coordinador_zona.nombre_completo;
        zonDet.textContent = [
          data.coordinador_zona.folio,
          data.coordinador_zona.telefono ? `Tel: ${data.coordinador_zona.telefono}` : ''
        ].filter(Boolean).join(' · ') || `Coordinador de Zona ${data.zona}`;
      } else {
        zonNom.textContent = 'Sin asignar';
        zonDet.textContent = 'Pendiente de registro';
      }
    }

    const kpiRutas = document.getElementById('cz-kpi-rutas');
    const kpiSecs = document.getElementById('cz-kpi-secciones');
    const kpiProms = document.getElementById('cz-kpi-promotores');
    if (kpiRutas) kpiRutas.textContent = data.rutas.length;
    if (kpiSecs) kpiSecs.textContent = data.todas_secciones.length;
    if (kpiProms) kpiProms.textContent = data.total_promotores;

    // Poblar filtros de ruta y sección (estructura y mapa)
    const filtroRutaEst = document.getElementById('cz-filtro-ruta');
    const filtroRutaMapa = document.getElementById('cz-mapa-filtro-ruta');
    const filtroSecMapa = document.getElementById('cz-mapa-filtro-seccion');

    const opcionesRutas = '<option value="">Todas las rutas de la zona</option>' +
      data.rutas.map(r => `<option value="${r.ruta}">Ruta ${r.ruta} (${r.secciones.length} secciones)</option>`).join('');

    if (filtroRutaEst) filtroRutaEst.innerHTML = opcionesRutas;
    if (filtroRutaMapa) filtroRutaMapa.innerHTML = opcionesRutas;

    if (filtroSecMapa) {
      filtroSecMapa.innerHTML = '<option value="">Ir a una sección específica...</option>' +
        data.rutas.flatMap(r =>
          r.secciones.map(s => `<option value="${s.seccion}">Sección ${s.seccion} (Ruta ${r.ruta})</option>`)
        ).join('');
    }

    renderizarEstructuraMiZona();
    renderizarMapaMiZona();
  } catch (err) {
    console.error('Error al cargar Mi Zona:', err);
  }
}

function renderizarEstructuraMiZona() {
  const contenedor = document.getElementById('cz-contenedor-rutas');
  if (!contenedor || !cacheMiZona) return;

  const fRuta = document.getElementById('cz-filtro-ruta')?.value || '';
  const fBusq = quitarAcentosPreservandoEnie(document.getElementById('cz-filtro-busqueda')?.value || '').trim().toUpperCase();

  if (!cacheMiZona.rutas || cacheMiZona.rutas.length === 0) {
    contenedor.innerHTML = `
      <div style="text-align:center; color:#6b7280; padding:20px;">
        Aún no hay rutas ni secciones armadas para la <strong>Zona ${cacheMiZona.zona}</strong>.
      </div>
    `;
    return;
  }

  const bloquesHtml = cacheMiZona.rutas
    .filter(r => !fRuta || String(r.ruta) === String(fRuta))
    .map((r, idxRuta) => {
      const colorBorde = obtenerColorRutaMapa(idxRuta);
      const coordRuta = r.coordinador_ruta;
      const textoCoordRuta = coordRuta
        ? `${coordRuta.nombre_completo} ${coordRuta.telefono || ''} ${coordRuta.localidad || ''}`.toUpperCase()
        : '';

      const seccionesFiltradas = r.secciones.filter(secObj => {
        if (!fBusq) return true;
        if (textoCoordRuta.includes(fBusq)) return true;
        if (String(secObj.seccion).includes(fBusq)) return true;
        if (secObj.jefe_seccion) {
          const txtJefe = `${secObj.jefe_seccion.nombre_completo} ${secObj.jefe_seccion.telefono || ''} ${secObj.jefe_seccion.localidad || ''}`.toUpperCase();
          if (txtJefe.includes(fBusq)) return true;
        }
        return secObj.promotores.some(p =>
          `${p.nombre} ${p.telefono || ''} ${p.localidad || ''}`.toUpperCase().includes(fBusq)
        );
      });

      if (fBusq && seccionesFiltradas.length === 0 && !textoCoordRuta.includes(fBusq)) {
        return '';
      }

      const seccionesHtml = seccionesFiltradas.map(secObj => {
        const jefe = secObj.jefe_seccion;
        const proms = secObj.promotores || [];

        const tablaPromotoresHtml = proms.length === 0
          ? '<p style="margin:6px 0 0; font-size:0.82rem; color:#9ca3af; font-style:italic;">Sin promotores registrados en esta sección.</p>'
          : `
            <div class="tabla-wrap" style="margin-top:8px;">
              <table class="subtabla-detalle">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Promotor</th>
                    <th>Teléfono</th>
                    <th>Localidad / Dirección</th>
                  </tr>
                </thead>
                <tbody>
                  ${proms.map((p, idx) => `
                    <tr>
                      <td><strong>${idx + 1}</strong></td>
                      <td><strong>${p.nombre}</strong></td>
                      <td>${p.telefono || '-'}</td>
                      <td>${p.localidad || '-'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `;

        return `
          <div style="background:#ffffff; border:1px solid #e9d5ff; border-radius:10px; padding:12px; margin-top:10px;">
            <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
              <div>
                <span class="badge badge-morado">Sección ${secObj.seccion}</span>
                <strong style="margin-left:6px; color:#1f2937;">
                  Jefe de Sección: ${jefe ? jefe.nombre_completo : '<span style="color:#9ca3af; font-weight:400;">Sin asignar</span>'}
                </strong>
                ${jefe ? `<div style="font-size:0.8rem; color:#6b7280; margin-top:3px;">${[jefe.folio, jefe.telefono ? 'Tel: ' + jefe.telefono : '', jefe.localidad || ''].filter(Boolean).join(' · ')}</div>` : ''}
              </div>
              <div style="display:flex; align-items:center; gap:6px;">
                <span class="badge badge-verde">Promotores: ${proms.length}</span>
                <button type="button" class="btn btn-sm btn-editar no-print" onclick="verSeccionEnMapa('${secObj.seccion}')">📍 Ver en Mapa</button>
              </div>
            </div>
            ${tablaPromotoresHtml}
          </div>
        `;
      }).join('');

      return `
        <div style="background:#faf7ff; border:1.5px solid #e9d5ff; border-left:5px solid ${colorBorde}; border-radius:12px; padding:14px; margin-bottom:16px;">
          <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
            <div>
              <h4 style="margin:0; color:var(--morado-oscuro); font-size:1.02rem;">Ruta ${r.ruta} · Coordinador de Ruta</h4>
              <div style="margin-top:3px; font-size:0.92rem;">
                <strong>${coordRuta ? coordRuta.nombre_completo : '<span style="color:#9ca3af;">Sin coordinador de ruta asignado</span>'}</strong>
              </div>
              ${coordRuta ? `<div style="font-size:0.8rem; color:#6b7280; margin-top:2px;">${[coordRuta.folio, coordRuta.telefono ? 'Tel: ' + coordRuta.telefono : '', coordRuta.correo || '', coordRuta.localidad || ''].filter(Boolean).join(' · ')}</div>` : ''}
            </div>
            <button type="button" class="btn btn-sm btn-morado no-print" onclick="verRutaEnMapa(${r.ruta})">🗺️ Enfocar Ruta ${r.ruta}</button>
          </div>
          ${seccionesHtml}
        </div>
      `;
    })
    .filter(Boolean);

  contenedor.innerHTML = bloquesHtml.length > 0
    ? bloquesHtml.join('')
    : '<p style="text-align:center; color:#6b7280; padding:16px;">No se encontraron resultados con ese filtro de búsqueda.</p>';
}

function inicializarMapaLeafletSiHaceFalta() {
  const divMapa = document.getElementById('mapa-mi-zona');
  if (!divMapa || typeof window.L === 'undefined') return false;

  if (!mapaLeafletMiZona) {
    mapaLeafletMiZona = window.L.map('mapa-mi-zona', {
      center: [18.065, -93.173],
      zoom: 12
    });
    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap · Cartografía INE Cunduacán',
      maxZoom: 18
    }).addTo(mapaLeafletMiZona);
  }
  return true;
}

function obtenerInfoSeccionEnMiZona(sec) {
  if (!cacheMiZona || !cacheMiZona.rutas) return null;
  for (let i = 0; i < cacheMiZona.rutas.length; i++) {
    const r = cacheMiZona.rutas[i];
    const secObj = r.secciones.find(s => s.seccion === sec);
    if (secObj) {
      return {
        ruta: r.ruta,
        indiceRuta: i,
        coordinador_ruta: r.coordinador_ruta,
        jefe_seccion: secObj.jefe_seccion,
        promotores: secObj.promotores || []
      };
    }
  }
  return null;
}

function renderizarMapaMiZona() {
  const cajaEstado = document.getElementById('cz-mapa-estado');
  if (!inicializarMapaLeafletSiHaceFalta()) {
    mostrarEstadoINE('mapaMiZona', 'La librería de mapas aún está cargando. Recarga en unos segundos.', 'alerta');
    return;
  }

  setTimeout(() => {
    if (mapaLeafletMiZona) mapaLeafletMiZona.invalidateSize();
  }, 150);

  if (capaGeoJSONMiZona) {
    mapaLeafletMiZona.removeLayer(capaGeoJSONMiZona);
    capaGeoJSONMiZona = null;
  }
  capasPorSeccionMapa.clear();

  if (!cacheGeoJSONMapa || !Array.isArray(cacheGeoJSONMapa.features) || cacheGeoJSONMapa.features.length === 0) {
    mostrarEstadoINE(
      'mapaMiZona',
      'Cartografía GeoJSON pendiente: el administrador puede subir el archivo .geojson de las 60 secciones de Cunduacán en "Armado de Zonas" para activar los polígonos y el zoom automático. Mientras tanto, puedes usar el botón "Abrir SIGE8 Oficial".',
      'alerta'
    );
    mapaLeafletMiZona.setView([18.065, -93.173], 12);
    return;
  }

  if (cajaEstado) cajaEstado.classList.add('oculto');

  capaGeoJSONMiZona = window.L.geoJSON(cacheGeoJSONMapa, {
    style: (feature) => {
      const sec = String(feature.properties?.SECCION || '').padStart(4, '0');
      const info = obtenerInfoSeccionEnMiZona(sec);
      if (info) {
        const color = obtenerColorRutaMapa(info.indiceRuta);
        return {
          color: color,
          weight: seccionResaltadaMapa === sec ? 3.5 : 2,
          fillColor: color,
          fillOpacity: seccionResaltadaMapa === sec ? 0.52 : 0.28
        };
      }
      return {
        color: '#9ca3af',
        weight: 1,
        fillColor: '#e5e7eb',
        fillOpacity: 0.14
      };
    },
    onEachFeature: (feature, layer) => {
      const sec = String(feature.properties?.SECCION || '').padStart(4, '0');
      const info = obtenerInfoSeccionEnMiZona(sec);
      capasPorSeccionMapa.set(sec, { layer, info });

      if (info) {
        layer.bindTooltip(`Sec. ${sec} (R-${info.ruta})`, {
          direction: 'center',
          sticky: true
        });
        const jefeNom = info.jefe_seccion ? info.jefe_seccion.nombre_completo : 'Sin asignar';
        const coordRutaNom = info.coordinador_ruta ? info.coordinador_ruta.nombre_completo : 'Sin asignar';
        const listaProms = info.promotores.length > 0
          ? `<br><strong>Promotores (${info.promotores.length}):</strong><br>${info.promotores.slice(0, 6).map(p => `• ${p.nombre}`).join('<br>')}${info.promotores.length > 6 ? `<br><em>...y ${info.promotores.length - 6} más</em>` : ''}`
          : '<br><strong>Promotores:</strong> 0';

        layer.bindPopup(`
          <div style="font-size:0.84rem; line-height:1.4;">
            <strong style="color:#581c87; font-size:0.95rem;">Sección ${sec} · Ruta ${info.ruta}</strong><br>
            <strong>Coord. Ruta:</strong> ${coordRutaNom}<br>
            <strong>Jefe de Sección:</strong> ${jefeNom}
            ${listaProms}
          </div>
        `);
      } else {
        layer.bindTooltip(`Sección ${sec} (Otra zona)`, { sticky: true });
      }
    }
  }).addTo(mapaLeafletMiZona);

  enfocarMapaZonaCompleta();
}

function enfocarMapaZonaCompleta() {
  if (!mapaLeafletMiZona || !cacheMiZona) return;
  seccionResaltadaMapa = null;

  const selRuta = document.getElementById('cz-mapa-filtro-ruta');
  const selSec = document.getElementById('cz-mapa-filtro-seccion');
  if (selRuta) selRuta.value = '';
  if (selSec) selSec.value = '';

  const grupo = window.L.featureGroup();
  (cacheMiZona.todas_secciones || []).forEach(sec => {
    const entry = capasPorSeccionMapa.get(sec);
    if (entry && entry.layer) grupo.addLayer(entry.layer);
  });

  if (grupo.getLayers().length > 0) {
    mapaLeafletMiZona.fitBounds(grupo.getBounds(), { padding: [24, 24] });
  } else if (capaGeoJSONMiZona) {
    mapaLeafletMiZona.fitBounds(capaGeoJSONMiZona.getBounds(), { padding: [20, 20] });
  }
}

function enfocarMapaPorRuta() {
  if (!mapaLeafletMiZona || !cacheMiZona) return;
  const rutaVal = Number(document.getElementById('cz-mapa-filtro-ruta')?.value || 0);
  const selSec = document.getElementById('cz-mapa-filtro-seccion');
  if (selSec) selSec.value = '';
  seccionResaltadaMapa = null;

  if (!rutaVal) {
    enfocarMapaZonaCompleta();
    return;
  }

  const rutaObj = cacheMiZona.rutas.find(r => Number(r.ruta) === rutaVal);
  if (!rutaObj) return;

  const grupo = window.L.featureGroup();
  rutaObj.secciones.forEach(s => {
    const entry = capasPorSeccionMapa.get(s.seccion);
    if (entry && entry.layer) grupo.addLayer(entry.layer);
  });

  if (grupo.getLayers().length > 0) {
    mapaLeafletMiZona.fitBounds(grupo.getBounds(), { padding: [30, 30] });
  }
}

function enfocarMapaPorSeccion() {
  if (!mapaLeafletMiZona) return;
  const sec = document.getElementById('cz-mapa-filtro-seccion')?.value || '';
  if (!sec) {
    enfocarMapaZonaCompleta();
    return;
  }
  const entry = capasPorSeccionMapa.get(sec);
  if (entry && entry.layer) {
    seccionResaltadaMapa = sec;
    if (capaGeoJSONMiZona) capaGeoJSONMiZona.resetStyle();
    entry.layer.setStyle({ weight: 4, fillOpacity: 0.55 });
    mapaLeafletMiZona.fitBounds(entry.layer.getBounds(), { padding: [40, 40], maxZoom: 15 });
    entry.layer.openPopup();
  }
}

function verSeccionEnMapa(sec) {
  const cardMapa = document.getElementById('card-mapa-mi-zona');
  const selSec = document.getElementById('cz-mapa-filtro-seccion');
  if (selSec) selSec.value = sec;
  if (cardMapa) cardMapa.scrollIntoView({ behavior: 'smooth', block: 'start' });
  setTimeout(() => {
    if (mapaLeafletMiZona) mapaLeafletMiZona.invalidateSize();
    enfocarMapaPorSeccion();
  }, 250);
}

function verRutaEnMapa(rutaNum) {
  const cardMapa = document.getElementById('card-mapa-mi-zona');
  const selRuta = document.getElementById('cz-mapa-filtro-ruta');
  if (selRuta) selRuta.value = String(rutaNum);
  if (cardMapa) cardMapa.scrollIntoView({ behavior: 'smooth', block: 'start' });
  setTimeout(() => {
    if (mapaLeafletMiZona) mapaLeafletMiZona.invalidateSize();
    enfocarMapaPorRuta();
  }, 250);
}

async function exportarPDFMiZona() {
  if (!cacheMiZona) {
    alert('Primero carga la información de la zona.');
    return;
  }
  if (!window.jspdf || !window.jspdf.jsPDF) {
    alert('La librería PDF aún está cargando. Intenta de nuevo en un segundo.');
    return;
  }

  const logos = await obtenerLogosPDF();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
  const anchoPagina = doc.internal.pageSize.getWidth();
  const fechaHora = new Date().toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });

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
  doc.text(`Cunduacán 2027 · Estructura y Promotores de la Zona ${cacheMiZona.zona}`, anchoPagina / 2, 10, { align: 'center' });

  const nomRegional = cacheMiZona.coordinador_regional ? cacheMiZona.coordinador_regional.nombre_completo : 'SIN ASIGNAR';
  const nomZona = cacheMiZona.coordinador_zona ? cacheMiZona.coordinador_zona.nombre_completo : 'SIN ASIGNAR';

  doc.setTextColor(88, 28, 135);
  doc.setFontSize(8.3);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Coord. Regional: ${nomRegional}  |  Coord. Zona ${cacheMiZona.zona}: ${nomZona}  |  Generado: ${fechaHora}`,
    anchoPagina / 2,
    16.5,
    { align: 'center' }
  );

  const filasCuerpo = [];
  const metaFilas = [];

  filasCuerpo.push([
    'REGIONAL',
    'COORDINADOR REGIONAL (SUPERIOR)',
    nomRegional,
    cacheMiZona.coordinador_regional?.telefono || '-',
    cacheMiZona.coordinador_regional?.localidad || '-'
  ]);
  metaFilas.push({ tipo: 'superior' });

  filasCuerpo.push([
    `ZONA ${cacheMiZona.zona}`,
    'COORDINADOR DE ZONA',
    nomZona,
    cacheMiZona.coordinador_zona?.telefono || '-',
    cacheMiZona.coordinador_zona?.localidad || '-'
  ]);
  metaFilas.push({ tipo: 'zona' });

  cacheMiZona.rutas.forEach(r => {
    filasCuerpo.push([
      `RUTA ${r.ruta}`,
      'COORDINADOR DE RUTA',
      r.coordinador_ruta ? r.coordinador_ruta.nombre_completo : 'SIN ASIGNAR',
      r.coordinador_ruta?.telefono || '-',
      r.coordinador_ruta?.localidad || '-'
    ]);
    metaFilas.push({ tipo: 'ruta' });

    r.secciones.forEach(s => {
      filasCuerpo.push([
        `   Sec. ${s.seccion}`,
        'JEFE DE SECCIÓN',
        s.jefe_seccion ? s.jefe_seccion.nombre_completo : 'SIN ASIGNAR',
        s.jefe_seccion?.telefono || '-',
        s.jefe_seccion?.localidad || '-'
      ]);
      metaFilas.push({ tipo: 'seccion' });

      if (s.promotores.length === 0) {
        filasCuerpo.push(['', '   Promotores', '   Sin promotores registrados en esta sección', '', '']);
        metaFilas.push({ tipo: 'vacio' });
      } else {
        s.promotores.forEach((p, idx) => {
          filasCuerpo.push([
            `      #${idx + 1}`,
            '   Promotor',
            `   • ${p.nombre}`,
            p.telefono || '-',
            p.localidad || '-'
          ]);
          metaFilas.push({ tipo: 'promotor' });
        });
      }
    });
  });

  doc.autoTable({
    head: [['Territorio', 'Nivel / Cargo', 'Nombre Completo', 'Teléfono', 'Localidad / Dirección']],
    body: filasCuerpo,
    startY: 28,
    theme: 'grid',
    styles: {
      fontSize: 7.8,
      cellPadding: 2.2,
      textColor: [31, 41, 55],
      lineColor: [233, 213, 255],
      lineWidth: 0.2
    },
    headStyles: {
      fillColor: [107, 33, 168],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8
    },
    didParseCell: (data) => {
      if (data.section !== 'body') return;
      const meta = metaFilas[data.row.index];
      if (!meta) return;

      if (meta.tipo === 'superior') {
        data.cell.styles.fillColor = [255, 247, 237];
        data.cell.styles.textColor = [154, 52, 18];
        data.cell.styles.fontStyle = 'bold';
      } else if (meta.tipo === 'zona' || meta.tipo === 'ruta') {
        data.cell.styles.fillColor = [243, 232, 255];
        data.cell.styles.textColor = [59, 7, 100];
        data.cell.styles.fontStyle = 'bold';
      } else if (meta.tipo === 'seccion') {
        data.cell.styles.fillColor = [250, 247, 255];
        data.cell.styles.fontStyle = 'bold';
      } else if (meta.tipo === 'vacio') {
        data.cell.styles.textColor = [107, 114, 128];
        data.cell.styles.fontStyle = 'italic';
      }
    },
    margin: { left: 12, right: 12, bottom: 16 },
    didDrawPage: (data) => {
      const totalPaginas = doc.internal.getNumberOfPages();
      const altoPagina = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(107, 114, 128);
      doc.text(
        `Organización Territorial Cunduacán 2027 · Zona ${cacheMiZona.zona} · Página ${data.pageNumber} de ${totalPaginas}`,
        anchoPagina - 12,
        altoPagina - 7,
        { align: 'right' }
      );
    }
  });

  doc.save(`Estructura_y_Promotores_Zona_${cacheMiZona.zona}_Cunduacan_2027.pdf`);
}

// ==========================================
// 5. USUARIOS / EQUIPO (SOLO SUPER USUARIO ADMIN)
// ==========================================
function toggleCampoSeccionUsuario() {
  const rol = document.getElementById('usu-rol')?.value || '';
  const grupoSec = document.getElementById('grupo-usu-seccion');
  const grupoZona = document.getElementById('grupo-usu-zona');

  if (grupoSec) {
    if (rol === 'pase_lista') grupoSec.classList.remove('oculto');
    else grupoSec.classList.add('oculto');
  }
  if (grupoZona) {
    if (rol === 'coord_zona') grupoZona.classList.remove('oculto');
    else grupoZona.classList.add('oculto');
  }
}

function onCambioSelectRolUsuario(id) {
  const selRol = document.getElementById(`edit-rol-${id}`);
  const selSec = document.getElementById(`edit-sec-${id}`);
  const selZona = document.getElementById(`edit-zona-${id}`);
  const txtSec = document.getElementById(`edit-sec-texto-${id}`);
  if (!selRol || !selSec || !selZona || !txtSec) return;

  selSec.classList.add('oculto');
  selZona.classList.add('oculto');
  txtSec.classList.add('oculto');

  if (selRol.value === 'pase_lista') {
    selSec.classList.remove('oculto');
  } else if (selRol.value === 'coord_zona') {
    selZona.classList.remove('oculto');
  } else {
    txtSec.classList.remove('oculto');
  }
}

async function cambiarRolUsuario(id) {
  const u = cacheUsuarios.find(item => item.id === id);
  const selRol = document.getElementById(`edit-rol-${id}`);
  const selSec = document.getElementById(`edit-sec-${id}`);
  const selZona = document.getElementById(`edit-zona-${id}`);
  if (!selRol) return;

  const nuevoRol = selRol.value;
  const nuevaSeccion = nuevoRol === 'pase_lista' ? (selSec ? selSec.value : '') : null;
  const nuevaZona = nuevoRol === 'coord_zona' ? (selZona ? Number(selZona.value) : null) : null;

  if (nuevoRol === 'pase_lista' && !nuevaSeccion) {
    alert('Selecciona la sección asignada para el rol Pase de Lista.');
    if (selSec) selSec.focus();
    return;
  }

  if (nuevoRol === 'coord_zona' && (!nuevaZona || nuevaZona < 1 || nuevaZona > 20)) {
    alert('Selecciona la zona asignada (1 a 20) para el rol Coordinador de Zona.');
    if (selZona) selZona.focus();
    return;
  }

  const nombreUsuario = u ? u.usuario : 'este usuario';
  let detalleRol = nuevoRol;
  if (nuevoRol === 'pase_lista') detalleRol = `pase_lista (Sección ${nuevaSeccion})`;
  if (nuevoRol === 'coord_zona') detalleRol = `coord_zona (Zona ${nuevaZona})`;

  if (!confirm(`¿Cambiar el rol de "${nombreUsuario}" a "${detalleRol}"?`)) return;

  const res = await fetch(`/api/usuarios/${id}/rol`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rol: nuevoRol,
      seccion_asignada: nuevaSeccion,
      zona_asignada: nuevaZona
    })
  });

  const data = await res.json();
  if (res.ok) {
    alert(`Rol de "${nombreUsuario}" actualizado correctamente.`);
    await cargarUsuarios();
  } else {
    alert(data.error || 'No se pudo cambiar el rol.');
  }
}

function renderizarUsuariosTabla() {
  const tbody = document.getElementById('tabla-usuarios-body');
  if (!tbody) return;

  const meta = paginarLista('usuarios', cacheUsuarios, 'all');
  const opcionesZonas = Array.from({ length: 20 }, (_, i) => i + 1);

  tbody.innerHTML = meta.itemsPagina.map(u => {
    if (u.usuario === 'admin') {
      return `
        <tr>
          <td><strong>${u.usuario}</strong></td>
          <td>${u.password}</td>
          <td><span class="badge badge-morado">admin (Super Usuario)</span></td>
          <td>-</td>
          <td class="no-print"><span style="color:#9ca3af; font-size:0.82rem;">Principal</span></td>
        </tr>
      `;
    }

    return `
      <tr>
        <td><strong>${u.usuario}</strong></td>
        <td>${u.password}</td>
        <td>
          <select id="edit-rol-${u.id}" class="select-tabla-rol" onchange="onCambioSelectRolUsuario(${u.id})">
            <option value="capturista" ${u.rol === 'capturista' ? 'selected' : ''}>capturista</option>
            <option value="pase_lista" ${u.rol === 'pase_lista' ? 'selected' : ''}>pase_lista</option>
            <option value="coord_zona" ${u.rol === 'coord_zona' ? 'selected' : ''}>coord_zona</option>
            <option value="admin" ${u.rol === 'admin' ? 'selected' : ''}>admin (Super Usuario)</option>
          </select>
        </td>
        <td>
          <select id="edit-sec-${u.id}" class="select-tabla-rol ${u.rol === 'pase_lista' ? '' : 'oculto'}">
            <option value="">Selecciona sección...</option>
            ${SECCIONES_CUNDUACAN.map(sec => `<option value="${sec}" ${u.seccion_asignada === sec ? 'selected' : ''}>${sec}</option>`).join('')}
          </select>
          <select id="edit-zona-${u.id}" class="select-tabla-rol ${u.rol === 'coord_zona' ? '' : 'oculto'}">
            <option value="">Selecciona zona...</option>
            ${opcionesZonas.map(z => `<option value="${z}" ${Number(u.zona_asignada) === z ? 'selected' : ''}>Zona ${z}</option>`).join('')}
          </select>
          <span id="edit-sec-texto-${u.id}" class="${(u.rol === 'pase_lista' || u.rol === 'coord_zona') ? 'oculto' : ''}" style="color:#9ca3af;">-</span>
        </td>
        <td class="no-print">
          <button type="button" class="btn btn-sm btn-editar" onclick="cambiarRolUsuario(${u.id})">Guardar Rol</button>
          <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarUsuario(${u.id})">Eliminar</button>
        </td>
      </tr>
    `;
  }).join('');

  renderizarPaginacion('usuarios', tbody, meta);
}

async function cargarUsuarios() {
  const res = await fetch('/api/usuarios');
  if (!res.ok) return;
  cacheUsuarios = await res.json();
  renderizarUsuariosTabla();
}

function exportarPDFUsuarios() {
  const filas = cacheUsuarios.map(u => {
    let asignacion = 'Todas';
    if (u.rol === 'pase_lista') asignacion = u.seccion_asignada ? `Sec. ${u.seccion_asignada}` : 'Sin asignar';
    else if (u.rol === 'coord_zona') asignacion = u.zona_asignada ? `Zona ${u.zona_asignada}` : 'Sin asignar';

    return [
      u.usuario,
      u.password,
      u.rol === 'admin' ? 'admin (Super Usuario)' : u.rol,
      asignacion
    ];
  });
  generarPDFTabla({
    titulo: 'Usuarios y Equipo del Sistema',
    subtitulo: 'Control de accesos y roles',
    columnas: ['Usuario', 'Contraseña', 'Rol', 'Sección / Zona Asignada'],
    filas,
    nombreArchivo: 'Usuarios_Sistema_Cunduacan_2027.pdf',
    orientacion: 'portrait'
  });
}

async function crearUsuario(e) {
  e.preventDefault();
  const rol = document.getElementById('usu-rol').value;
  const payload = {
    usuario: document.getElementById('usu-nombre').value,
    password: document.getElementById('usu-password').value,
    rol,
    seccion_asignada: rol === 'pase_lista' ? document.getElementById('usu-seccion').value : null,
    zona_asignada: rol === 'coord_zona' ? document.getElementById('usu-zona').value : null
  };
  const res = await fetch('/api/usuarios', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (res.ok) {
    document.getElementById('form-usuario').reset();
    toggleCampoSeccionUsuario();
    cargarUsuarios();
  } else {
    alert(data.error || 'Error al crear usuario.');
  }
}

async function eliminarUsuario(id) {
  if (!confirm('¿Eliminar este usuario?')) return;
  const res = await fetch(`/api/usuarios/${id}`, { method: 'DELETE' });
  if (res.ok) cargarUsuarios();
}