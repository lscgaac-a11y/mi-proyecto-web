// ==========================================
// 6. JORNADA ELECTORAL (CASILLAS, CIERRE/CANCELACIÓN, INCIDENCIAS, CÓMPUTO, EVIDENCIAS EN INDEXEDDB Y PDF IMPUGNACIÓN)
// ==========================================
const CLAVE_CACHE_JE_CASILLAS = 'territorial_cache_je_casillas_v1';
const CLAVE_CACHE_JE_INCIDENCIAS = 'territorial_cache_je_incidencias_v1';
const CLAVE_CACHE_JE_ACTAS = 'territorial_cache_je_actas_v1';

let cacheJornadaCasillas = [];
let cacheJornadaIncidencias = [];
let cacheJornadaActas = [];
let tabJornadaActiva = 'casillas';
let eventosJornadaConfigurados = false;

const evidenciasAdjuntasJE = new Map();

const CHECKLIST_CIERRE_IDS = [
  { id: 'pl-chk-cierre-votacion', clave: 'cierre_votacion' },
  { id: 'pl-chk-cancelacion-sobrantes', clave: 'cancelacion_sobrantes' },
  { id: 'pl-chk-cuadre-boletas', clave: 'cuadre_boletas' },
  { id: 'pl-chk-copia-actas', clave: 'copia_actas' },
  { id: 'pl-chk-sabana-publicada', clave: 'sabana_publicada' },
  { id: 'pl-chk-paquete-sellado', clave: 'paquete_sellado' }
];

function normalizarSeccionJE(sec) {
  const limpio = String(sec || '').replace(/\D/g, '').trim();
  return limpio ? limpio.padStart(4, '0') : '';
}

function parsearChecklistCierre(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function contarChecklistCierreCompletado(raw) {
  const obj = parsearChecklistCierre(raw);
  return CHECKLIST_CIERRE_IDS.filter(item => Boolean(obj[item.clave])).length;
}

function obtenerChecklistCierreDesdeDOM() {
  const obj = {};
  CHECKLIST_CIERRE_IDS.forEach(item => {
    const el = document.getElementById(item.id);
    obj[item.clave] = Boolean(el && el.checked);
  });
  return obj;
}

function cargarChecklistCierreEnDOM(raw) {
  const obj = parsearChecklistCierre(raw);
  CHECKLIST_CIERRE_IDS.forEach(item => {
    const el = document.getElementById(item.id);
    if (el) el.checked = Boolean(obj[item.clave]);
  });
  actualizarProgresoChecklistCierre();
}

function actualizarProgresoChecklistCierre() {
  const badge = document.getElementById('pl-checklist-progreso');
  if (!badge) return;
  const total = CHECKLIST_CIERRE_IDS.length;
  const hechos = CHECKLIST_CIERRE_IDS.filter(item => {
    const el = document.getElementById(item.id);
    return Boolean(el && el.checked);
  }).length;

  badge.textContent = `${hechos} / ${total} verificados`;
  badge.classList.toggle('badge-verde', hechos === total);
  badge.classList.toggle('badge-morado', hechos < total);
}

function extraerNumeroFolio(txt) {
  const limpio = String(txt || '').replace(/\D/g, '');
  if (!limpio) return null;
  const num = Number(limpio);
  return Number.isFinite(num) ? num : null;
}

function actualizarCalculoSobrantesCierre() {
  const iniTxt = document.getElementById('pl-cie-folio-sobrante-ini')?.value || '';
  const finTxt = document.getElementById('pl-cie-folio-sobrante-fin')?.value || '';
  const inpTotal = document.getElementById('pl-cie-boletas-sobrantes');

  const nIni = extraerNumeroFolio(iniTxt);
  const nFin = extraerNumeroFolio(finTxt);

  if (inpTotal && nIni !== null && nFin !== null && nFin >= nIni) {
    inpTotal.value = String(nFin - nIni + 1);
  }

  actualizarResumenCuadreCierre();
}

function actualizarResumenCuadreCierre() {
  const box = document.getElementById('pl-cuadre-boletas-box');
  if (!box) return;

  const casillaActiva = typeof leerCasillaActivaOperador === 'function' ? leerCasillaActivaOperador() : null;
  const secNorm = normalizarSeccionJE(casillaActiva?.seccion || usuarioActual?.seccion_asignada || '');
  const casTipo = String(casillaActiva?.tipo || '').trim().toUpperCase();
  const folioAp = casillaActiva?.folio_boletas_apertura || 'No capturado';
  const actasEnt = Number(casillaActiva?.actas_entregadas) || 0;
  const listaNom = Number(casillaActiva?.lista_nominal) || 0;

  const iniTxt = String(document.getElementById('pl-cie-folio-sobrante-ini')?.value || '').trim().toUpperCase();
  const finTxt = String(document.getElementById('pl-cie-folio-sobrante-fin')?.value || '').trim().toUpperCase();
  const nIni = extraerNumeroFolio(iniTxt);
  const nFin = extraerNumeroFolio(finTxt);
  const sobrantes = Math.max(0, Number(document.getElementById('pl-cie-boletas-sobrantes')?.value) || 0);
  const confirmados = obtenerConfirmadosPaseListaPorSeccion(secNorm, casTipo);

  let alertaRango = '';
  if (nIni !== null && nFin !== null && nFin < nIni) {
    alertaRango = '<div style="color:#b91c1c; font-weight:700; margin-top:4px;">⚠️ El folio sobrante final es menor que el folio inicial. Revisa el rango.</div>';
  }

  const rangoTxt = (iniTxt || finTxt)
    ? `${iniTxt || '?'} al ${finTxt || '?'}`
    : 'Sin capturar';

  box.innerHTML = `
    <div>
      <strong>Apertura:</strong> Folio boletas: <strong>${folioAp}</strong> ·
      Actas entregadas: <strong>${actasEnt}</strong>${listaNom > 0 ? ` · Lista Nominal: <strong>${listaNom}</strong>` : ''}
    </div>
    <div style="margin-top:4px;">
      <strong>Cierre actual:</strong> Sobrantes del <strong>${rangoTxt}</strong> (<strong>${sobrantes}</strong> boletas canceladas) ·
      Confirmados en Pase de Lista: <strong>${confirmados}</strong>
    </div>
    ${alertaRango}
  `;
}

function obtenerConfirmadosPaseListaPorSeccion(seccion, casillaTipo = '') {
  const secNorm = normalizarSeccionJE(seccion);
  if (!secNorm) return 0;

  let fuenteSimp = Array.isArray(cacheSimpatizantes) ? cacheSimpatizantes : [];
  if (fuenteSimp.length === 0 && typeof leerCacheLocalDatos === 'function' && typeof CLAVE_CACHE_SIMP !== 'undefined') {
    const respaldo = leerCacheLocalDatos(CLAVE_CACHE_SIMP);
    if (Array.isArray(respaldo) && respaldo.length > 0) {
      fuenteSimp = typeof aplicarPendientesOfflineEnCacheSimpatizantes === 'function'
        ? aplicarPendientesOfflineEnCacheSimpatizantes(respaldo)
        : respaldo;
    }
  }

  const enSeccion = fuenteSimp.filter(
    s => normalizarSeccionJE(s.seccion) === secNorm && Boolean(s.asistio)
  );

  if (casillaTipo) {
    const casNorm = String(casillaTipo).trim().toUpperCase();
    const conCasilla = enSeccion.filter(
      s => String(s.casilla_tipo || '').trim().toUpperCase() === casNorm
    );
    if (conCasilla.length > 0) return conCasilla.length;
  }

  return enSeccion.length;
}

// --- EVIDENCIA FOTOGRÁFICA EN INDEXEDDB (COMPRESIÓN + PERSISTENCIA + VISOR PARA IMPUGNACIÓN) ---
function comprimirImagenEvidencia(archivo, maxAncho = 1100, calidad = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxAncho) {
          h = Math.round((h * maxAncho) / w);
          w = maxAncho;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', calidad));
      };
      img.onerror = reject;
      img.src = ev.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(archivo);
  });
}

function pintarVistaPreviaEvidenciaSlot(claveSlot, dataUrl, nombreArchivo) {
  const imgPrev = document.getElementById(`preview-foto-${claveSlot}`);
  const btnLimpiar = document.getElementById(`btn-limpiar-foto-${claveSlot}`);
  const estadoEl = document.getElementById(`estado-foto-${claveSlot}`);

  if (dataUrl) {
    if (imgPrev) {
      imgPrev.src = dataUrl;
      imgPrev.classList.remove('oculto');
    }
    if (btnLimpiar) btnLimpiar.classList.remove('oculto');
    if (estadoEl) {
      estadoEl.textContent = `✓ Evidencia guardada en IndexedDB: ${nombreArchivo || claveSlot}`;
      estadoEl.style.color = '#15803d';
    }
  } else {
    if (imgPrev) {
      imgPrev.src = '';
      imgPrev.classList.add('oculto');
    }
    if (btnLimpiar) btnLimpiar.classList.add('oculto');
    if (estadoEl) {
      estadoEl.textContent = 'Sin foto adjunta';
      estadoEl.style.color = '#6b7280';
    }
  }
}

async function restaurarEvidenciasDesdeIndexedDB() {
  if (typeof idbLeerEvidenciaFoto !== 'function') return;
  const slots = [
    'apertura_pl',
    'incidencia_pl',
    'cancelacion_pl',
    'acta_pl',
    'casilla_je',
    'cancelacion_je',
    'incidencia_je',
    'acta_je'
  ];
  for (const slot of slots) {
    const reg = await idbLeerEvidenciaFoto(slot);
    if (reg && reg.foto) {
      evidenciasAdjuntasJE.set(slot, {
        foto: reg.foto,
        nombre: reg.nombre || `${slot}.jpg`,
        capturada_en: reg.capturada_en || ''
      });
      pintarVistaPreviaEvidenciaSlot(slot, reg.foto, reg.nombre);
    }
  }
}

