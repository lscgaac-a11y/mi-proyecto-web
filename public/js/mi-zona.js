// ==========================================
// 4C. MI ZONA (SOLO LECTURA) + MAPA SATÉLITE / FULLSCREEN / PINES + SELECTOR HÍBRIDO DE UBICACIÓN
// ==========================================
const PALETA_RUTAS_MAPA = [
  '#7e22ce', '#ea580c', '#0284c7', '#15803d', '#be185d',
  '#ca8a04', '#4f46e5', '#0d9488', '#b91c1c', '#65a30d'
];

const CENTRO_CUNDUACAN = [18.065, -93.173];

let capaBaseActivaMiZona = 'calles';
let capasBaseMiZona = null;
let grupoMarcadoresMiZona = null;
let marcadoresPorClaveMiZona = new Map();
let mapaFullscreenActivo = false;
let tabMovilMiZonaActiva = 'mapa';

// Estado del modal selector de ubicación (Dirección + GPS + Pin arrastrable)
let destinoGeoModalActual = null;
let mapaSelectorGeo = null;
let capasBaseModalGeo = null;
let capaBaseModalActiva = 'hibrido';
let capaGeoJSONModalGeo = null;
let marcadorPinModalGeo = null;
let pinTemporalModalGeo = null;

function obtenerColorRutaMapa(indiceRuta) {
  return PALETA_RUTAS_MAPA[Math.abs(Number(indiceRuta) || 0) % PALETA_RUTAS_MAPA.length];
}

function escaparTextoMapa(txt) {
  return String(txt || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function crearCapasBaseLeaflet() {
  const calles = window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap · Cartografía INE Cunduacán',
    maxZoom: 19
  });

  const satelite = window.L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    {
      attribution: '&copy; Esri World Imagery · Cartografía INE Cunduacán',
      maxZoom: 19
    }
  );

  const hibrido = window.L.layerGroup([
    window.L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: '&copy; Esri World Imagery · Cartografía INE Cunduacán',
        maxZoom: 19
      }
    ),
    window.L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19, opacity: 0.9 }
    ),
    window.L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19 }
    )
  ]);

  return { calles, satelite, hibrido };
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

// ==========================================
// PESTAÑAS EXCLUSIVAS MÓVIL Y PANTALLA COMPLETA UNIVERSAL
// ==========================================
function cambiarTabMovilMiZona(tab) {
  tabMovilMiZonaActiva = tab === 'estructura' ? 'estructura' : 'mapa';
  const secEl = document.getElementById('sec-mi-zona');
  const btnMapa = document.getElementById('cz-tab-btn-mapa');
  const btnEst = document.getElementById('cz-tab-btn-estructura');

  if (secEl) {
    secEl.classList.toggle('cz-modo-mapa-movil', tabMovilMiZonaActiva === 'mapa');
    secEl.classList.toggle('cz-modo-estructura-movil', tabMovilMiZonaActiva === 'estructura');
  }

  if (btnMapa && btnEst) {
    const enMapa = tabMovilMiZonaActiva === 'mapa';
    btnMapa.classList.toggle('btn-morado', enMapa);
    btnMapa.classList.toggle('btn-gris', !enMapa);
    btnEst.classList.toggle('btn-morado', !enMapa);
    btnEst.classList.toggle('btn-gris', enMapa);
  }

  if (tabMovilMiZonaActiva === 'mapa' && mapaLeafletMiZona) {
    setTimeout(() => {
      if (mapaLeafletMiZona) mapaLeafletMiZona.invalidateSize();
    }, 120);
  }
}

function togglePantallaCompletaMapa(forzarEstado = null) {
  const card = document.getElementById('card-mapa-mi-zona');
  const btn = document.getElementById('btn-mapa-fullscreen');
  if (!card) return;

  const nuevoEstado = typeof forzarEstado === 'boolean' ? forzarEstado : !mapaFullscreenActivo;
  mapaFullscreenActivo = nuevoEstado;

  if (mapaFullscreenActivo && window.innerWidth <= 860 && tabMovilMiZonaActiva !== 'mapa') {
    cambiarTabMovilMiZona('mapa');
  }

  card.classList.toggle('mapa-fullscreen-activo', mapaFullscreenActivo);
  document.body.classList.toggle('mapa-bloqueo-scroll', mapaFullscreenActivo);

  if (btn) {
    btn.textContent = mapaFullscreenActivo ? '✕ Salir Pantalla Completa' : '⛶ Pantalla Completa';
    btn.classList.toggle('btn-rojo', mapaFullscreenActivo);
    btn.classList.toggle('btn-morado', !mapaFullscreenActivo);
  }

  setTimeout(() => {
    if (mapaLeafletMiZona) mapaLeafletMiZona.invalidateSize();
  }, 150);
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const modalGeo = document.getElementById('modal-selector-ubicacion');
    if (modalGeo && !modalGeo.classList.contains('oculto')) {
      cerrarModalSelectorUbicacion();
      return;
    }
    if (mapaFullscreenActivo) {
      togglePantallaCompletaMapa(false);
    }
  }
});

window.addEventListener('resize', () => {
  if (mapaLeafletMiZona) {
    setTimeout(() => mapaLeafletMiZona.invalidateSize(), 150);
  }
  if (mapaSelectorGeo) {
    setTimeout(() => mapaSelectorGeo.invalidateSize(), 150);
  }
});

