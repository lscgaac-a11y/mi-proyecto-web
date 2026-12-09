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