async function procesarFotoEvidenciaInput(e, claveSlot) {
  const archivo = e.target.files && e.target.files[0];
  if (!archivo) return;

  const estadoEl = document.getElementById(`estado-foto-${claveSlot}`);
  if (estadoEl) estadoEl.textContent = 'Comprimiendo y guardando foto en IndexedDB...';

  try {
    const dataUrl = await comprimirImagenEvidencia(archivo);
    const nombreSeguro = archivo.name || `${claveSlot}_${Date.now()}.jpg`;
    const payloadEv = {
      foto: dataUrl,
      nombre: nombreSeguro,
      capturada_en: new Date().toISOString()
    };

    evidenciasAdjuntasJE.set(claveSlot, payloadEv);
    if (typeof idbGuardarEvidenciaFoto === 'function') {
      await idbGuardarEvidenciaFoto(claveSlot, payloadEv);
    }

    pintarVistaPreviaEvidenciaSlot(claveSlot, dataUrl, nombreSeguro);
  } catch (err) {
    console.error('Error procesando foto de evidencia:', err);
    if (estadoEl) {
      estadoEl.textContent = 'No se pudo leer la imagen. Intenta tomarla de nuevo.';
      estadoEl.style.color = '#b91c1c';
    }
  }
}

async function limpiarFotoEvidencia(claveSlot) {
  evidenciasAdjuntasJE.delete(claveSlot);
  if (typeof idbEliminarEvidenciaFoto === 'function') {
    await idbEliminarEvidenciaFoto(claveSlot);
  }

  const mapaInputs = {
    apertura_pl: 'pl-ap-foto',
    incidencia_pl: 'pl-inc-foto',
    cancelacion_pl: 'pl-cie-foto-cancelacion',
    acta_pl: 'pl-act-foto',
    casilla_je: 'je-cas-foto',
    cancelacion_je: 'je-cas-foto-cancelacion',
    incidencia_je: 'je-inc-foto',
    acta_je: 'je-act-foto'
  };
  const inputEl = document.getElementById(mapaInputs[claveSlot]);
  if (inputEl) inputEl.value = '';

  pintarVistaPreviaEvidenciaSlot(claveSlot, '', '');
}

function obtenerEvidenciaAdjunta(claveSlot) {
  return evidenciasAdjuntasJE.get(claveSlot) || null;
}

function abrirModalEvidenciaFoto(titulo, meta, dataUrl, nombreArchivo = 'evidencia_jornada.jpg') {
  if (!dataUrl) return;
  const modal = document.getElementById('modal-evidencia-foto');
  const titEl = document.getElementById('ev-modal-titulo');
  const metaEl = document.getElementById('ev-modal-meta');
  const imgEl = document.getElementById('ev-modal-img');
  const linkEl = document.getElementById('ev-modal-descargar');

  if (titEl) titEl.textContent = titulo || 'Evidencia Fotográfica';
  if (metaEl) metaEl.textContent = meta || '';
  if (imgEl) imgEl.src = dataUrl;
  if (linkEl) {
    linkEl.href = dataUrl;
    linkEl.download = nombreArchivo || 'evidencia_jornada.jpg';
  }
  if (modal) modal.classList.remove('oculto');
}

function cerrarModalEvidenciaFoto() {
  const modal = document.getElementById('modal-evidencia-foto');
  const imgEl = document.getElementById('ev-modal-img');
  if (modal) modal.classList.add('oculto');
  if (imgEl) imgEl.src = '';
}

function renderizarCeldaEvidenciaJE(coleccion, idRegistro, tituloBase, metaBase) {
  const item = (coleccion || []).find(r => String(r.id) === String(idRegistro));
  if (!item) {
    return '<span style="color:#9ca3af; font-size:0.78rem;">Sin foto</span>';
  }

  if (coleccion === cacheJornadaCasillas) {
    const botones = [];
    if (item.evidencia_foto) {
      const safeTitulo = encodeURIComponent(`${tituloBase} · Apertura`);
      const safeMeta = encodeURIComponent(metaBase);
      const safeNombre = encodeURIComponent(item.evidencia_nombre || `apertura_${idRegistro}.jpg`);
      botones.push(
        `<button type="button" class="btn btn-sm btn-editar" onclick="verEvidenciaPorId('casilla', '${idRegistro}', '${safeTitulo}', '${safeMeta}', '${safeNombre}')">📷 Apertura</button>`
      );
    }
    if (item.evidencia_cancelacion_foto) {
      const rango = (item.folio_sobrantes_inicio || item.folio_sobrantes_fin)
        ? ` · Sobrantes: ${item.folio_sobrantes_inicio || '?'} al ${item.folio_sobrantes_fin || '?'}`
        : '';
      const safeTitulo = encodeURIComponent(`${tituloBase} · Cancelación Boletas`);
      const safeMeta = encodeURIComponent(`${metaBase}${rango}`);
      const safeNombre = encodeURIComponent(item.evidencia_cancelacion_nombre || `cancelacion_${idRegistro}.jpg`);
      botones.push(
        `<button type="button" class="btn btn-sm btn-morado" onclick="verEvidenciaPorId('casilla_cancelacion', '${idRegistro}', '${safeTitulo}', '${safeMeta}', '${safeNombre}')">📷 Cancelación</button>`
      );
    }
    if (botones.length === 0) {
      return '<span style="color:#9ca3af; font-size:0.78rem;">Sin foto</span>';
    }
    return `<div style="display:flex; gap:4px; flex-wrap:wrap;">${botones.join('')}</div>`;
  }

  if (!item.evidencia_foto) {
    return '<span style="color:#9ca3af; font-size:0.78rem;">Sin foto</span>';
  }
  const safeTitulo = encodeURIComponent(tituloBase);
  const safeMeta = encodeURIComponent(metaBase);
  const safeNombre = encodeURIComponent(item.evidencia_nombre || `evidencia_${idRegistro}.jpg`);
  const tipoCol = coleccion === cacheJornadaIncidencias ? 'incidencia' : 'acta';
  return `<button type="button" class="btn btn-sm btn-editar" onclick="verEvidenciaPorId('${tipoCol}', '${idRegistro}', '${safeTitulo}', '${safeMeta}', '${safeNombre}')">📷 Ver Foto</button>`;
}

function verEvidenciaPorId(tipoColeccion, idRegistro, safeTitulo, safeMeta, safeNombre) {
  const esCancelacion = tipoColeccion === 'casilla_cancelacion';
  const mapa = {
    casilla: cacheJornadaCasillas,
    casilla_cancelacion: cacheJornadaCasillas,
    incidencia: cacheJornadaIncidencias,
    acta: cacheJornadaActas
  };
  const lista = mapa[tipoColeccion] || [];
  const item = lista.find(r => String(r.id) === String(idRegistro));
  const fotoUrl = esCancelacion ? item?.evidencia_cancelacion_foto : item?.evidencia_foto;

  if (!item || !fotoUrl) {
    alert('No se encontró la imagen de evidencia.');
    return;
  }
  abrirModalEvidenciaFoto(
    decodeURIComponent(safeTitulo || 'Evidencia'),
    decodeURIComponent(safeMeta || ''),
    fotoUrl,
    decodeURIComponent(safeNombre || 'evidencia_jornada.jpg')
  );
}