// ==========================================
// CARGA DE MI ZONA Y ESTRUCTURA DE SOLO LECTURA
// ==========================================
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
        const jefeTieneGeo = jefe && jefe.lat !== null && jefe.lng !== null && jefe.lat !== undefined && jefe.lng !== undefined;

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
                    <th class="no-print">Mapa</th>
                  </tr>
                </thead>
                <tbody>
                  ${proms.map((p, idx) => {
                    const tieneGeo = p.lat !== null && p.lng !== null && p.lat !== undefined && p.lng !== undefined;
                    return `
                      <tr>
                        <td><strong>${idx + 1}</strong></td>
                        <td><strong>${p.nombre}</strong></td>
                        <td>${p.telefono || '-'}</td>
                        <td>${p.localidad || '-'}</td>
                        <td class="no-print">
                          ${tieneGeo
                            ? `<button type="button" class="btn btn-sm btn-editar" onclick="enfocarPinEnMapa('prom_${p.id}', ${Number(p.lat)}, ${Number(p.lng)})">📍 Ubicar</button>`
                            : '<span style="color:#9ca3af; font-size:0.76rem;">Sin pin</span>'}
                        </td>
                      </tr>
                    `;
                  }).join('')}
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
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <span class="badge badge-verde">Promotores: ${proms.length}</span>
                ${jefeTieneGeo
                  ? `<button type="button" class="btn btn-sm btn-verde no-print" onclick="enfocarPinEnMapa('est_${jefe.id}', ${Number(jefe.lat)}, ${Number(jefe.lng)})">📍 Casa Jefe</button>`
                  : ''}
                <button type="button" class="btn btn-sm btn-editar no-print" onclick="verSeccionEnMapa('${secObj.seccion}')">🗺️ Ver Sección</button>
              </div>
            </div>
            ${tablaPromotoresHtml}
          </div>
        `;
      }).join('');

      const coordRutaTieneGeo = coordRuta && coordRuta.lat !== null && coordRuta.lng !== null && coordRuta.lat !== undefined && coordRuta.lng !== undefined;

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
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              ${coordRutaTieneGeo
                ? `<button type="button" class="btn btn-sm btn-verde no-print" onclick="enfocarPinEnMapa('est_${coordRuta.id}', ${Number(coordRuta.lat)}, ${Number(coordRuta.lng)})">📍 Casa Coord.</button>`
                : ''}
              <button type="button" class="btn btn-sm btn-morado no-print" onclick="verRutaEnMapa(${r.ruta})">🗺️ Enfocar Ruta ${r.ruta}</button>
            </div>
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

// ==========================================
// MAPA LEAFLET: CAPAS BASE (CALLES / SATÉLITE / HÍBRIDO) + POLÍGONOS + MARCADORES
// ==========================================
function inicializarMapaLeafletSiHaceFalta() {
  const divMapa = document.getElementById('mapa-mi-zona');
  if (!divMapa || typeof window.L === 'undefined') return false;

  if (!mapaLeafletMiZona) {
    mapaLeafletMiZona = window.L.map('mapa-mi-zona', {
      center: CENTRO_CUNDUACAN,
      zoom: 12
    });
    capasBaseMiZona = crearCapasBaseLeaflet();
    capasBaseMiZona[capaBaseActivaMiZona].addTo(mapaLeafletMiZona);
    grupoMarcadoresMiZona = window.L.layerGroup().addTo(mapaLeafletMiZona);
  }
  return true;
}

function actualizarBotonesCapaBaseMiZona() {
  const mapaBtns = {
    calles: document.getElementById('btn-mapa-capa-calles'),
    satelite: document.getElementById('btn-mapa-capa-satelite'),
    hibrido: document.getElementById('btn-mapa-capa-hibrido')
  };
  Object.entries(mapaBtns).forEach(([clave, btn]) => {
    if (!btn) return;
    const activo = capaBaseActivaMiZona === clave;
    btn.classList.toggle('btn-morado', activo);
    btn.classList.toggle('btn-gris', !activo);
  });
}

function cambiarCapaBaseMapaMiZona(tipo) {
  const destino = ['calles', 'satelite', 'hibrido'].includes(tipo) ? tipo : 'calles';
  capaBaseActivaMiZona = destino;
  actualizarBotonesCapaBaseMiZona();

  if (!mapaLeafletMiZona || !capasBaseMiZona) return;

  Object.values(capasBaseMiZona).forEach(layer => {
    if (mapaLeafletMiZona.hasLayer(layer)) {
      mapaLeafletMiZona.removeLayer(layer);
    }
  });
  capasBaseMiZona[destino].addTo(mapaLeafletMiZona);

  // Reaplicar estilo de polígonos para mantener nitidez sobre foto satelital
  if (capaGeoJSONMiZona) {
    capaGeoJSONMiZona.setStyle(estiloPoligonoSeccionMiZona);
    if (seccionResaltadaMapa) {
      const entry = capasPorSeccionMapa.get(seccionResaltadaMapa);
      if (entry && entry.layer) {
        entry.layer.setStyle(estiloPoligonoResaltadoMiZona(entry.info));
      }
    }
  }
}

function esModoSateliteMiZona() {
  return capaBaseActivaMiZona === 'satelite' || capaBaseActivaMiZona === 'hibrido';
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

function estiloPoligonoSeccionMiZona(feature) {
  const sec = String(feature.properties?.SECCION || '').padStart(4, '0');
  const info = obtenerInfoSeccionEnMiZona(sec);
  const enSatelite = esModoSateliteMiZona();

  if (info) {
    const color = obtenerColorRutaMapa(info.indiceRuta);
    const resaltada = seccionResaltadaMapa === sec;
    return {
      color: enSatelite ? '#fde047' : color,
      weight: resaltada ? 4 : (enSatelite ? 2.5 : 2),
      fillColor: color,
      fillOpacity: resaltada ? (enSatelite ? 0.34 : 0.52) : (enSatelite ? 0.16 : 0.28)
    };
  }
  return {
    color: enSatelite ? 'rgba(255,255,255,0.55)' : '#9ca3af',
    weight: 1,
    fillColor: '#e5e7eb',
    fillOpacity: enSatelite ? 0.05 : 0.14
  };
}

function estiloPoligonoResaltadoMiZona(info) {
  const enSatelite = esModoSateliteMiZona();
  const color = info ? obtenerColorRutaMapa(info.indiceRuta) : '#7e22ce';
  return {
    color: enSatelite ? '#fde047' : color,
    weight: 4,
    fillColor: color,
    fillOpacity: enSatelite ? 0.36 : 0.55
  };
}

function crearIconoPinMapa(claseTipo, letra) {
  return window.L.divIcon({
    className: '',
    html: `<div class="pin-territorial ${claseTipo}"><span>${letra}</span></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 24],
    popupAnchor: [0, -24]
  });
}

