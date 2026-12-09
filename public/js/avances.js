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