// --- REPORTE PDF CONSOLIDADO PARA IMPUGNACIÓN ---
async function exportarPDFImpugnacionJornada() {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    alert('La librería PDF aún está cargando. Intenta de nuevo en un segundo.');
    return;
  }

  try {
    const logos = typeof obtenerLogosPDF === 'function'
      ? await obtenerLogosPDF().catch(() => ({ partido: null }))
      : { partido: null };

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
    const anchoPagina = doc.internal.pageSize.getWidth();
    const altoPagina = doc.internal.pageSize.getHeight();
    const fechaHora = new Date().toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });

    const totalCas = cacheJornadaCasillas.length;
    const instaladas = cacheJornadaCasillas.filter(c => c.estado === 'INSTALADA' || c.estado === 'CERRADA').length;
    const cerradas = cacheJornadaCasillas.filter(c => c.estado === 'CERRADA').length;
    const incAbiertas = cacheJornadaIncidencias.filter(i => i.estado !== 'RESUELTA').length;
    const totalProtestas = cacheJornadaIncidencias.filter(i => Boolean(i.escrito_protesta)).length;

    let sumaPropios = 0;
    let sumaConfirmados = 0;
    let sumaTotalVotos = 0;

    const filasActas = cacheJornadaActas.map(a => {
      const secNorm = normalizarSeccionJE(a.seccion);
      const casTipo = String(a.casilla_tipo || 'B1').trim().toUpperCase();
      const propios = Number(a.votos_propios) || 0;
      const oponentes = Number(a.votos_oponentes) || 0;
      const nulos = Number(a.votos_nulos) || 0;
      const total = propios + oponentes + nulos;
      const confirmados = obtenerConfirmadosPaseListaPorSeccion(secNorm, casTipo);
      const dif = propios - confirmados;

      sumaPropios += propios;
      sumaConfirmados += confirmados;
      sumaTotalVotos += total;

      return [
        secNorm,
        casTipo,
        a.eleccion || 'MUNICIPAL',
        a.folio_acta || '-',
        String(propios),
        String(confirmados),
        dif > 0 ? `+${dif}` : String(dif),
        String(oponentes),
        String(nulos),
        String(total),
        a.validada ? 'VALIDADA' : 'PENDIENTE',
        a.evidencia_foto ? (a.evidencia_nombre || 'ADJUNTADA') : 'SIN FOTO'
      ];
    });

    const filasIncidencias = cacheJornadaIncidencias.map(i => [
      normalizarSeccionJE(i.seccion),
      String(i.casilla_tipo || 'B1').toUpperCase(),
      i.gravedad || 'MEDIA',
      i.estado || 'ABIERTA',
      i.tipo || '-',
      i.escrito_protesta ? 'SÍ' : 'NO',
      i.evidencia_foto ? (i.evidencia_nombre || 'ADJUNTADA') : 'SIN FOTO',
      String(i.descripcion || '').slice(0, 120)
    ]);

    const evidenciasIndice = [];
    cacheJornadaCasillas.forEach(c => {
      if (c.evidencia_foto) {
        evidenciasIndice.push([
          'APERTURA / CASILLA',
          normalizarSeccionJE(c.seccion),
          String(c.tipo || 'B1').toUpperCase(),
          c.estado || '-',
          c.evidencia_nombre || `casilla_${c.id}.jpg`
        ]);
      }
      if (c.evidencia_cancelacion_foto) {
        const rangoTxt = (c.folio_sobrantes_inicio || c.folio_sobrantes_fin)
          ? `FOLIOS ${c.folio_sobrantes_inicio || '?'}-${c.folio_sobrantes_fin || '?'}`
          : (c.estado || 'CERRADA');
        evidenciasIndice.push([
          'CANCELACIÓN BOLETAS',
          normalizarSeccionJE(c.seccion),
          String(c.tipo || 'B1').toUpperCase(),
          rangoTxt,
          c.evidencia_cancelacion_nombre || `cancelacion_${c.id}.jpg`
        ]);
      }
    });
    cacheJornadaIncidencias.forEach(i => {
      if (i.evidencia_foto) {
        evidenciasIndice.push([
          'INCIDENCIA',
          normalizarSeccionJE(i.seccion),
          String(i.casilla_tipo || 'B1').toUpperCase(),
          i.escrito_protesta ? 'CON PROTESTA' : (i.estado || '-'),
          i.evidencia_nombre || `incidencia_${i.id}.jpg`
        ]);
      }
    });
    cacheJornadaActas.forEach(a => {
      if (a.evidencia_foto) {
        evidenciasIndice.push([
          'ACTA / SÁBANA',
          normalizarSeccionJE(a.seccion),
          String(a.casilla_tipo || 'B1').toUpperCase(),
          a.validada ? 'VALIDADA' : 'CAPTURADA',
          a.evidencia_nombre || `acta_${a.id}.jpg`
        ]);
      }
    });

    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, anchoPagina, 24, 'F');
    doc.setFillColor(59, 7, 100);
    doc.rect(0, 22.5, anchoPagina, 1.5, 'F');

    if (logos && logos.partido && logos.partido.dataUrl && typeof calcularDimensionesLogo === 'function') {
      try {
        const dimPar = calcularDimensionesLogo(logos.partido, 36, 16);
        if (dimPar) {
          doc.addImage(logos.partido.dataUrl, 'PNG', 14, (22.5 - dimPar.alto) / 2, dimPar.ancho, dimPar.alto);
        }
      } catch (_) {}
    }

    doc.setTextColor(59, 7, 100);
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text('Cunduacán 2027 · Reporte Consolidado de Jornada Electoral (Impugnación)', anchoPagina / 2, 10, { align: 'center' });

    doc.setTextColor(88, 28, 135);
    doc.setFontSize(8.3);
    doc.setFont('helvetica', 'normal');
    const difGlobal = sumaPropios - sumaConfirmados;
    const textoDifGlobal = difGlobal > 0 ? `+${difGlobal}` : String(difGlobal);
    doc.text(
      `Casillas: ${instaladas}/${totalCas} inst. (${cerradas} cerradas) · Actas: ${filasActas.length} · Propios: ${sumaPropios} vs Lista: ${sumaConfirmados} (Δ ${textoDifGlobal}) · Incidencias: ${filasIncidencias.length} (${incAbiertas} abiertas, ${totalProtestas} protestas) · ${fechaHora}`,
      anchoPagina / 2,
      16.5,
      { align: 'center' }
    );

    const hayAutoTable = typeof doc.autoTable === 'function';
    let cursorY = 28;

    if (!hayAutoTable) {
      doc.setFontSize(9);
      doc.text('AutoTable no disponible; se generó resumen básico.', 12, cursorY);
    } else {
      doc.setTextColor(59, 7, 100);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.text('1. Concentrado de Actas y Comparativa con Pase de Lista', 12, cursorY);
      cursorY += 2;

      doc.autoTable({
        head: [['Sección', 'Casilla', 'Elección', 'Folio', 'Propios', 'Lista', 'Δ', 'Oponentes', 'Nulos', 'Total', 'Estado', 'Evidencia']],
        body: filasActas.length > 0 ? filasActas : [['-', '-', '-', '-', '0', '0', '0', '0', '0', '0', 'SIN ACTAS', '-']],
        startY: cursorY,
        theme: 'grid',
        styles: { fontSize: 7.1, cellPadding: 1.8, textColor: [31, 41, 55] },
        headStyles: { fillColor: [107, 33, 168], textColor: [255, 255, 255], fontStyle: 'bold' },
        margin: { left: 12, right: 12, bottom: 14 }
      });

      cursorY = (doc.lastAutoTable && typeof doc.lastAutoTable.finalY === 'number'
        ? doc.lastAutoTable.finalY
        : cursorY + 20) + 8;
      if (cursorY > altoPagina - 45) {
        doc.addPage();
        cursorY = 18;
      }

      doc.setTextColor(153, 27, 27);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.text('2. Bitácora de Incidencias y Escritos de Protesta', 12, cursorY);
      cursorY += 2;

      doc.autoTable({
        head: [['Sección', 'Casilla', 'Gravedad', 'Estado', 'Tipo', 'Protesta', 'Evidencia', 'Descripción']],
        body: filasIncidencias.length > 0 ? filasIncidencias : [['-', '-', '-', '-', 'SIN INCIDENCIAS', '-', '-', '-']],
        startY: cursorY,
        theme: 'grid',
        styles: { fontSize: 7.1, cellPadding: 1.8, textColor: [31, 41, 55] },
        headStyles: { fillColor: [185, 28, 28], textColor: [255, 255, 255], fontStyle: 'bold' },
        margin: { left: 12, right: 12, bottom: 14 }
      });

      cursorY = (doc.lastAutoTable && typeof doc.lastAutoTable.finalY === 'number'
        ? doc.lastAutoTable.finalY
        : cursorY + 20) + 8;
      if (cursorY > altoPagina - 45) {
        doc.addPage();
        cursorY = 18;
      }

      doc.setTextColor(59, 7, 100);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.text(`3. Índice de Evidencias Fotográficas Respaldadas (${evidenciasIndice.length})`, 12, cursorY);
      cursorY += 2;

      doc.autoTable({
        head: [['Origen', 'Sección', 'Casilla', 'Estatus / Folios', 'Archivo de Evidencia']],
        body: evidenciasIndice.length > 0 ? evidenciasIndice : [['-', '-', '-', 'SIN EVIDENCIAS', '-']],
        startY: cursorY,
        theme: 'grid',
        styles: { fontSize: 7.1, cellPadding: 1.8, textColor: [31, 41, 55] },
        headStyles: { fillColor: [21, 128, 61], textColor: [255, 255, 255], fontStyle: 'bold' },
        margin: { left: 12, right: 12, bottom: 14 },
        didDrawPage: (data) => {
          const totalPaginas = doc.internal.getNumberOfPages();
          doc.setFontSize(8);
          doc.setTextColor(107, 114, 128);
          doc.text(
            `Defensa Jurídica / Impugnación · Total Votos Actas: ${sumaTotalVotos} · Página ${data.pageNumber} de ${totalPaginas}`,
            anchoPagina - 12,
            altoPagina - 6,
            { align: 'right' }
          );
        }
      });
    }

    const fechaArchivo = new Date().toISOString().slice(0, 10);
    const nombreArchivo = `Reporte_Impugnacion_Jornada_Cunduacan_${fechaArchivo}.pdf`;

    try {
      doc.save(nombreArchivo);
    } catch (_) {
      const blob = doc.output('blob');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nombreArchivo;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
  } catch (err) {
    console.error('Error generando PDF de impugnación:', err);
    alert(`No se pudo generar el PDF: ${err && err.message ? err.message : 'Error inesperado'}.`);
  }
}
window.exportarPDFImpugnacionJornada = exportarPDFImpugnacionJornada;