function construirHtmlPopupPersonaMapa({ nombre, etiquetaRol, seccion, telefono, localidad, lat, lng, precision, extraHtml = '' }) {
  const telLimpio = String(telefono || '').replace(/\D/g, '');
  const telLinks = telLimpio
    ? `<div style="margin-top:4px; display:flex; gap:6px; flex-wrap:wrap;">
         <a href="tel:${telLimpio}" style="color:#581c87; font-weight:700; text-decoration:none;">📞 ${escaparTextoMapa(telefono)}</a>
         ${telLimpio.length === 10
           ? `<a href="https://wa.me/52${telLimpio}" target="_blank" rel="noopener noreferrer" style="color:#15803d; font-weight:700; text-decoration:none;">💬 WhatsApp</a>`
           : ''}
       </div>`
    : '';

  const badgePrec = precision
    ? `<span style="display:inline-block; margin-top:4px; padding:2px 6px; border-radius:999px; font-size:0.7rem; font-weight:700; background:${precision === 'GPS' || precision === 'MANUAL' ? '#dcfce7' : '#fef3c7'}; color:${precision === 'GPS' || precision === 'MANUAL' ? '#166534' : '#92400e'};">Precisión: ${escaparTextoMapa(precision)}</span>`
    : '';

  const urlRuta = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;

  return `
    <div style="font-size:0.83rem; line-height:1.4; min-width:205px;">
      <strong style="color:#3b0764; font-size:0.92rem;">${escaparTextoMapa(nombre)}</strong><br>
      <span style="color:#ea580c; font-weight:700;">${escaparTextoMapa(etiquetaRol)}</span>${seccion ? ` · <strong>Sec. ${escaparTextoMapa(seccion)}</strong>` : ''}
      ${localidad ? `<div style="color:#4b5563; margin-top:3px;">🏠 ${escaparTextoMapa(localidad)}</div>` : ''}
      ${extraHtml}
      ${telLinks}
      <div>${badgePrec}</div>
      <div style="margin-top:8px;">
        <a href="${urlRuta}" target="_blank" rel="noopener noreferrer"
           style="display:inline-block; background:#6b21a8; color:#ffffff; text-decoration:none; font-weight:700; font-size:0.78rem; padding:5px 10px; border-radius:6px;">
          🚗 Cómo llegar (Google Maps)
        </a>
      </div>
    </div>
  `;
}

