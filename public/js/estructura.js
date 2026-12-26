// ==========================================
// 4B. ESTRUCTURA PRINCIPAL: BLOQUEO ANTI-DUPLICADOS POR ROL, ZONA, RUTA, SECCIÓN, GEOLOCALIZACIÓN Y ENLACE DE UBICACIÓN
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

// ==========================================
// ENLACE PÚBLICO DE UBICACIÓN PARA INTEGRANTES DE ESTRUCTURA PRINCIPAL
// ==========================================
function obtenerEnlaceUbicacionEstructura(reg) {
  if (!reg || !reg.token_ubicacion) return '';
  return `${window.location.origin}/?ubicar-estructura=${encodeURIComponent(reg.token_ubicacion)}`;
}

function pedirUbicacionEstructuraWA(id) {
  const e = cacheEstructura.find(item => Number(item.id) === Number(id));
  if (!e) return;
  const enlace = obtenerEnlaceUbicacionEstructura(e);
  if (!enlace) {
    alert('Recarga la lista de estructura para generar el enlace de ubicación de este integrante.');
    return;
  }

  const nombre = `${e.nombres || ''} ${e.apellidos || ''}`.trim() || 'integrante';
  const msg = `Hola ${nombre}, te comparto tu enlace personal de Cunduacán 2027 para registrar tu punto en el mapa de la estructura territorial: ${enlace}`;
  let tel = String(e.telefono || '').replace(/\D/g, '');
  if (tel.length === 12 && tel.startsWith('52')) tel = tel.slice(2);
  if (tel.length === 13 && tel.startsWith('521')) tel = tel.slice(3);

  const urlWA = tel.length === 10
    ? `https://wa.me/52${tel}?text=${encodeURIComponent(msg)}`
    : `https://wa.me/?text=${encodeURIComponent(msg)}`;

  window.open(urlWA, '_blank', 'noopener,noreferrer');
}

function copiarEnlaceUbicacionEstructura(id, btnEl) {
  const e = cacheEstructura.find(item => Number(item.id) === Number(id));
  if (!e) return;
  const enlace = obtenerEnlaceUbicacionEstructura(e);
  if (!enlace) {
    alert('Recarga la lista de estructura para generar el enlace de ubicación.');
    return;
  }

  if (typeof copiarEnlaceTexto === 'function') {
    copiarEnlaceTexto(enlace, btnEl);
    return;
  }

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(enlace).then(() => {
      if (!btnEl) return;
      const orig = btnEl.textContent;
      btnEl.textContent = '✓';
      setTimeout(() => { btnEl.textContent = orig; }, 1500);
    }).catch(() => prompt('Copia este enlace de ubicación:', enlace));
  } else {
    prompt('Copia este enlace de ubicación:', enlace);
  }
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
    const tienePin = e.lat !== null && e.lng !== null && e.lat !== undefined && e.lng !== undefined;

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

    const botonesUbicacionHtml = e.token_ubicacion
      ? `<button type="button" class="btn btn-sm btn-morado" onclick="pedirUbicacionEstructuraWA(${e.id})" title="${tienePin ? 'Enviar enlace para actualizar ubicación por WhatsApp' : 'Enviar enlace de ubicación por WhatsApp'}">📲 ${tienePin ? 'Reubicar' : 'Ubicación'}</button>
         <button type="button" class="btn btn-sm btn-gris" onclick="copiarEnlaceUbicacionEstructura(${e.id}, this)" title="Copiar enlace de ubicación">🔗</button>`
      : '';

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
        <td>
          ${e.telefono || '-'}${tienePin ? ` <span class="badge badge-verde" style="font-size:0.7rem;" title="Ubicado en mapa (${e.geo_precision || 'PIN'})">📍</span>` : ''}
          <br><small style="color:#6b7280;">${e.correo || e.localidad || ''}</small>
        </td>
        <td>${supHtml}</td>
        <td class="no-print">
          <div style="display:flex; gap:4px; flex-wrap:wrap;">
            ${botonesUbicacionHtml}
            <button type="button" class="btn btn-sm btn-verde" onclick="descargarCedulaPDFPorId(${e.id})" title="Descargar Cédula PDF">📄 Cédula</button>
            <button type="button" class="btn btn-sm btn-editar" onclick="editarEstructura(${e.id})">Editar</button>
            <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarEstructura(${e.id})">Eliminar</button>
          </div>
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
  const geo = typeof obtenerUbicacionDeFormulario === 'function'
    ? obtenerUbicacionDeFormulario('estructura')
    : { lat: null, lng: null, geo_precision: '' };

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
    codigo_postal: document.getElementById('est-cp').value,
    lat: geo.lat,
    lng: geo.lng,
    geo_precision: geo.geo_precision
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

  if (typeof establecerUbicacionEnFormulario === 'function') {
    establecerUbicacionEnFormulario('estructura', e.lat, e.lng, e.geo_precision || '');
  }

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
  if (typeof limpiarUbicacionFormulario === 'function') {
    limpiarUbicacionFormulario('estructura');
  }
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