// --- SUBPESTAÑAS DEL OPERADOR EN CASILLA (PASE DE LISTA / INCIDENCIAS / CIERRE Y CANCELACIÓN / ACTA FINAL) ---
function cambiarSubtabOperadorCasilla(subtab) {
  const bloqueLista = document.getElementById('pl-bloque-operativo');
  const bloqueInc = document.getElementById('pl-bloque-incidencia');
  const bloqueCierre = document.getElementById('pl-bloque-cierre');
  const bloqueActa = document.getElementById('pl-bloque-acta');

  const btnLista = document.getElementById('pl-subtab-lista');
  const btnInc = document.getElementById('pl-subtab-incidencia');
  const btnCierre = document.getElementById('pl-subtab-cierre');
  const btnActa = document.getElementById('pl-subtab-acta');

  if (bloqueLista) bloqueLista.classList.toggle('oculto', subtab !== 'lista');
  if (bloqueInc) bloqueInc.classList.toggle('oculto', subtab !== 'incidencia');
  if (bloqueCierre) bloqueCierre.classList.toggle('oculto', subtab !== 'cierre');
  if (bloqueActa) bloqueActa.classList.toggle('oculto', subtab !== 'acta');

  [
    [btnLista, subtab === 'lista'],
    [btnInc, subtab === 'incidencia'],
    [btnCierre, subtab === 'cierre'],
    [btnActa, subtab === 'acta']
  ].forEach(([btn, activo]) => {
    if (!btn) return;
    btn.classList.toggle('btn-morado', activo);
    btn.classList.toggle('btn-gris', !activo);
  });

  const casillaActiva = typeof leerCasillaActivaOperador === 'function' ? leerCasillaActivaOperador() : null;

  if (subtab === 'cierre') {
    const inpHora = document.getElementById('pl-cie-hora');
    if (inpHora && !inpHora.value) {
      inpHora.value = casillaActiva?.hora_cierre || new Date().toLocaleTimeString('es-MX', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
    }
    const inpIni = document.getElementById('pl-cie-folio-sobrante-ini');
    const inpFin = document.getElementById('pl-cie-folio-sobrante-fin');
    const inpSob = document.getElementById('pl-cie-boletas-sobrantes');

    if (inpIni && !inpIni.value && casillaActiva?.folio_sobrantes_inicio) {
      inpIni.value = casillaActiva.folio_sobrantes_inicio;
    }
    if (inpFin && !inpFin.value && casillaActiva?.folio_sobrantes_fin) {
      inpFin.value = casillaActiva.folio_sobrantes_fin;
    }
    if (inpSob && (!inpSob.value || Number(inpSob.value) === 0) && Number(casillaActiva?.boletas_sobrantes_cierre) > 0) {
      inpSob.value = String(casillaActiva.boletas_sobrantes_cierre);
    }
    if (casillaActiva?.checklist_cierre) {
      cargarChecklistCierreEnDOM(casillaActiva.checklist_cierre);
    } else {
      actualizarProgresoChecklistCierre();
    }
    actualizarResumenCuadreCierre();
  }

  if (subtab === 'acta') {
    const inpActSob = document.getElementById('pl-act-sobrantes');
    if (inpActSob && (!inpActSob.value || Number(inpActSob.value) === 0) && Number(casillaActiva?.boletas_sobrantes_cierre) > 0) {
      inpActSob.value = String(casillaActiva.boletas_sobrantes_cierre);
    }
    actualizarComparativaCierreOperador();
  }
}

function actualizarComparativaCierreOperador() {
  const box = document.getElementById('pl-comparativa-box');
  if (!box) return;

  const casillaActiva = typeof leerCasillaActivaOperador === 'function' ? leerCasillaActivaOperador() : null;
  const secNorm = normalizarSeccionJE(casillaActiva?.seccion || usuarioActual?.seccion_asignada || '');
  const casTipo = String(casillaActiva?.tipo || '').trim().toUpperCase();
  const votosPropios = Math.max(0, Number(document.getElementById('pl-act-propios')?.value) || 0);
  const votosOponentes = Math.max(0, Number(document.getElementById('pl-act-oponentes')?.value) || 0);
  const votosNulos = Math.max(0, Number(document.getElementById('pl-act-nulos')?.value) || 0);
  const sobrantesActa = Math.max(0, Number(document.getElementById('pl-act-sobrantes')?.value) || 0);
  const totalEmitidos = votosPropios + votosOponentes + votosNulos;
  const totalBoletasCuadre = totalEmitidos + sobrantesActa;

  const confirmados = obtenerConfirmadosPaseListaPorSeccion(secNorm, casTipo);
  const dif = votosPropios - confirmados;
  const textoDif = dif > 0 ? `+${dif}` : `${dif}`;
  const ln = Number(casillaActiva?.lista_nominal) || 0;

  box.innerHTML = `
    <div>
      <strong>Comparativa · Sección ${secNorm || '----'}${casTipo ? ` (${casTipo})` : ''}:</strong>
      Votos Propios en Acta: <strong>${votosPropios}</strong> ·
      Confirmados en Pase de Lista: <strong>${confirmados}</strong> ·
      Diferencia (Δ): <strong style="color:${dif >= 0 ? '#15803d' : '#b45309'};">${textoDif}</strong>
    </div>
    <div style="margin-top:4px; font-size:0.82rem; color:#4b5563;">
      Total votos emitidos: <strong>${totalEmitidos}</strong> ·
      Emitidos + Sobrantes (${sobrantesActa}): <strong>${totalBoletasCuadre}</strong>${ln > 0 ? ` · Lista Nominal: <strong>${ln}</strong>` : ''}
    </div>
  `;
}

async function guardarIncidenciaDesdeOperador(e) {
  e.preventDefault();
  const casillaActiva = typeof leerCasillaActivaOperador === 'function' ? leerCasillaActivaOperador() : null;
  const seccion = normalizarSeccionJE(casillaActiva?.seccion || usuarioActual?.seccion_asignada || '');
  const casillaTipo = String(casillaActiva?.tipo || 'B1').trim().toUpperCase();
  const descripcion = String(document.getElementById('pl-inc-descripcion')?.value || '').trim();

  if (!seccion || seccion.length !== 4 || !descripcion) {
    mostrarEstadoJornada('pl-inc-estado', 'Completa la descripción de la incidencia.', 'alerta');
    return;
  }

  const evObj = obtenerEvidenciaAdjunta('incidencia_pl');

  const payload = {
    seccion,
    casilla_tipo: casillaTipo,
    tipo: document.getElementById('pl-inc-tipo')?.value || 'OTRA INCIDENCIA',
    gravedad: document.getElementById('pl-inc-gravedad')?.value || 'MEDIA',
    descripcion,
    escrito_protesta: Boolean(document.getElementById('pl-inc-protesta')?.checked),
    estado: 'ABIERTA',
    reportado_por: usuarioActual?.usuario || 'rc',
    evidencia_foto: evObj?.foto || '',
    evidencia_nombre: evObj?.nombre || ''
  };

  try {
    const res = await fetch('/api/jornada/incidencias', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      mostrarEstadoJornada('pl-inc-estado', data.error || 'No se pudo guardar la incidencia.', 'error');
      return;
    }

    document.getElementById('form-pl-incidencia').reset();
    await limpiarFotoEvidencia('incidencia_pl');
    mostrarEstadoJornada('pl-inc-estado', `✓ Incidencia guardada en Sección ${seccion} · Casilla ${casillaTipo}.`, 'ok');
    await cargarJornadaElectoral();
  } catch (err) {
    if (esErrorDeRed(err)) {
      encolarAccionOffline({
        tipo: 'je_incidencia_nueva',
        url: '/api/jornada/incidencias',
        method: 'POST',
        body: payload
      });
      document.getElementById('form-pl-incidencia').reset();
      await limpiarFotoEvidencia('incidencia_pl');
      cacheJornadaIncidencias = aplicarColaOfflineIncidencias(leerCacheLocalDatos(CLAVE_CACHE_JE_INCIDENCIAS));
      actualizarKPIsJornada();
      renderizarIncidenciasJornada();
      mostrarEstadoJornada(
        'pl-inc-estado',
        `📡 Sin internet: incidencia y evidencia guardadas en IndexedDB para sincronizar.`,
        'alerta'
      );
    } else {
      mostrarEstadoJornada('pl-inc-estado', 'Error de conexión al guardar la incidencia.', 'error');
    }
  }
}

// --- GUARDADO SEPARADO 1: CIERRE DE CASILLA, CANCELACIÓN DE BOLETAS Y CHECKLIST ---
async function guardarCierreCasillaOperador(e) {
  e.preventDefault();
  const casillaActiva = typeof leerCasillaActivaOperador === 'function' ? leerCasillaActivaOperador() : null;
  const seccion = normalizarSeccionJE(casillaActiva?.seccion || usuarioActual?.seccion_asignada || '');
  const casillaTipo = String(casillaActiva?.tipo || 'B1').trim().toUpperCase();
  const horaCierre = String(document.getElementById('pl-cie-hora')?.value || '').trim() ||
    new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });

  if (!seccion || seccion.length !== 4) {
    mostrarEstadoJornada('pl-cie-estado', 'No se encontró una sección válida para cerrar.', 'alerta');
    return;
  }

  const folioIni = String(document.getElementById('pl-cie-folio-sobrante-ini')?.value || '').trim().toUpperCase();
  const folioFin = String(document.getElementById('pl-cie-folio-sobrante-fin')?.value || '').trim().toUpperCase();
  const nIni = extraerNumeroFolio(folioIni);
  const nFin = extraerNumeroFolio(folioFin);

  if (nIni !== null && nFin !== null && nFin < nIni) {
    mostrarEstadoJornada('pl-cie-estado', 'El folio sobrante final no puede ser menor al folio inicial.', 'alerta');
    return;
  }

  const rawSobrantes = String(document.getElementById('pl-cie-boletas-sobrantes')?.value ?? '').trim();
  const boletasSobrantes = rawSobrantes === '' ? 0 : Math.max(0, Number(rawSobrantes) || 0);
  const checklistObj = obtenerChecklistCierreDesdeDOM();
  const evCancelacion = obtenerEvidenciaAdjunta('cancelacion_pl');

  const payloadCasilla = {
    seccion,
    tipo: casillaTipo,
    estado: 'CERRADA',
    hora_cierre: horaCierre,
    ubicacion: casillaActiva?.ubicacion || '',
    lista_nominal: casillaActiva?.lista_nominal || 0,
    folio_boletas_apertura: casillaActiva?.folio_boletas_apertura || '',
    actas_entregadas: casillaActiva?.actas_entregadas ?? '',
    folio_sobrantes_inicio: folioIni,
    folio_sobrantes_fin: folioFin,
    boletas_sobrantes_cierre: boletasSobrantes,
    checklist_cierre: checklistObj,
    rc_nombre: casillaActiva?.rc_nombre || '',
    rg_nombre: casillaActiva?.rg_nombre || '',
    hora_instalacion: casillaActiva?.hora_instalacion || '',
    evidencia_cancelacion_foto: evCancelacion?.foto || '',
    evidencia_cancelacion_nombre: evCancelacion?.nombre || ''
  };

  const datosCasillaActualizada = {
    ...(casillaActiva || {}),
    seccion,
    tipo: casillaTipo,
    estado: 'CERRADA',
    hora_cierre: horaCierre,
    folio_sobrantes_inicio: folioIni,
    folio_sobrantes_fin: folioFin,
    boletas_sobrantes_cierre: boletasSobrantes,
    checklist_cierre: checklistObj
  };

  try {
    const res = await fetch('/api/jornada/casillas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadCasilla)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      mostrarEstadoJornada('pl-cie-estado', data.error || 'No se pudo guardar el cierre de casilla.', 'error');
      return;
    }

    await limpiarFotoEvidencia('cancelacion_pl');
    if (typeof guardarCasillaActivaOperador === 'function') {
      guardarCasillaActivaOperador(datosCasillaActualizada);
      if (typeof refrescarFlujoOperadorCasilla === 'function') {
        refrescarFlujoOperadorCasilla('cierre');
      }
    }
    cambiarSubtabOperadorCasilla('cierre');
    actualizarResumenCuadreCierre();

    const hechos = contarChecklistCierreCompletado(checklistObj);
    mostrarEstadoJornada(
      'pl-cie-estado',
      `✓ Cierre guardado (${horaCierre}) · Sobrantes: ${folioIni || '-'} al ${folioFin || '-'} (${boletasSobrantes}) · Checklist ${hechos}/6. Ya puedes pasar a "📊 Acta Final".`,
      'ok'
    );
    await cargarJornadaElectoral();
  } catch (err) {
    if (esErrorDeRed(err)) {
      encolarAccionOffline({
        tipo: 'je_casilla_nueva',
        url: '/api/jornada/casillas',
        method: 'POST',
        body: payloadCasilla
      });

      await limpiarFotoEvidencia('cancelacion_pl');
      if (typeof guardarCasillaActivaOperador === 'function') {
        guardarCasillaActivaOperador(datosCasillaActualizada);
        if (typeof refrescarFlujoOperadorCasilla === 'function') {
          refrescarFlujoOperadorCasilla('cierre');
        }
      }
      cambiarSubtabOperadorCasilla('cierre');
      cacheJornadaCasillas = aplicarColaOfflineCasillas(leerCacheLocalDatos(CLAVE_CACHE_JE_CASILLAS));
      actualizarKPIsJornada();
      renderizarCasillasJornada();
      actualizarResumenCuadreCierre();

      mostrarEstadoJornada(
        'pl-cie-estado',
        `📡 Sin internet: cierre, folios sobrantes y foto de cancelación guardados en IndexedDB para sincronizar.`,
        'alerta'
      );
    } else {
      mostrarEstadoJornada('pl-cie-estado', 'Error de conexión al guardar el cierre de casilla.', 'error');
    }
  }
}