function actualizarMarcadoresMapaMiZona() {
  if (!mapaLeafletMiZona || !grupoMarcadoresMiZona) return;

  grupoMarcadoresMiZona.clearLayers();
  marcadoresPorClaveMiZona.clear();

  const badgeContador = document.getElementById('cz-contador-pines-mapa');
  if (!cacheMiZona) {
    if (badgeContador) badgeContador.textContent = '0 ubicados';
    return;
  }

  const verEst = Boolean(document.getElementById('cz-chk-pines-estructura')?.checked);
  const verProm = Boolean(document.getElementById('cz-chk-pines-promotores')?.checked);
  const verSimp = Boolean(document.getElementById('cz-chk-pines-simpatizantes')?.checked);

  let totalPintados = 0;

  // 1. Pines de Estructura (morado)
  if (verEst) {
    const vistosEst = new Set();
    const agregarPinEstructura = (reg, etiquetaExtra = '') => {
      if (!reg || vistosEst.has(reg.id)) return;
      if (reg.lat === null || reg.lng === null || reg.lat === undefined || reg.lng === undefined) return;
      const lat = Number(reg.lat);
      const lng = Number(reg.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      vistosEst.add(reg.id);
      const clave = `est_${reg.id}`;
      const inicial = reg.rol === 'Coordinador Regional'
        ? 'R'
        : (reg.rol === 'Coordinador de Zona' ? 'Z' : (reg.rol === 'Coordinador de Ruta' ? 'T' : 'J'));

      const marker = window.L.marker([lat, lng], {
        icon: crearIconoPinMapa('pin-estructura', inicial)
      }).bindPopup(construirHtmlPopupPersonaMapa({
        nombre: reg.nombre_completo,
        etiquetaRol: `${reg.rol}${etiquetaExtra ? ` (${etiquetaExtra})` : ''}`,
        seccion: reg.seccion_ine || String(reg.seccion || '').split(',')[0].trim(),
        telefono: reg.telefono,
        localidad: reg.localidad,
        lat,
        lng,
        precision: reg.geo_precision
      }));

      marker.addTo(grupoMarcadoresMiZona);
      marcadoresPorClaveMiZona.set(clave, marker);
      totalPintados++;
    };

    agregarPinEstructura(cacheMiZona.coordinador_regional);
    agregarPinEstructura(cacheMiZona.coordinador_zona, `Zona ${cacheMiZona.zona}`);
    (cacheMiZona.rutas || []).forEach(r => {
      agregarPinEstructura(r.coordinador_ruta, `Ruta ${r.ruta}`);
      (r.secciones || []).forEach(s => {
        agregarPinEstructura(s.jefe_seccion, `Ruta ${r.ruta}`);
      });
    });
  }

  // 2. Pines de Promotores (naranja)
  if (verProm) {
    const vistosProm = new Set();
    (cacheMiZona.rutas || []).forEach(r => {
      (r.secciones || []).forEach(s => {
        (s.promotores || []).forEach(p => {
          if (vistosProm.has(p.id)) return;
          if (p.lat === null || p.lng === null || p.lat === undefined || p.lng === undefined) return;
          const lat = Number(p.lat);
          const lng = Number(p.lng);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

          vistosProm.add(p.id);
          const clave = `prom_${p.id}`;
          const marker = window.L.marker([lat, lng], {
            icon: crearIconoPinMapa('pin-promotor', 'P')
          }).bindPopup(construirHtmlPopupPersonaMapa({
            nombre: p.nombre,
            etiquetaRol: `Promotor · Ruta ${r.ruta}`,
            seccion: p.seccion,
            telefono: p.telefono,
            localidad: p.localidad,
            lat,
            lng,
            precision: p.geo_precision
          }));

          marker.addTo(grupoMarcadoresMiZona);
          marcadoresPorClaveMiZona.set(clave, marker);
          totalPintados++;
        });
      });
    });
  }

  // 3. Pines de Simpatizantes (verde, opcional)
  if (verSimp) {
    const listaSimp = Array.isArray(cacheMiZona.simpatizantes_geo) ? cacheMiZona.simpatizantes_geo : [];
    listaSimp.forEach(s => {
      if (s.lat === null || s.lng === null || s.lat === undefined || s.lng === undefined) return;
      const lat = Number(s.lat);
      const lng = Number(s.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const clave = `simp_${s.id}`;
      const extraHtml = s.referencia
        ? `<div style="color:#6b7280; font-size:0.78rem; margin-top:2px;">📣 Ref: ${escaparTextoMapa(s.referencia)}</div>`
        : '';

      const marker = window.L.marker([lat, lng], {
        icon: crearIconoPinMapa('pin-simpatizante', 'S')
      }).bindPopup(construirHtmlPopupPersonaMapa({
        nombre: s.nombre,
        etiquetaRol: s.es_externo ? 'Voto Externo' : (s.asistio ? 'Simpatizante (Asistió)' : 'Simpatizante'),
        seccion: s.seccion,
        telefono: s.telefono,
        localidad: s.localidad,
        lat,
        lng,
        precision: s.geo_precision,
        extraHtml
      }));

      marker.addTo(grupoMarcadoresMiZona);
      marcadoresPorClaveMiZona.set(clave, marker);
      totalPintados++;
    });
  }

  if (badgeContador) {
    badgeContador.textContent = `${totalPintados} ubicado${totalPintados === 1 ? '' : 's'}`;
  }
}

function renderizarMapaMiZona() {
  const cajaEstado = document.getElementById('cz-mapa-estado');
  if (!inicializarMapaLeafletSiHaceFalta()) {
    mostrarEstadoINE('mapaMiZona', 'La librería de mapas aún está cargando. Recarga en unos segundos.', 'alerta');
    return;
  }

  actualizarBotonesCapaBaseMiZona();

  setTimeout(() => {
    if (mapaLeafletMiZona) mapaLeafletMiZona.invalidateSize();
  }, 160);

  if (capaGeoJSONMiZona) {
    mapaLeafletMiZona.removeLayer(capaGeoJSONMiZona);
    capaGeoJSONMiZona = null;
  }
  capasPorSeccionMapa.clear();

  if (!cacheGeoJSONMapa || !Array.isArray(cacheGeoJSONMapa.features) || cacheGeoJSONMapa.features.length === 0) {
    mostrarEstadoINE(
      'mapaMiZona',
      'Cartografía GeoJSON pendiente: el administrador puede subir el archivo .geojson de las 60 secciones de Cunduacán en "Armado de Zonas" para activar los polígonos y el zoom automático.',
      'alerta'
    );
    mapaLeafletMiZona.setView(CENTRO_CUNDUACAN, 12);
    actualizarMarcadoresMapaMiZona();
    return;
  }

  if (cajaEstado) cajaEstado.classList.add('oculto');

  capaGeoJSONMiZona = window.L.geoJSON(cacheGeoJSONMapa, {
    style: estiloPoligonoSeccionMiZona,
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
          ? `<br><strong>Promotores (${info.promotores.length}):</strong><br>${info.promotores.slice(0, 6).map(p => `• ${escaparTextoMapa(p.nombre)}`).join('<br>')}${info.promotores.length > 6 ? `<br><em>...y ${info.promotores.length - 6} más</em>` : ''}`
          : '<br><strong>Promotores:</strong> 0';

        layer.bindPopup(`
          <div style="font-size:0.84rem; line-height:1.4;">
            <strong style="color:#581c87; font-size:0.95rem;">Sección ${sec} · Ruta ${info.ruta}</strong><br>
            <strong>Coord. Ruta:</strong> ${escaparTextoMapa(coordRutaNom)}<br>
            <strong>Jefe de Sección:</strong> ${escaparTextoMapa(jefeNom)}
            ${listaProms}
          </div>
        `);
      } else {
        layer.bindTooltip(`Sección ${sec} (Otra zona)`, { sticky: true });
      }
    }
  }).addTo(mapaLeafletMiZona);

  actualizarMarcadoresMapaMiZona();
  enfocarMapaZonaCompleta();
}

