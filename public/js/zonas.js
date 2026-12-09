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