// --- GUARDADO SEPARADO 2: CAPTURA DE ACTA FINAL (ESCRUTINIO Y CÓMPUTO) ---
async function guardarActaFinalOperador(e) {
  e.preventDefault();
  const casillaActiva = typeof leerCasillaActivaOperador === 'function' ? leerCasillaActivaOperador() : null;
  const seccion = normalizarSeccionJE(casillaActiva?.seccion || usuarioActual?.seccion_asignada || '');
  const casillaTipo = String(casillaActiva?.tipo || 'B1').trim().toUpperCase();

  if (!seccion || seccion.length !== 4) {
    mostrarEstadoJornada('pl-act-estado', 'No se encontró una sección válida para registrar el acta.', 'alerta');
    return;
  }

  const evObj = obtenerEvidenciaAdjunta('acta_pl');

  const payloadActa = {
    seccion,
    casilla_tipo: casillaTipo,
    eleccion: document.getElementById('pl-act-eleccion')?.value || 'MUNICIPAL',
    folio_acta: String(document.getElementById('pl-act-folio')?.value || '').trim().toUpperCase(),
    votos_propios: Math.max(0, Number(document.getElementById('pl-act-propios')?.value) || 0),
    votos_oponentes: Math.max(0, Number(document.getElementById('pl-act-oponentes')?.value) || 0),
    votos_nulos: Math.max(0, Number(document.getElementById('pl-act-nulos')?.value) || 0),
    boletas_sobrantes: Math.max(0, Number(document.getElementById('pl-act-sobrantes')?.value) || 0),
    validada: false,
    capturado_por: usuarioActual?.usuario || 'rc',
    evidencia_foto: evObj?.foto || '',
    evidencia_nombre: evObj?.nombre || ''
  };

  try {
    const resActa = await fetch('/api/jornada/actas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadActa)
    });
    const data = await resActa.json().catch(() => ({}));

    if (!resActa.ok) {
      mostrarEstadoJornada('pl-act-estado', data.error || 'No se pudo guardar el acta final.', 'error');
      return;
    }

    await limpiarFotoEvidencia('acta_pl');
    actualizarComparativaCierreOperador();
    mostrarEstadoJornada(
      'pl-act-estado',
      `✓ Acta ${payloadActa.eleccion} de Sección ${seccion} (${casillaTipo}) guardada correctamente.`,
      'ok'
    );
    await cargarJornadaElectoral();
  } catch (err) {
    if (esErrorDeRed(err)) {
      encolarAccionOffline({
        tipo: 'je_acta_nueva',
        url: '/api/jornada/actas',
        method: 'POST',
        body: payloadActa
      });

      await limpiarFotoEvidencia('acta_pl');
      cacheJornadaActas = aplicarColaOfflineActas(leerCacheLocalDatos(CLAVE_CACHE_JE_ACTAS));
      actualizarKPIsJornada();
      renderizarActasJornada();
      actualizarComparativaCierreOperador();

      mostrarEstadoJornada(
        'pl-act-estado',
        `📡 Sin internet: acta ${payloadActa.eleccion} y foto guardadas en IndexedDB para sincronizar.`,
        'alerta'
      );
    } else {
      mostrarEstadoJornada('pl-act-estado', 'Error de conexión al guardar el acta final.', 'error');
    }
  }
}