function enfocarMapaZonaCompleta() {
  if (!mapaLeafletMiZona || !cacheMiZona) return;
  seccionResaltadaMapa = null;

  const selRuta = document.getElementById('cz-mapa-filtro-ruta');
  const selSec = document.getElementById('cz-mapa-filtro-seccion');
  if (selRuta) selRuta.value = '';
  if (selSec) selSec.value = '';

  if (capaGeoJSONMiZona) {
    capaGeoJSONMiZona.setStyle(estiloPoligonoSeccionMiZona);
  }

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

  if (capaGeoJSONMiZona) {
    capaGeoJSONMiZona.setStyle(estiloPoligonoSeccionMiZona);
  }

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
    if (capaGeoJSONMiZona) capaGeoJSONMiZona.setStyle(estiloPoligonoSeccionMiZona);
    entry.layer.setStyle(estiloPoligonoResaltadoMiZona(entry.info));
    mapaLeafletMiZona.fitBounds(entry.layer.getBounds(), { padding: [40, 40], maxZoom: 15 });
    entry.layer.openPopup();
  }
}

function verSeccionEnMapa(sec) {
  if (window.innerWidth <= 860) {
    cambiarTabMovilMiZona('mapa');
  }
  const cardMapa = document.getElementById('card-mapa-mi-zona');
  const selSec = document.getElementById('cz-mapa-filtro-seccion');
  if (selSec) selSec.value = sec;
  if (cardMapa && !mapaFullscreenActivo) {
    cardMapa.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  setTimeout(() => {
    if (mapaLeafletMiZona) mapaLeafletMiZona.invalidateSize();
    enfocarMapaPorSeccion();
  }, 220);
}

function verRutaEnMapa(rutaNum) {
  if (window.innerWidth <= 860) {
    cambiarTabMovilMiZona('mapa');
  }
  const cardMapa = document.getElementById('card-mapa-mi-zona');
  const selRuta = document.getElementById('cz-mapa-filtro-ruta');
  if (selRuta) selRuta.value = String(rutaNum);
  if (cardMapa && !mapaFullscreenActivo) {
    cardMapa.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  setTimeout(() => {
    if (mapaLeafletMiZona) mapaLeafletMiZona.invalidateSize();
    enfocarMapaPorRuta();
  }, 220);
}

function enfocarPinEnMapa(clavePin, lat, lng) {
  if (window.innerWidth <= 860) {
    cambiarTabMovilMiZona('mapa');
  }
  // Asegurar encendida la capa correspondiente
  if (clavePin.startsWith('est_')) {
    const chk = document.getElementById('cz-chk-pines-estructura');
    if (chk && !chk.checked) { chk.checked = true; actualizarMarcadoresMapaMiZona(); }
  } else if (clavePin.startsWith('prom_')) {
    const chk = document.getElementById('cz-chk-pines-promotores');
    if (chk && !chk.checked) { chk.checked = true; actualizarMarcadoresMapaMiZona(); }
  }

  const cardMapa = document.getElementById('card-mapa-mi-zona');
  if (cardMapa && !mapaFullscreenActivo) {
    cardMapa.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  setTimeout(() => {
    if (!mapaLeafletMiZona) return;
    mapaLeafletMiZona.invalidateSize();
    mapaLeafletMiZona.setView([lat, lng], 17, { animate: true });
    const marker = marcadoresPorClaveMiZona.get(clavePin);
    if (marker) marker.openPopup();
  }, 220);
}

// ==========================================
// GEOLOCALIZACIÓN HÍBRIDA PARA FORMULARIOS (DIRECCIÓN + GPS + PIN ARRASTRABLE)
// ==========================================
const MAPA_IDS_GEO_FORM = {
  simpatizante: {
    titulo: 'Ubicación del Simpatizante',
    lat: 'simp-lat',
    lng: 'simp-lng',
    precision: 'simp-geo-precision',
    estado: 'estado-geo-simpatizante',
    btnLimpiar: 'btn-limpiar-geo-simpatizante',
    direccion: 'simp-localidad',
    seccion: 'simp-seccion',
    municipio: null
  },
  promotor: {
    titulo: 'Ubicación del Promotor',
    lat: 'prom-lat',
    lng: 'prom-lng',
    precision: 'prom-geo-precision',
    estado: 'estado-geo-promotor',
    btnLimpiar: 'btn-limpiar-geo-promotor',
    direccion: 'prom-localidad',
    seccion: 'prom-seccion',
    municipio: null
  },
  estructura: {
    titulo: 'Ubicación del Integrante de Estructura',
    lat: 'est-lat',
    lng: 'est-lng',
    precision: 'est-geo-precision',
    estado: 'estado-geo-estructura',
    btnLimpiar: 'btn-limpiar-geo-estructura',
    direccion: 'est-localidad',
    seccion: 'est-seccion-principal',
    municipio: 'est-municipio'
  }
};

function establecerUbicacionEnFormulario(tipo, lat, lng, precision = 'MANUAL') {
  const cfg = MAPA_IDS_GEO_FORM[tipo];
  if (!cfg) return;

  const latEl = document.getElementById(cfg.lat);
  const lngEl = document.getElementById(cfg.lng);
  const precEl = document.getElementById(cfg.precision);

  const latNum = (lat !== null && lat !== undefined && String(lat).trim() !== '') ? Number(lat) : null;
  const lngNum = (lng !== null && lng !== undefined && String(lng).trim() !== '') ? Number(lng) : null;

  if (latNum !== null && lngNum !== null && Number.isFinite(latNum) && Number.isFinite(lngNum)) {
    if (latEl) latEl.value = latNum.toFixed(6);
    if (lngEl) lngEl.value = lngNum.toFixed(6);
    if (precEl) precEl.value = precision || 'MANUAL';
  } else {
    if (latEl) latEl.value = '';
    if (lngEl) lngEl.value = '';
    if (precEl) precEl.value = '';
  }

  actualizarEstadoGeoFormulario(tipo);
}

function obtenerUbicacionDeFormulario(tipo) {
  const cfg = MAPA_IDS_GEO_FORM[tipo];
  if (!cfg) return { lat: null, lng: null, geo_precision: '' };

  const latRaw = document.getElementById(cfg.lat)?.value || '';
  const lngRaw = document.getElementById(cfg.lng)?.value || '';
  const precRaw = document.getElementById(cfg.precision)?.value || '';

  const lat = latRaw.trim() !== '' ? Number(latRaw) : null;
  const lng = lngRaw.trim() !== '' ? Number(lngRaw) : null;
  if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { lat: null, lng: null, geo_precision: '' };
  }
  return { lat, lng, geo_precision: precRaw || 'MANUAL' };
}

function actualizarEstadoGeoFormulario(tipo, mensajePersonalizado = '', colorPersonalizado = '') {
  const cfg = MAPA_IDS_GEO_FORM[tipo];
  if (!cfg) return;

  const estadoEl = document.getElementById(cfg.estado);
  const btnLimpiar = document.getElementById(cfg.btnLimpiar);
  const { lat, lng, geo_precision } = obtenerUbicacionDeFormulario(tipo);

  if (mensajePersonalizado) {
    if (estadoEl) {
      estadoEl.textContent = mensajePersonalizado;
      estadoEl.style.color = colorPersonalizado || '#6b21a8';
    }
    return;
  }

  if (lat !== null && lng !== null) {
    if (estadoEl) {
      estadoEl.textContent = `✓ Guardado (${lat.toFixed(5)}, ${lng.toFixed(5)}) · Precisión: ${geo_precision || 'MANUAL'}`;
      estadoEl.style.color = '#15803d';
    }
    if (btnLimpiar) btnLimpiar.classList.remove('oculto');
  } else {
    if (estadoEl) {
      estadoEl.textContent = 'Sin coordenadas guardadas';
      estadoEl.style.color = '#6b7280';
    }
    if (btnLimpiar) btnLimpiar.classList.add('oculto');
  }
}

function limpiarUbicacionFormulario(tipo) {
  establecerUbicacionEnFormulario(tipo, null, null, '');
}

function obtenerCentroSeccionGeoJSON(seccion) {
  const secNorm = String(seccion || '').replace(/\D/g, '').padStart(4, '0');
  if (!secNorm || !cacheGeoJSONMapa || !Array.isArray(cacheGeoJSONMapa.features)) return null;
  const feature = cacheGeoJSONMapa.features.find(
    f => String(f.properties?.SECCION || '').padStart(4, '0') === secNorm
  );
  if (!feature || typeof window.L === 'undefined') return null;
  try {
    const tmp = window.L.geoJSON(feature);
    const bounds = tmp.getBounds();
    if (bounds && bounds.isValid()) {
      const c = bounds.getCenter();
      return { lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)), bounds };
    }
  } catch (_) {}
  return null;
}