function mostrarEstadoJornada(idCaja, mensaje, tipo = 'info') {
  const caja = document.getElementById(idCaja);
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

function cambiarTabJornada(tab) {
  tabJornadaActiva = tab;
  const paneles = {
    casillas: document.getElementById('je-panel-casillas'),
    incidencias: document.getElementById('je-panel-incidencias'),
    actas: document.getElementById('je-panel-actas')
  };
  const botones = {
    casillas: document.getElementById('je-tab-btn-casillas'),
    incidencias: document.getElementById('je-tab-btn-incidencias'),
    actas: document.getElementById('je-tab-btn-actas')
  };

  Object.keys(paneles).forEach(k => {
    if (paneles[k]) {
      if (k === tab) paneles[k].classList.remove('oculto');
      else paneles[k].classList.add('oculto');
    }
    if (botones[k]) {
      if (k === tab) {
        botones[k].classList.remove('btn-gris');
        botones[k].classList.add('btn-morado');
      } else {
        botones[k].classList.remove('btn-morado');
        botones[k].classList.add('btn-gris');
      }
    }
  });
}

function configurarFormulariosJornada() {
  if (eventosJornadaConfigurados) return;
  eventosJornadaConfigurados = true;

  if (typeof enlazarFormularioAperturaPL === 'function') {
    enlazarFormularioAperturaPL();
  }

  const formCas = document.getElementById('form-je-casilla');
  if (formCas) formCas.addEventListener('submit', guardarCasillaJornada);

  const formInc = document.getElementById('form-je-incidencia');
  if (formInc) formInc.addEventListener('submit', guardarIncidenciaJornada);

  const formAct = document.getElementById('form-je-acta');
  if (formAct) formAct.addEventListener('submit', guardarActaJornada);

  restaurarEvidenciasDesdeIndexedDB();
}

function aplicarColaOfflineCasillas(listaServidor) {
  const cola = obtenerColaOffline();
  const base = (listaServidor || []).map(x => ({ ...x }));

  cola.forEach((accion, idx) => {
    if (accion.tipo === 'je_casilla_nueva') {
      const sec = normalizarSeccionJE(accion.body?.seccion);
      const tipo = String(accion.body?.tipo || 'B1').toUpperCase();
      const idxExist = base.findIndex(c => normalizarSeccionJE(c.seccion) === sec && String(c.tipo).toUpperCase() === tipo);
      const previo = idxExist !== -1 ? base[idxExist] : {};
      const body = accion.body || {};

      const nuevo = {
        ...previo,
        ...body,
        id: idxExist !== -1 ? previo.id : `offline_cas_${accion.uid || idx}`,
        seccion: sec,
        tipo,
        evidencia_foto: body.evidencia_foto || previo.evidencia_foto || '',
        evidencia_nombre: body.evidencia_foto ? (body.evidencia_nombre || '') : (previo.evidencia_nombre || ''),
        evidencia_cancelacion_foto: body.evidencia_cancelacion_foto || previo.evidencia_cancelacion_foto || '',
        evidencia_cancelacion_nombre: body.evidencia_cancelacion_foto
          ? (body.evidencia_cancelacion_nombre || '')
          : (previo.evidencia_cancelacion_nombre || ''),
        _pendienteOffline: true
      };
      if (idxExist !== -1) base[idxExist] = nuevo;
      else base.unshift(nuevo);
    } else if (accion.tipo === 'je_casilla_estado') {
      const target = base.find(c => String(c.id) === String(accion.casillaId));
      if (target) {
        target.estado = accion.body?.estado || target.estado;
        if (accion.body?.hora_instalacion) target.hora_instalacion = accion.body.hora_instalacion;
        if (accion.body?.hora_cierre) target.hora_cierre = accion.body.hora_cierre;
        target._pendienteOffline = true;
      }
    }
  });

  return base;
}

function aplicarColaOfflineIncidencias(listaServidor) {
  const cola = obtenerColaOffline();
  const base = (listaServidor || []).map(x => ({ ...x }));

  cola.forEach((accion, idx) => {
    if (accion.tipo === 'je_incidencia_nueva') {
      base.unshift({
        id: `offline_inc_${accion.uid || idx}`,
        ...accion.body,
        seccion: normalizarSeccionJE(accion.body?.seccion),
        creado_en: accion.creado_en || new Date().toISOString(),
        _pendienteOffline: true
      });
    } else if (accion.tipo === 'je_incidencia_estado') {
      const target = base.find(i => String(i.id) === String(accion.incidenciaId));
      if (target) {
        target.estado = accion.body?.estado || target.estado;
        target._pendienteOffline = true;
      }
    }
  });

  return base;
}

function aplicarColaOfflineActas(listaServidor) {
  const cola = obtenerColaOffline();
  const base = (listaServidor || []).map(x => ({ ...x }));

  cola.forEach((accion, idx) => {
    if (accion.tipo === 'je_acta_nueva') {
      const sec = normalizarSeccionJE(accion.body?.seccion);
      const cas = String(accion.body?.casilla_tipo || 'B1').toUpperCase();
      const ele = String(accion.body?.eleccion || 'MUNICIPAL').toUpperCase();
      const idxExist = base.findIndex(
        a => normalizarSeccionJE(a.seccion) === sec &&
             String(a.casilla_tipo || '').toUpperCase() === cas &&
             String(a.eleccion || '').toUpperCase() === ele
      );
      const nuevo = {
        id: idxExist !== -1 ? base[idxExist].id : `offline_act_${accion.uid || idx}`,
        ...accion.body,
        seccion: sec,
        casilla_tipo: cas,
        eleccion: ele,
        votos_propios: Number(accion.body?.votos_propios) || 0,
        votos_oponentes: Number(accion.body?.votos_oponentes) || 0,
        votos_nulos: Number(accion.body?.votos_nulos) || 0,
        _pendienteOffline: true
      };
      if (idxExist !== -1) base[idxExist] = nuevo;
      else base.unshift(nuevo);
    }
  });

  return base;
}

async function cargarJornadaElectoral() {
  configurarFormulariosJornada();

  if (Array.isArray(cacheSimpatizantes) && cacheSimpatizantes.length === 0 && typeof cargarSimpatizantes === 'function') {
    try {
      await cargarSimpatizantes();
    } catch (_) {}
  }

  try {
    const resCas = await fetch('/api/jornada/casillas');
    if (resCas.ok) {
      const datos = await resCas.json();
      guardarCacheLocalDatos(CLAVE_CACHE_JE_CASILLAS, datos);
      cacheJornadaCasillas = aplicarColaOfflineCasillas(datos);
    } else {
      cacheJornadaCasillas = aplicarColaOfflineCasillas(leerCacheLocalDatos(CLAVE_CACHE_JE_CASILLAS));
    }
  } catch (err) {
    if (!esErrorDeRed(err)) console.error('Error cargando casillas:', err);
    cacheJornadaCasillas = aplicarColaOfflineCasillas(leerCacheLocalDatos(CLAVE_CACHE_JE_CASILLAS));
  }

  try {
    const resInc = await fetch('/api/jornada/incidencias');
    if (resInc.ok) {
      const datos = await resInc.json();
      guardarCacheLocalDatos(CLAVE_CACHE_JE_INCIDENCIAS, datos);
      cacheJornadaIncidencias = aplicarColaOfflineIncidencias(datos);
    } else {
      cacheJornadaIncidencias = aplicarColaOfflineIncidencias(leerCacheLocalDatos(CLAVE_CACHE_JE_INCIDENCIAS));
    }
  } catch (err) {
    if (!esErrorDeRed(err)) console.error('Error cargando incidencias:', err);
    cacheJornadaIncidencias = aplicarColaOfflineIncidencias(leerCacheLocalDatos(CLAVE_CACHE_JE_INCIDENCIAS));
  }

  try {
    const resAct = await fetch('/api/jornada/actas');
    if (resAct.ok) {
      const datos = await resAct.json();
      guardarCacheLocalDatos(CLAVE_CACHE_JE_ACTAS, datos);
      cacheJornadaActas = aplicarColaOfflineActas(datos);
    } else {
      cacheJornadaActas = aplicarColaOfflineActas(leerCacheLocalDatos(CLAVE_CACHE_JE_ACTAS));
    }
  } catch (err) {
    if (!esErrorDeRed(err)) console.error('Error cargando actas:', err);
    cacheJornadaActas = aplicarColaOfflineActas(leerCacheLocalDatos(CLAVE_CACHE_JE_ACTAS));
  }

  actualizarKPIsJornada();
  renderizarCasillasJornada();
  renderizarIncidenciasJornada();
  renderizarActasJornada();
}

function actualizarKPIsJornada() {
  const totalCas = cacheJornadaCasillas.length;
  const instaladas = cacheJornadaCasillas.filter(c => c.estado === 'INSTALADA' || c.estado === 'CERRADA').length;
  const cerradas = cacheJornadaCasillas.filter(c => c.estado === 'CERRADA').length;
  const incAbiertas = cacheJornadaIncidencias.filter(i => i.estado !== 'RESUELTA').length;
  const totalVotos = cacheJornadaActas.reduce(
    (acc, a) => acc + (Number(a.votos_propios) || 0) + (Number(a.votos_oponentes) || 0) + (Number(a.votos_nulos) || 0),
    0
  );

  const elInst = document.getElementById('je-kpi-instaladas');
  const elCerr = document.getElementById('je-kpi-cerradas');
  const elInc = document.getElementById('je-kpi-incidencias');
  const elVot = document.getElementById('je-kpi-votos');

  if (elInst) elInst.textContent = `${instaladas} / ${totalCas}`;
  if (elCerr) elCerr.textContent = `${cerradas} / ${totalCas}`;
  if (elInc) elInc.textContent = incAbiertas;
  if (elVot) elVot.textContent = totalVotos;
}

async function guardarCasillaJornada(e) {
  e.preventDefault();
  const seccion = normalizarSeccionJE(document.getElementById('je-cas-seccion')?.value);
  if (!seccion || seccion.length !== 4) {
    mostrarEstadoJornada('je-estado-casilla', 'Ingresa una sección electoral válida de 4 dígitos.', 'alerta');
    return;
  }

  const evObj = obtenerEvidenciaAdjunta('casilla_je');
  const evCancelObj = obtenerEvidenciaAdjunta('cancelacion_je');
  const rawActas = String(document.getElementById('je-cas-actas')?.value ?? '').trim();
  const rawSobrantes = String(document.getElementById('je-cas-sobrantes-cierre')?.value ?? '').trim();

  const payload = {
    seccion,
    tipo: document.getElementById('je-cas-tipo')?.value || 'B1',
    estado: document.getElementById('je-cas-estado')?.value || 'PENDIENTE',
    lista_nominal: Number(document.getElementById('je-cas-lista')?.value) || 0,
    folio_boletas_apertura: String(document.getElementById('je-cas-folio-boletas')?.value || '').trim().toUpperCase(),
    actas_entregadas: rawActas === '' ? '' : Math.max(0, Number(rawActas) || 0),
    folio_sobrantes_inicio: String(document.getElementById('je-cas-folio-sobrante-ini')?.value || '').trim().toUpperCase(),
    folio_sobrantes_fin: String(document.getElementById('je-cas-folio-sobrante-fin')?.value || '').trim().toUpperCase(),
    boletas_sobrantes_cierre: rawSobrantes === '' ? '' : Math.max(0, Number(rawSobrantes) || 0),
    rc_nombre: String(document.getElementById('je-cas-rc')?.value || '').trim().toUpperCase(),
    rg_nombre: String(document.getElementById('je-cas-rg')?.value || '').trim().toUpperCase(),
    hora_instalacion: String(document.getElementById('je-cas-hora-inst')?.value || '').trim(),
    hora_cierre: String(document.getElementById('je-cas-hora-cie')?.value || '').trim(),
    ubicacion: String(document.getElementById('je-cas-ubicacion')?.value || '').trim().toUpperCase(),
    observaciones: String(document.getElementById('je-cas-obs')?.value || '').trim(),
    evidencia_foto: evObj?.foto || '',
    evidencia_nombre: evObj?.nombre || '',
    evidencia_cancelacion_foto: evCancelObj?.foto || '',
    evidencia_cancelacion_nombre: evCancelObj?.nombre || ''
  };

  try {
    const res = await fetch('/api/jornada/casillas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      mostrarEstadoJornada('je-estado-casilla', data.error || 'No se pudo guardar la casilla.', 'error');
      return;
    }

    document.getElementById('form-je-casilla').reset();
    await limpiarFotoEvidencia('casilla_je');
    await limpiarFotoEvidencia('cancelacion_je');
    mostrarEstadoJornada('je-estado-casilla', `✓ Casilla ${payload.seccion} (${payload.tipo}) guardada.`, 'ok');
    await cargarJornadaElectoral();
  } catch (err) {
    if (esErrorDeRed(err)) {
      encolarAccionOffline({
        tipo: 'je_casilla_nueva',
        url: '/api/jornada/casillas',
        method: 'POST',
        body: payload
      });
      document.getElementById('form-je-casilla').reset();
      await limpiarFotoEvidencia('casilla_je');
      await limpiarFotoEvidencia('cancelacion_je');
      cacheJornadaCasillas = aplicarColaOfflineCasillas(leerCacheLocalDatos(CLAVE_CACHE_JE_CASILLAS));
      actualizarKPIsJornada();
      renderizarCasillasJornada();
      mostrarEstadoJornada(
        'je-estado-casilla',
        `📡 Sin internet: casilla ${payload.seccion} (${payload.tipo}) guardada en IndexedDB para sincronizar.`,
        'alerta'
      );
    } else {
      mostrarEstadoJornada('je-estado-casilla', 'Error de conexión al guardar casilla.', 'error');
    }
  }
}

async function cambiarEstadoCasillaRapido(id, nuevoEstado) {
  const horaActual = new Date().toLocaleTimeString('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const payload = {
    estado: nuevoEstado,
    hora_instalacion: nuevoEstado === 'INSTALADA' ? horaActual : '',
    hora_cierre: nuevoEstado === 'CERRADA' ? horaActual : ''
  };

  const esLocalOffline = String(id).startsWith('offline_');
  if (esLocalOffline) {
    const item = cacheJornadaCasillas.find(c => String(c.id) === String(id));
    if (item) {
      item.estado = nuevoEstado;
      if (payload.hora_instalacion) item.hora_instalacion = payload.hora_instalacion;
      if (payload.hora_cierre) item.hora_cierre = payload.hora_cierre;
    }
    actualizarKPIsJornada();
    renderizarCasillasJornada();
    return;
  }

  try {
    const res = await fetch(`/api/jornada/casillas/${id}/estado`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      await cargarJornadaElectoral();
    }
  } catch (err) {
    if (esErrorDeRed(err)) {
      encolarAccionOffline({
        tipo: 'je_casilla_estado',
        casillaId: id,
        url: `/api/jornada/casillas/${id}/estado`,
        method: 'PATCH',
        body: payload
      });
      const item = cacheJornadaCasillas.find(c => String(c.id) === String(id));
      if (item) {
        item.estado = nuevoEstado;
        if (payload.hora_instalacion) item.hora_instalacion = payload.hora_instalacion;
        if (payload.hora_cierre) item.hora_cierre = payload.hora_cierre;
        item._pendienteOffline = true;
      }
      actualizarKPIsJornada();
      renderizarCasillasJornada();
    }
  }
}

async function eliminarCasillaJornada(id) {
  if (typeof esSuperUsuario === 'function' && !esSuperUsuario()) {
    alert('Solo el super usuario (admin) puede eliminar casillas registradas o instaladas.');
    return;
  }

  const item = cacheJornadaCasillas.find(c => String(c.id) === String(id));
  const etiqueta = item
    ? `Sección ${item.seccion} · Casilla ${item.tipo || 'B1'} (${item.estado || 'PENDIENTE'})`
    : `ID ${id}`;

  if (!confirm(`¿Eliminar definitivamente la casilla ${etiqueta}?\n\nEsta acción quitará el registro de instalación de la base de datos.`)) {
    return;
  }

  if (String(id).startsWith('offline_')) {
    cacheJornadaCasillas = cacheJornadaCasillas.filter(c => String(c.id) !== String(id));
    actualizarKPIsJornada();
    renderizarCasillasJornada();
    mostrarEstadoJornada('je-estado-casilla', `✓ Casilla local ${etiqueta} descartada.`, 'ok');
    return;
  }

  try {
    const rolActual = String(usuarioActual?.rol || 'admin').trim().toLowerCase();
    const res = await fetch(`/api/jornada/casillas/${encodeURIComponent(id)}?rol=${encodeURIComponent(rolActual)}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Rol': rolActual
      },
      body: JSON.stringify({ rol: rolActual })
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      mostrarEstadoJornada('je-estado-casilla', data.error || 'No se pudo eliminar la casilla.', 'error');
      return;
    }

    mostrarEstadoJornada('je-estado-casilla', `✓ Casilla ${etiqueta} eliminada correctamente.`, 'ok');
    await cargarJornadaElectoral();
  } catch (err) {
    console.error('Error eliminando casilla:', err);
    mostrarEstadoJornada('je-estado-casilla', 'Error de conexión al eliminar la casilla.', 'error');
  }
}

function renderizarCasillasJornada() {
  const tbody = document.getElementById('je-tabla-casillas-body');
  if (!tbody) return;

  const fSec = (document.getElementById('je-filtro-cas-seccion')?.value || '').trim();
  const fEst = document.getElementById('je-filtro-cas-estado')?.value || 'todos';

  const filtradas = cacheJornadaCasillas.filter(c => {
    if (fSec && !String(c.seccion).includes(fSec)) return false;
    if (fEst !== 'todos' && c.estado !== fEst) return false;
    return true;
  });

  const cntEl = document.getElementById('je-contador-casillas');
  if (cntEl) cntEl.textContent = filtradas.length;

  if (filtradas.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; color:#6b7280; padding:14px;">No hay casillas registradas con este filtro.</td></tr>';
    return;
  }

  const puedeEliminar = typeof esSuperUsuario === 'function' && esSuperUsuario();

  tbody.innerHTML = filtradas.map(c => {
    const badgeEst = c.estado === 'CERRADA'
      ? '<span class="badge badge-morado">Cerrada</span>'
      : (c.estado === 'INSTALADA'
          ? '<span class="badge badge-verde">Instalada</span>'
          : '<span class="badge badge-ambar">Pendiente</span>');

    const celdaEv = renderizarCeldaEvidenciaJE(
      cacheJornadaCasillas,
      c.id,
      `Casilla ${c.seccion} · ${c.tipo || 'B1'}`,
      `Estado: ${c.estado} · Inst: ${c.hora_instalacion || '-'} · Cierre: ${c.hora_cierre || '-'}`
    );

    const btnEstado = c.estado === 'PENDIENTE'
      ? `<button type="button" class="btn btn-sm btn-verde" onclick="cambiarEstadoCasillaRapido('${c.id}', 'INSTALADA')">✓ Instalar</button>`
      : (c.estado === 'INSTALADA'
          ? `<button type="button" class="btn btn-sm btn-morado" onclick="cambiarEstadoCasillaRapido('${c.id}', 'CERRADA')">🔒 Cerrar</button>`
          : '<span style="color:#6b7280; font-size:0.8rem;">Concluida</span>');

    const btnEliminar = puedeEliminar
      ? `<button type="button" class="btn btn-sm btn-rojo" onclick="eliminarCasillaJornada('${c.id}')" title="Eliminar casilla (Solo Admin)">🗑️ Eliminar</button>`
      : '';

    const folioBoletas = c.folio_boletas_apertura ? c.folio_boletas_apertura : '-';
    const actasEntregadas = Number(c.actas_entregadas) || 0;
    const listaNominal = Number(c.lista_nominal) || 0;
    const tieneSobrantesRango = Boolean(c.folio_sobrantes_inicio || c.folio_sobrantes_fin || Number(c.boletas_sobrantes_cierre) > 0);
    const sobrantesHtml = tieneSobrantesRango
      ? `<br><span style="color:#6b21a8;">Sobrantes: <strong>${c.folio_sobrantes_inicio || '-'}–${c.folio_sobrantes_fin || '-'}</strong> (${Number(c.boletas_sobrantes_cierre) || 0})</span>`
      : '';
    const checksHechos = contarChecklistCierreCompletado(c.checklist_cierre);
    const checklistHtml = checksHechos > 0
      ? `<br><span style="color:#15803d;">Checklist: <strong>${checksHechos}/6</strong></span>`
      : '';

    return `
      <tr>
        <td><span class="badge badge-morado">${c.seccion}</span></td>
        <td><strong>${c.tipo || 'B1'}</strong>${c._pendienteOffline ? ' <span class="badge badge-ambar">⏳ Sync</span>' : ''}</td>
        <td>${badgeEst}</td>
        <td style="font-size:0.82rem;">
          Inst: <strong>${c.hora_instalacion || '-'}</strong><br>
          Cierre: <strong>${c.hora_cierre || '-'}</strong>
        </td>
        <td style="font-size:0.82rem;">
          Folio: <strong>${folioBoletas}</strong><br>
          Actas: <strong>${actasEntregadas}</strong>${listaNominal > 0 ? ` <span style="color:#6b7280;">(LN: ${listaNominal})</span>` : ''}${sobrantesHtml}${checklistHtml}
        </td>
        <td style="font-size:0.82rem;">
          RC: ${c.rc_nombre || '-'}<br>
          RG: ${c.rg_nombre || '-'}
        </td>
        <td>${c.ubicacion || '-'}</td>
        <td>${celdaEv}</td>
        <td class="no-print">
          <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            ${btnEstado}
            ${btnEliminar}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

async function guardarIncidenciaJornada(e) {
  e.preventDefault();
  const seccion = normalizarSeccionJE(document.getElementById('je-inc-seccion')?.value);
  const descripcion = String(document.getElementById('je-inc-descripcion')?.value || '').trim();

  if (!seccion || seccion.length !== 4 || !descripcion) {
    mostrarEstadoJornada('je-estado-incidencia', 'Completa la sección (4 dígitos) y la descripción.', 'alerta');
    return;
  }

  const evObj = obtenerEvidenciaAdjunta('incidencia_je');

  const payload = {
    seccion,
    casilla_tipo: document.getElementById('je-inc-casilla')?.value || 'B1',
    tipo: document.getElementById('je-inc-tipo')?.value || 'OTRA INCIDENCIA',
    gravedad: document.getElementById('je-inc-gravedad')?.value || 'MEDIA',
    descripcion,
    escrito_protesta: Boolean(document.getElementById('je-inc-protesta')?.checked),
    estado: 'ABIERTA',
    reportado_por: usuarioActual?.usuario || 'operador',
    evidencia_foto: evObj?.foto || '',
    evidencia_nombre: evObj?.nombre || ''
  };

  try {
    const res = await fetch('/api/jornada/incidencias', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      mostrarEstadoJornada('je-estado-incidencia', data.error || 'No se pudo registrar la incidencia.', 'error');
      return;
    }

    document.getElementById('form-je-incidencia').reset();
    await limpiarFotoEvidencia('incidencia_je');
    mostrarEstadoJornada('je-estado-incidencia', `✓ Incidencia registrada en Sección ${payload.seccion}.`, 'ok');
    await cargarJornadaElectoral();
  } catch (err) {
    if (esErrorDeRed(err)) {
      encolarAccionOffline({
        tipo: 'je_incidencia_nueva',
        url: '/api/jornada/incidencias',
        method: 'POST',
        body: payload
      });
      document.getElementById('form-je-incidencia').reset();
      await limpiarFotoEvidencia('incidencia_je');
      cacheJornadaIncidencias = aplicarColaOfflineIncidencias(leerCacheLocalDatos(CLAVE_CACHE_JE_INCIDENCIAS));
      actualizarKPIsJornada();
      renderizarIncidenciasJornada();
      mostrarEstadoJornada(
        'je-estado-incidencia',
        `📡 Sin internet: incidencia y evidencia en Sección ${payload.seccion} guardadas en IndexedDB para sincronizar.`,
        'alerta'
      );
    } else {
      mostrarEstadoJornada('je-estado-incidencia', 'Error de conexión al reportar incidencia.', 'error');
    }
  }
}

async function avanzarEstadoIncidencia(id, estadoActual) {
  const siguiente = estadoActual === 'ABIERTA' ? 'EN_ATENCION' : 'RESUELTA';
  if (String(id).startsWith('offline_')) {
    const item = cacheJornadaIncidencias.find(i => String(i.id) === String(id));
    if (item) item.estado = siguiente;
    actualizarKPIsJornada();
    renderizarIncidenciasJornada();
    return;
  }

  try {
    const res = await fetch(`/api/jornada/incidencias/${id}/estado`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ estado: siguiente })
    });
    if (res.ok) await cargarJornadaElectoral();
  } catch (err) {
    if (esErrorDeRed(err)) {
      encolarAccionOffline({
        tipo: 'je_incidencia_estado',
        incidenciaId: id,
        url: `/api/jornada/incidencias/${id}/estado`,
        method: 'PATCH',
        body: { estado: siguiente }
      });
      const item = cacheJornadaIncidencias.find(i => String(i.id) === String(id));
      if (item) {
        item.estado = siguiente;
        item._pendienteOffline = true;
      }
      actualizarKPIsJornada();
      renderizarIncidenciasJornada();
    }
  }
}

async function eliminarIncidenciaJornada(id) {
  if (typeof esSuperUsuario === 'function' && !esSuperUsuario()) {
    alert('Solo el super usuario (admin) puede eliminar incidencias.');
    return;
  }

  const item = cacheJornadaIncidencias.find(i => String(i.id) === String(id));
  const etiqueta = item
    ? `Sección ${item.seccion} · ${item.casilla_tipo || 'B1'} (${item.tipo || 'INCIDENCIA'})`
    : `ID ${id}`;

  if (!confirm(`¿Eliminar definitivamente la incidencia de ${etiqueta}?`)) {
    return;
  }

  if (String(id).startsWith('offline_')) {
    cacheJornadaIncidencias = cacheJornadaIncidencias.filter(i => String(i.id) !== String(id));
    actualizarKPIsJornada();
    renderizarIncidenciasJornada();
    mostrarEstadoJornada('je-estado-incidencia', `✓ Incidencia local ${etiqueta} descartada.`, 'ok');
    return;
  }

  try {
    const rolActual = String(usuarioActual?.rol || 'admin').trim().toLowerCase();
    const res = await fetch(`/api/jornada/incidencias/${encodeURIComponent(id)}?rol=${encodeURIComponent(rolActual)}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Rol': rolActual
      },
      body: JSON.stringify({ rol: rolActual })
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      mostrarEstadoJornada('je-estado-incidencia', data.error || 'No se pudo eliminar la incidencia.', 'error');
      return;
    }

    mostrarEstadoJornada('je-estado-incidencia', `✓ Incidencia de ${etiqueta} eliminada correctamente.`, 'ok');
    await cargarJornadaElectoral();
  } catch (err) {
    console.error('Error eliminando incidencia:', err);
    mostrarEstadoJornada('je-estado-incidencia', 'Error de conexión al eliminar la incidencia.', 'error');
  }
}

function renderizarIncidenciasJornada() {
  const tbody = document.getElementById('je-tabla-incidencias-body');
  if (!tbody) return;

  const fSec = (document.getElementById('je-filtro-inc-seccion')?.value || '').trim();
  const fEst = document.getElementById('je-filtro-inc-estado')?.value || 'todos';

  const filtradas = cacheJornadaIncidencias.filter(i => {
    if (fSec && !String(i.seccion).includes(fSec)) return false;
    if (fEst !== 'todos' && i.estado !== fEst) return false;
    return true;
  });

  const cntEl = document.getElementById('je-contador-incidencias');
  if (cntEl) cntEl.textContent = filtradas.length;

  if (filtradas.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:#6b7280; padding:14px;">Sin incidencias registradas.</td></tr>';
    return;
  }

  const puedeEliminar = typeof esSuperUsuario === 'function' && esSuperUsuario();

  tbody.innerHTML = filtradas.map(i => {
    const badgeGrav = i.gravedad === 'ALTA'
      ? '<span class="badge badge-ambar" style="background:#fee2e2; color:#b91c1c;">ALTA</span>'
      : (i.gravedad === 'MEDIA'
          ? '<span class="badge badge-ambar">MEDIA</span>'
          : '<span class="badge badge-verde">BAJA</span>');

    const celdaEv = renderizarCeldaEvidenciaJE(
      cacheJornadaIncidencias,
      i.id,
      `Incidencia · Sec. ${i.seccion} (${i.casilla_tipo || 'B1'})`,
      `${i.tipo} · Gravedad: ${i.gravedad} · Protesta: ${i.escrito_protesta ? 'Sí' : 'No'}`
    );

    const btnEstado = i.estado !== 'RESUELTA'
      ? `<button type="button" class="btn btn-sm btn-editar" onclick="avanzarEstadoIncidencia('${i.id}', '${i.estado}')">
          ${i.estado === 'ABIERTA' ? 'Atender' : 'Resolver'}
         </button>`
      : '<span style="color:#15803d; font-size:0.8rem;">✓ Resuelta</span>';

    const btnEliminar = puedeEliminar
      ? `<button type="button" class="btn btn-sm btn-rojo" onclick="eliminarIncidenciaJornada('${i.id}')" title="Eliminar incidencia (Solo Admin)">🗑️ Eliminar</button>`
      : '';

    return `
      <tr>
        <td>
          <span class="badge ${i.estado === 'RESUELTA' ? 'badge-verde' : 'badge-ambar'}">${i.estado}</span>
          ${i._pendienteOffline ? ' <span class="badge badge-ambar">⏳ Sync</span>' : ''}
        </td>
        <td>${badgeGrav}</td>
        <td><strong>${i.seccion}</strong> · ${i.casilla_tipo || 'B1'}</td>
        <td><strong>${i.tipo}</strong></td>
        <td>${i.descripcion}</td>
        <td>${i.escrito_protesta ? '<strong>Sí</strong>' : 'No'}</td>
        <td>${celdaEv}</td>
        <td class="no-print">
          <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            ${btnEstado}
            ${btnEliminar}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

async function guardarActaJornada(e) {
  e.preventDefault();
  const seccion = normalizarSeccionJE(document.getElementById('je-act-seccion')?.value);
  if (!seccion || seccion.length !== 4) {
    mostrarEstadoJornada('je-estado-acta', 'Ingresa una sección electoral válida de 4 dígitos.', 'alerta');
    return;
  }

  const evObj = obtenerEvidenciaAdjunta('acta_je');

  const payload = {
    seccion,
    casilla_tipo: document.getElementById('je-act-casilla')?.value || 'B1',
    eleccion: document.getElementById('je-act-eleccion')?.value || 'MUNICIPAL',
    folio_acta: String(document.getElementById('je-act-folio')?.value || '').trim().toUpperCase(),
    votos_propios: Math.max(0, Number(document.getElementById('je-act-propios')?.value) || 0),
    votos_oponentes: Math.max(0, Number(document.getElementById('je-act-oponentes')?.value) || 0),
    votos_nulos: Math.max(0, Number(document.getElementById('je-act-nulos')?.value) || 0),
    boletas_sobrantes: Math.max(0, Number(document.getElementById('je-act-sobrantes')?.value) || 0),
    validada: false,
    capturado_por: usuarioActual?.usuario || 'operador',
    evidencia_foto: evObj?.foto || '',
    evidencia_nombre: evObj?.nombre || ''
  };

  try {
    const res = await fetch('/api/jornada/actas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      mostrarEstadoJornada('je-estado-acta', data.error || 'No se pudo guardar el acta.', 'error');
      return;
    }

    document.getElementById('form-je-acta').reset();
    await limpiarFotoEvidencia('acta_je');
    mostrarEstadoJornada('je-estado-acta', `✓ Acta de Sección ${payload.seccion} (${payload.casilla_tipo}) guardada.`, 'ok');
    await cargarJornadaElectoral();
  } catch (err) {
    if (esErrorDeRed(err)) {
      encolarAccionOffline({
        tipo: 'je_acta_nueva',
        url: '/api/jornada/actas',
        method: 'POST',
        body: payload
      });
      document.getElementById('form-je-acta').reset();
      await limpiarFotoEvidencia('acta_je');
      cacheJornadaActas = aplicarColaOfflineActas(leerCacheLocalDatos(CLAVE_CACHE_JE_ACTAS));
      actualizarKPIsJornada();
      renderizarActasJornada();
      mostrarEstadoJornada(
        'je-estado-acta',
        `📡 Sin internet: acta y foto de Sección ${payload.seccion} guardadas en IndexedDB para sincronizar.`,
        'alerta'
      );
    } else {
      mostrarEstadoJornada('je-estado-acta', 'Error de conexión al guardar acta.', 'error');
    }
  }
}

async function alternarValidacionActa(id, estadoActual) {
  if (String(id).startsWith('offline_')) return;
  try {
    const res = await fetch(`/api/jornada/actas/${id}/validar`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ validada: !Boolean(estadoActual) })
    });
    if (res.ok) await cargarJornadaElectoral();
  } catch (err) {
    if (!esErrorDeRed(err)) console.error('Error validando acta:', err);
  }
}

async function eliminarActaJornada(id) {
  if (typeof esSuperUsuario === 'function' && !esSuperUsuario()) {
    alert('Solo el super usuario (admin) puede eliminar actas de cómputo.');
    return;
  }

  const item = cacheJornadaActas.find(a => String(a.id) === String(id));
  const etiqueta = item
    ? `Sección ${normalizarSeccionJE(item.seccion)} · ${item.casilla_tipo || 'B1'} (${item.eleccion || 'MUNICIPAL'})`
    : `ID ${id}`;

  if (!confirm(`¿Eliminar definitivamente el acta de ${etiqueta}?`)) {
    return;
  }

  if (String(id).startsWith('offline_')) {
    cacheJornadaActas = cacheJornadaActas.filter(a => String(a.id) !== String(id));
    actualizarKPIsJornada();
    renderizarActasJornada();
    mostrarEstadoJornada('je-estado-acta', `✓ Acta local ${etiqueta} descartada.`, 'ok');
    return;
  }

  try {
    const rolActual = String(usuarioActual?.rol || 'admin').trim().toLowerCase();
    const res = await fetch(`/api/jornada/actas/${encodeURIComponent(id)}?rol=${encodeURIComponent(rolActual)}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Rol': rolActual
      },
      body: JSON.stringify({ rol: rolActual })
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      mostrarEstadoJornada('je-estado-acta', data.error || 'No se pudo eliminar el acta.', 'error');
      return;
    }

    mostrarEstadoJornada('je-estado-acta', `✓ Acta de ${etiqueta} eliminada correctamente.`, 'ok');
    await cargarJornadaElectoral();
  } catch (err) {
    console.error('Error eliminando acta:', err);
    mostrarEstadoJornada('je-estado-acta', 'Error de conexión al eliminar el acta.', 'error');
  }
}

function renderizarActasJornada() {
  const tbody = document.getElementById('je-tabla-actas-body');
  if (!tbody) return;

  const tabla = tbody.closest('table');
  const thead = tabla ? tabla.querySelector('thead') : null;
  if (thead) {
    thead.innerHTML = `
      <tr>
        <th>Sección / Casilla</th>
        <th>Elección</th>
        <th>Propios (Acta)</th>
        <th>Confirmados Lista</th>
        <th>Oponentes</th>
        <th>Nulos</th>
        <th>Total Votos</th>
        <th>Evidencia</th>
        <th class="no-print">Validación</th>
      </tr>
    `;
  }

  const fSec = (document.getElementById('je-filtro-act-seccion')?.value || '').trim();
  const filtradas = cacheJornadaActas.filter(a => {
    if (fSec && !String(a.seccion).includes(fSec)) return false;
    return true;
  });

  const cntEl = document.getElementById('je-contador-actas');
  if (cntEl) cntEl.textContent = filtradas.length;

  if (filtradas.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; color:#6b7280; padding:14px;">No hay actas capturadas aún.</td></tr>';
    return;
  }

  const puedeEliminar = typeof esSuperUsuario === 'function' && esSuperUsuario();

  tbody.innerHTML = filtradas.map(a => {
    const secNorm = normalizarSeccionJE(a.seccion);
    const casTipo = String(a.casilla_tipo || 'B1').trim().toUpperCase();
    const propios = Number(a.votos_propios) || 0;
    const oponentes = Number(a.votos_oponentes) || 0;
    const nulos = Number(a.votos_nulos) || 0;
    const total = propios + oponentes + nulos;
    const confirmadosLista = obtenerConfirmadosPaseListaPorSeccion(secNorm, casTipo);
    const diferencia = propios - confirmadosLista;
    const textoDif = diferencia > 0
      ? `+${diferencia} vs lista`
      : (diferencia < 0 ? `${diferencia} vs lista` : '= igual a lista');

    const celdaEv = renderizarCeldaEvidenciaJE(
      cacheJornadaActas,
      a.id,
      `Acta · Sec. ${secNorm} (${casTipo})`,
      `${a.eleccion || 'MUNICIPAL'} · Propios: ${propios} · Total: ${total}`
    );

    const btnValidar = String(a.id).startsWith('offline_')
      ? '<span style="color:#b45309; font-size:0.8rem;">Pendiente sync</span>'
      : `<button type="button" class="btn btn-sm ${a.validada ? 'btn-verde' : 'btn-gris'}" onclick="alternarValidacionActa(${a.id}, ${Boolean(a.validada)})">
          ${a.validada ? '✓ Validada' : 'Validar'}
         </button>`;

    const btnEliminar = puedeEliminar
      ? `<button type="button" class="btn btn-sm btn-rojo" onclick="eliminarActaJornada('${a.id}')" title="Eliminar acta (Solo Admin)">🗑️ Eliminar</button>`
      : '';

    return `
      <tr>
        <td>
          <strong>${secNorm}</strong> · ${casTipo}
          ${a._pendienteOffline ? ' <span class="badge badge-ambar">⏳ Sync</span>' : ''}
        </td>
        <td>${a.eleccion || 'MUNICIPAL'}</td>
        <td><span class="badge badge-verde">${propios}</span></td>
        <td>
          <strong>${confirmadosLista}</strong>
          <div style="font-size:0.76rem; color:${diferencia >= 0 ? '#15803d' : '#b45309'}; font-weight:600;">
            ${textoDif}
          </div>
        </td>
        <td>${oponentes}</td>
        <td>${nulos}</td>
        <td><strong>${total}</strong></td>
        <td>${celdaEv}</td>
        <td class="no-print">
          <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            ${btnValidar}
            ${btnEliminar}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}