async function ubicarPorDireccionEnFormulario(tipo) {
  const cfg = MAPA_IDS_GEO_FORM[tipo];
  if (!cfg) return;

  const direccion = String(document.getElementById(cfg.direccion)?.value || '').trim();
  const municipio = cfg.municipio ? String(document.getElementById(cfg.municipio)?.value || 'CUNDUACAN').trim() : 'CUNDUACAN';
  const seccion = String(document.getElementById(cfg.seccion)?.value || '').trim();

  if (!direccion) {
    abrirSelectorUbicacionFormulario(tipo);
    return;
  }

  actualizarEstadoGeoFormulario(tipo, 'Buscando dirección en Cunduacán, Tabasco...', '#6b21a8');

  try {
    const params = new URLSearchParams({ q: direccion, municipio });
    const res = await fetch(`/api/mapa/geocodificar?${params.toString()}`);
    const data = await res.json().catch(() => ({}));

    if (res.ok && data.ok && data.lat && data.lng) {
      establecerUbicacionEnFormulario(tipo, data.lat, data.lng, data.precision || 'DIRECCION');
      return;
    }

    // Respaldo: abrir modal satelital centrado en la sección para ajuste manual
    actualizarEstadoGeoFormulario(
      tipo,
      'No se halló la calle exacta; ajusta el pin sobre el mapa satelital.',
      '#b45309'
    );
    await abrirSelectorUbicacionFormulario(tipo, {
      avisoInicial: 'No se encontró la calle exacta en el callejero. Arrastra el pin hasta el domicilio sobre la vista satelital.',
      seccionFallback: seccion
    });
  } catch (err) {
    console.error('Error geocodificando:', err);
    actualizarEstadoGeoFormulario(tipo, 'Sin conexión para buscar calle; usa GPS o pin manual.', '#b45309');
  }
}

function tomarGPSEnFormulario(tipo) {
  if (!('geolocation' in navigator)) {
    alert('Tu navegador no soporta geolocalización GPS.');
    return;
  }

  actualizarEstadoGeoFormulario(tipo, 'Obteniendo ubicación GPS exacta del dispositivo...', '#6b21a8');

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      establecerUbicacionEnFormulario(tipo, pos.coords.latitude, pos.coords.longitude, 'GPS');
    },
    (err) => {
      console.warn('Error GPS:', err);
      actualizarEstadoGeoFormulario(
        tipo,
        'No se pudo obtener GPS (verifica permisos de ubicación). Puedes colocar el pin en el mapa.',
        '#b91c1c'
      );
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
}

// ==========================================
// MODAL SELECTOR DE UBICACIÓN CON PIN ARRASTRABLE
// ==========================================
function mostrarEstadoModalGeo(mensaje, tipo = 'info') {
  const caja = document.getElementById('geo-modal-estado');
  if (!caja) return;
  if (!mensaje) {
    caja.classList.add('oculto');
    return;
  }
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

function actualizarTextoCoordsModalGeo() {
  const lbl = document.getElementById('geo-modal-coords-texto');
  if (!lbl) return;
  if (!pinTemporalModalGeo) {
    lbl.textContent = 'Toca el mapa para colocar el pin';
    return;
  }
  lbl.textContent = `${pinTemporalModalGeo.lat.toFixed(6)}, ${pinTemporalModalGeo.lng.toFixed(6)} (${pinTemporalModalGeo.precision})`;
}

function colocarPinEnModalGeo(lat, lng, precision = 'MANUAL', hacerZoom = false, zoomNivel = 17) {
  if (!mapaSelectorGeo || typeof window.L === 'undefined') return;
  const latNum = Number(Number(lat).toFixed(6));
  const lngNum = Number(Number(lng).toFixed(6));
  pinTemporalModalGeo = { lat: latNum, lng: lngNum, precision };

  if (!marcadorPinModalGeo) {
    marcadorPinModalGeo = window.L.marker([latNum, lngNum], { draggable: true }).addTo(mapaSelectorGeo);
    marcadorPinModalGeo.on('dragend', () => {
      const pos = marcadorPinModalGeo.getLatLng();
      pinTemporalModalGeo = {
        lat: Number(pos.lat.toFixed(6)),
        lng: Number(pos.lng.toFixed(6)),
        precision: 'MANUAL'
      };
      actualizarTextoCoordsModalGeo();
    });
  } else {
    marcadorPinModalGeo.setLatLng([latNum, lngNum]);
  }

  if (hacerZoom) {
    mapaSelectorGeo.setView([latNum, lngNum], zoomNivel);
  }
  actualizarTextoCoordsModalGeo();
}

function cambiarCapaMapaModal(tipo) {
  const destino = ['calles', 'satelite', 'hibrido'].includes(tipo) ? tipo : 'hibrido';
  capaBaseModalActiva = destino;

  const mapaBtns = {
    calles: document.getElementById('btn-geo-capa-calles'),
    satelite: document.getElementById('btn-geo-capa-satelite'),
    hibrido: document.getElementById('btn-geo-capa-hibrido')
  };
  Object.entries(mapaBtns).forEach(([clave, btn]) => {
    if (!btn) return;
    const activo = capaBaseModalActiva === clave;
    btn.classList.toggle('btn-morado', activo);
    btn.classList.toggle('btn-gris', !activo);
  });

  if (!mapaSelectorGeo || !capasBaseModalGeo) return;
  Object.values(capasBaseModalGeo).forEach(layer => {
    if (mapaSelectorGeo.hasLayer(layer)) {
      mapaSelectorGeo.removeLayer(layer);
    }
  });
  capasBaseModalGeo[destino].addTo(mapaSelectorGeo);
}

async function abrirSelectorUbicacionFormulario(tipo, opciones = {}) {
  const cfg = MAPA_IDS_GEO_FORM[tipo];
  const modal = document.getElementById('modal-selector-ubicacion');
  if (!cfg || !modal) return;

  if (typeof window.L === 'undefined') {
    alert('La librería de mapas aún está cargando. Intenta en un segundo.');
    return;
  }

  destinoGeoModalActual = tipo;
  if (!cacheGeoJSONMapa && typeof verificarEstadoGeoJSON === 'function') {
    await verificarEstadoGeoJSON();
  }

  const titEl = document.getElementById('geo-modal-titulo');
  const inpBusq = document.getElementById('geo-modal-busqueda');
  const direccionActual = String(document.getElementById(cfg.direccion)?.value || '').trim();
  const seccionActual = String(opciones.seccionFallback || document.getElementById(cfg.seccion)?.value || '').replace(/\D/g, '').padStart(4, '0');

  if (titEl) titEl.textContent = `📍 ${cfg.titulo}${seccionActual && seccionActual !== '0000' ? ` · Sec. ${seccionActual}` : ''}`;
  if (inpBusq) inpBusq.value = direccionActual;

  modal.classList.remove('oculto');
  mostrarEstadoModalGeo(opciones.avisoInicial || '', opciones.avisoInicial ? 'alerta' : 'info');

  if (!mapaSelectorGeo) {
    mapaSelectorGeo = window.L.map('mapa-selector-ubicacion', {
      center: CENTRO_CUNDUACAN,
      zoom: 13
    });
    capasBaseModalGeo = crearCapasBaseLeaflet();
    capasBaseModalGeo[capaBaseModalActiva].addTo(mapaSelectorGeo);
    mapaSelectorGeo.on('click', (ev) => {
      colocarPinEnModalGeo(ev.latlng.lat, ev.latlng.lng, 'MANUAL', false);
      mostrarEstadoModalGeo('Pin actualizado manualmente. Puedes arrastrarlo para mayor precisión.', 'ok');
    });
  }

  cambiarCapaMapaModal(capaBaseModalActiva);

  // Dibujar contorno de referencia de la sección electoral si hay GeoJSON cargado
  if (capaGeoJSONModalGeo) {
    mapaSelectorGeo.removeLayer(capaGeoJSONModalGeo);
    capaGeoJSONModalGeo = null;
  }
  if (cacheGeoJSONMapa && Array.isArray(cacheGeoJSONMapa.features)) {
    capaGeoJSONModalGeo = window.L.geoJSON(cacheGeoJSONMapa, {
      style: (feature) => {
        const sec = String(feature.properties?.SECCION || '').padStart(4, '0');
        const esPropia = seccionActual && seccionActual !== '0000' && sec === seccionActual;
        return {
          color: esPropia ? '#fde047' : 'rgba(255,255,255,0.4)',
          weight: esPropia ? 3 : 1,
          fillColor: esPropia ? '#7e22ce' : '#ffffff',
          fillOpacity: esPropia ? 0.16 : 0.02
        };
      }
    }).addTo(mapaSelectorGeo);
  }

  const existente = obtenerUbicacionDeFormulario(tipo);
  setTimeout(() => {
    if (!mapaSelectorGeo) return;
    mapaSelectorGeo.invalidateSize();

    if (existente.lat !== null && existente.lng !== null) {
      colocarPinEnModalGeo(existente.lat, existente.lng, existente.geo_precision || 'MANUAL', true, 17);
    } else {
      const centroSec = obtenerCentroSeccionGeoJSON(seccionActual);
      if (centroSec) {
        colocarPinEnModalGeo(centroSec.lat, centroSec.lng, 'SECCION', false);
        mapaSelectorGeo.fitBounds(centroSec.bounds, { padding: [30, 30], maxZoom: 16 });
      } else {
        colocarPinEnModalGeo(CENTRO_CUNDUACAN[0], CENTRO_CUNDUACAN[1], 'MANUAL', true, 13);
      }
    }
  }, 150);
}

async function buscarDireccionEnModalUbicacion() {
  const q = String(document.getElementById('geo-modal-busqueda')?.value || '').trim();
  if (!q) {
    mostrarEstadoModalGeo('Escribe una calle, colonia o ranchería para buscar.', 'alerta');
    return;
  }

  const cfg = MAPA_IDS_GEO_FORM[destinoGeoModalActual];
  const municipio = cfg && cfg.municipio
    ? String(document.getElementById(cfg.municipio)?.value || 'CUNDUACAN').trim()
    : 'CUNDUACAN';

  mostrarEstadoModalGeo('Buscando ubicación en Cunduacán, Tabasco...', 'info');
  try {
    const params = new URLSearchParams({ q, municipio });
    const res = await fetch(`/api/mapa/geocodificar?${params.toString()}`);
    const data = await res.json().catch(() => ({}));

    if (res.ok && data.ok && data.lat && data.lng) {
      colocarPinEnModalGeo(data.lat, data.lng, data.precision || 'DIRECCION', true, data.precision === 'DIRECCION' ? 17 : 15);
      mostrarEstadoModalGeo(
        `✓ Ubicado (${data.precision}): ${data.display_name || q}. Puedes arrastrar el pin para afinar la casa exacta.`,
        'ok'
      );
    } else {
      mostrarEstadoModalGeo(
        data.error || 'No se encontró esa calle. Toca directamente sobre la imagen satelital para colocar el pin.',
        'alerta'
      );
    }
  } catch {
    mostrarEstadoModalGeo('Error de conexión al buscar la dirección. Coloca el pin manualmente en el mapa.', 'error');
  }
}

function tomarGPSEnModalUbicacion() {
  if (!('geolocation' in navigator)) {
    mostrarEstadoModalGeo('Tu dispositivo no soporta GPS desde el navegador.', 'error');
    return;
  }
  mostrarEstadoModalGeo('Obteniendo señal GPS del dispositivo...', 'info');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      colocarPinEnModalGeo(pos.coords.latitude, pos.coords.longitude, 'GPS', true, 18);
      mostrarEstadoModalGeo('✓ Ubicación GPS exacta capturada.', 'ok');
    },
    () => {
      mostrarEstadoModalGeo('No se pudo leer el GPS (revisa permisos de ubicación del navegador).', 'error');
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
}

function confirmarUbicacionModal() {
  if (!destinoGeoModalActual || !pinTemporalModalGeo) {
    cerrarModalSelectorUbicacion();
    return;
  }
  establecerUbicacionEnFormulario(
    destinoGeoModalActual,
    pinTemporalModalGeo.lat,
    pinTemporalModalGeo.lng,
    pinTemporalModalGeo.precision
  );
  cerrarModalSelectorUbicacion();
}

function cerrarModalSelectorUbicacion() {
  const modal = document.getElementById('modal-selector-ubicacion');
  if (modal) modal.classList.add('oculto');
  destinoGeoModalActual = null;
}

// ==========================================
// EXPORTACIÓN PDF DE MI ZONA
// ==========================================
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