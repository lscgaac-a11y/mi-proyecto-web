// ==========================================
// 6. JORNADA ELECTORAL (CASILLAS, INCIDENCIAS Y CÓMPUTO DE ACTAS)
// ==========================================
const CLAVE_CACHE_JE_CASILLAS = 'territorial_cache_je_casillas_v1';
const CLAVE_CACHE_JE_INCIDENCIAS = 'territorial_cache_je_incidencias_v1';
const CLAVE_CACHE_JE_ACTAS = 'territorial_cache_je_actas_v1';

let cacheJornadaCasillas = [];
let cacheJornadaIncidencias = [];
let cacheJornadaActas = [];
let tabJornadaActiva = 'casillas';
let eventosJornadaConfigurados = false;

function normalizarSeccionJE(sec) {
  const limpio = String(sec || '').replace(/\D/g, '').trim();
  return limpio ? limpio.padStart(4, '0') : '';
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

function cambiarSubtabOperadorCasilla(subtab) {
  const bloqueLista = document.getElementById('pl-bloque-operativo');
  const bloqueInc = document.getElementById('pl-bloque-incidencia');
  const bloqueCierre = document.getElementById('pl-bloque-cierre');

  const btnLista = document.getElementById('pl-subtab-lista');
  const btnInc = document.getElementById('pl-subtab-incidencia');
  const btnCierre = document.getElementById('pl-subtab-cierre');

  if (bloqueLista) bloqueLista.classList.toggle('oculto', subtab !== 'lista');
  if (bloqueInc) bloqueInc.classList.toggle('oculto', subtab !== 'incidencia');
  if (bloqueCierre) bloqueCierre.classList.toggle('oculto', subtab !== 'cierre');

  [
    [btnLista, subtab === 'lista'],
    [btnInc, subtab === 'incidencia'],
    [btnCierre, subtab === 'cierre']
  ].forEach(([btn, activo]) => {
    if (!btn) return;
    btn.classList.toggle('btn-morado', activo);
    btn.classList.toggle('btn-gris', !activo);
  });

  if (subtab === 'cierre') {
    const inpHora = document.getElementById('pl-cie-hora');
    if (inpHora && !inpHora.value) {
      inpHora.value = new Date().toLocaleTimeString('es-MX', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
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
  const confirmados = obtenerConfirmadosPaseListaPorSeccion(secNorm, casTipo);
  const dif = votosPropios - confirmados;
  const textoDif = dif > 0 ? `+${dif}` : `${dif}`;

  box.innerHTML = `
    <strong>Comparativa · Sección ${secNorm || '----'}${casTipo ? ` (${casTipo})` : ''}:</strong>
    Votos Propios en Acta: <strong>${votosPropios}</strong> ·
    Confirmados en Pase de Lista: <strong>${confirmados}</strong> ·
    Diferencia (Δ): <strong style="color:${dif >= 0 ? '#15803d' : '#b45309'};">${textoDif}</strong>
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

  const payload = {
    seccion,
    casilla_tipo: casillaTipo,
    tipo: document.getElementById('pl-inc-tipo')?.value || 'OTRA INCIDENCIA',
    gravedad: document.getElementById('pl-inc-gravedad')?.value || 'MEDIA',
    descripcion,
    escrito_protesta: Boolean(document.getElementById('pl-inc-protesta')?.checked),
    estado: 'ABIERTA',
    reportado_por: usuarioActual?.usuario || 'pase_lista'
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
      cacheJornadaIncidencias = aplicarColaOfflineIncidencias(leerCacheLocalDatos(CLAVE_CACHE_JE_INCIDENCIAS));
      actualizarKPIsJornada();
      renderizarIncidenciasJornada();
      mostrarEstadoJornada(
        'pl-inc-estado',
        `📡 Sin internet: incidencia guardada en el dispositivo para sincronizar.`,
        'alerta'
      );
    } else {
      mostrarEstadoJornada('pl-inc-estado', 'Error de conexión al guardar la incidencia.', 'error');
    }
  }
}

async function guardarCierreYActaOperador(e) {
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
    capturado_por: usuarioActual?.usuario || 'pase_lista'
  };

  const payloadCasilla = {
    seccion,
    tipo: casillaTipo,
    estado: 'CERRADA',
    hora_cierre: horaCierre,
    ubicacion: casillaActiva?.ubicacion || '',
    lista_nominal: casillaActiva?.lista_nominal || 0,
    rc_nombre: casillaActiva?.rc_nombre || '',
    rg_nombre: casillaActiva?.rg_nombre || '',
    hora_instalacion: casillaActiva?.hora_instalacion || ''
  };

  try {
    const [resActa, resCas] = await Promise.all([
      fetch('/api/jornada/actas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadActa)
      }),
      fetch('/api/jornada/casillas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadCasilla)
      })
    ]);

    if (!resActa.ok || !resCas.ok) {
      mostrarEstadoJornada('pl-cie-estado', 'No se pudo guardar el cierre o el acta final.', 'error');
      return;
    }

    if (typeof guardarCasillaActivaOperador === 'function') {
      guardarCasillaActivaOperador({
        ...(casillaActiva || {}),
        seccion,
        tipo: casillaTipo,
        estado: 'CERRADA',
        hora_cierre: horaCierre
      });
      if (typeof refrescarFlujoOperadorCasilla === 'function') refrescarFlujoOperadorCasilla();
    }

    actualizarComparativaCierreOperador();
    mostrarEstadoJornada(
      'pl-cie-estado',
      `✓ Casilla ${seccion} (${casillaTipo}) marcada como CERRADA (${horaCierre}) y acta guardada.`,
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
      encolarAccionOffline({
        tipo: 'je_casilla_nueva',
        url: '/api/jornada/casillas',
        method: 'POST',
        body: payloadCasilla
      });

      if (typeof guardarCasillaActivaOperador === 'function') {
        guardarCasillaActivaOperador({
          ...(casillaActiva || {}),
          seccion,
          tipo: casillaTipo,
          estado: 'CERRADA',
          hora_cierre: horaCierre
        });
        if (typeof refrescarFlujoOperadorCasilla === 'function') refrescarFlujoOperadorCasilla();
      }

      cacheJornadaActas = aplicarColaOfflineActas(leerCacheLocalDatos(CLAVE_CACHE_JE_ACTAS));
      cacheJornadaCasillas = aplicarColaOfflineCasillas(leerCacheLocalDatos(CLAVE_CACHE_JE_CASILLAS));
      actualizarKPIsJornada();
      renderizarActasJornada();
      renderizarCasillasJornada();
      actualizarComparativaCierreOperador();

      mostrarEstadoJornada(
        'pl-cie-estado',
        `📡 Sin internet: cierre y acta de Sección ${seccion} (${casillaTipo}) guardados en el equipo para sincronizar.`,
        'alerta'
      );
    } else {
      mostrarEstadoJornada('pl-cie-estado', 'Error de conexión al guardar cierre y acta.', 'error');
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

  const formApPl = document.getElementById('form-pl-apertura-casilla');
  if (formApPl) formApPl.addEventListener('submit', guardarAperturaCasillaOperador);

  const formCas = document.getElementById('form-je-casilla');
  if (formCas) formCas.addEventListener('submit', guardarCasillaJornada);

  const formInc = document.getElementById('form-je-incidencia');
  if (formInc) formInc.addEventListener('submit', guardarIncidenciaJornada);

  const formAct = document.getElementById('form-je-acta');
  if (formAct) formAct.addEventListener('submit', guardarActaJornada);
}

function aplicarColaOfflineCasillas(listaServidor) {
  const cola = obtenerColaOffline();
  const base = (listaServidor || []).map(x => ({ ...x }));

  cola.forEach((accion, idx) => {
    if (accion.tipo === 'je_casilla_nueva') {
      const sec = normalizarSeccionJE(accion.body?.seccion);
      const tipo = String(accion.body?.tipo || 'B1').toUpperCase();
      const idxExist = base.findIndex(c => normalizarSeccionJE(c.seccion) === sec && String(c.tipo).toUpperCase() === tipo);
      const nuevo = {
        id: idxExist !== -1 ? base[idxExist].id : `offline_cas_${accion.uid || idx}`,
        ...accion.body,
        seccion: sec,
        tipo,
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

  const payload = {
    seccion,
    tipo: document.getElementById('je-cas-tipo')?.value || 'B1',
    estado: document.getElementById('je-cas-estado')?.value || 'PENDIENTE',
    lista_nominal: Number(document.getElementById('je-cas-lista')?.value) || 0,
    rc_nombre: String(document.getElementById('je-cas-rc')?.value || '').trim().toUpperCase(),
    rg_nombre: String(document.getElementById('je-cas-rg')?.value || '').trim().toUpperCase(),
    hora_instalacion: String(document.getElementById('je-cas-hora-inst')?.value || '').trim(),
    hora_cierre: String(document.getElementById('je-cas-hora-cie')?.value || '').trim(),
    ubicacion: String(document.getElementById('je-cas-ubicacion')?.value || '').trim().toUpperCase(),
    observaciones: String(document.getElementById('je-cas-obs')?.value || '').trim()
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
      cacheJornadaCasillas = aplicarColaOfflineCasillas(leerCacheLocalDatos(CLAVE_CACHE_JE_CASILLAS));
      actualizarKPIsJornada();
      renderizarCasillasJornada();
      mostrarEstadoJornada(
        'je-estado-casilla',
        `📡 Sin internet: casilla ${payload.seccion} (${payload.tipo}) guardada localmente para sincronizar.`,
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
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:#6b7280; padding:14px;">No hay casillas registradas con este filtro.</td></tr>';
    return;
  }

  tbody.innerHTML = filtradas.map(c => {
    const badgeEst = c.estado === 'CERRADA'
      ? '<span class="badge badge-morado">Cerrada</span>'
      : (c.estado === 'INSTALADA'
          ? '<span class="badge badge-verde">Instalada</span>'
          : '<span class="badge badge-ambar">Pendiente</span>');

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
          RC: ${c.rc_nombre || '-'}<br>
          RG: ${c.rg_nombre || '-'}
        </td>
        <td>${c.ubicacion || '-'}</td>
        <td>
          ${c.estado === 'PENDIENTE'
            ? `<button type="button" class="btn btn-sm btn-verde" onclick="cambiarEstadoCasillaRapido('${c.id}', 'INSTALADA')">✓ Instalar</button>`
            : (c.estado === 'INSTALADA'
                ? `<button type="button" class="btn btn-sm btn-morado" onclick="cambiarEstadoCasillaRapido('${c.id}', 'CERRADA')">🔒 Cerrar</button>`
                : '<span style="color:#6b7280; font-size:0.8rem;">Concluida</span>')}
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

  const payload = {
    seccion,
    casilla_tipo: document.getElementById('je-inc-casilla')?.value || 'B1',
    tipo: document.getElementById('je-inc-tipo')?.value || 'OTRA INCIDENCIA',
    gravedad: document.getElementById('je-inc-gravedad')?.value || 'MEDIA',
    descripcion,
    escrito_protesta: Boolean(document.getElementById('je-inc-protesta')?.checked),
    estado: 'ABIERTA',
    reportado_por: usuarioActual?.usuario || 'operador'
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
      cacheJornadaIncidencias = aplicarColaOfflineIncidencias(leerCacheLocalDatos(CLAVE_CACHE_JE_INCIDENCIAS));
      actualizarKPIsJornada();
      renderizarIncidenciasJornada();
      mostrarEstadoJornada(
        'je-estado-incidencia',
        `📡 Sin internet: incidencia en Sección ${payload.seccion} guardada en el equipo para sincronizar.`,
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
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:#6b7280; padding:14px;">Sin incidencias registradas.</td></tr>';
    return;
  }

  tbody.innerHTML = filtradas.map(i => {
    const badgeGrav = i.gravedad === 'ALTA'
      ? '<span class="badge badge-ambar" style="background:#fee2e2; color:#b91c1c;">ALTA</span>'
      : (i.gravedad === 'MEDIA'
          ? '<span class="badge badge-ambar">MEDIA</span>'
          : '<span class="badge badge-verde">BAJA</span>');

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
        <td>
          ${i.estado !== 'RESUELTA'
            ? `<button type="button" class="btn btn-sm btn-editar" onclick="avanzarEstadoIncidencia('${i.id}', '${i.estado}')">
                ${i.estado === 'ABIERTA' ? 'Atender' : 'Resolver'}
               </button>`
            : '<span style="color:#15803d; font-size:0.8rem;">✓ Resuelta</span>'}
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
    capturado_por: usuarioActual?.usuario || 'operador'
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
      cacheJornadaActas = aplicarColaOfflineActas(leerCacheLocalDatos(CLAVE_CACHE_JE_ACTAS));
      actualizarKPIsJornada();
      renderizarActasJornada();
      mostrarEstadoJornada(
        'je-estado-acta',
        `📡 Sin internet: acta de Sección ${payload.seccion} guardada en el dispositivo para sincronizar.`,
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
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:#6b7280; padding:14px;">No hay actas capturadas aún.</td></tr>';
    return;
  }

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
        <td class="no-print">
          ${String(a.id).startsWith('offline_')
            ? '<span style="color:#b45309; font-size:0.8rem;">Pendiente sync</span>'
            : `<button type="button" class="btn btn-sm ${a.validada ? 'btn-verde' : 'btn-gris'}" onclick="alternarValidacionActa(${a.id}, ${Boolean(a.validada)})">
                ${a.validada ? '✓ Validada' : 'Validar'}
               </button>`}
        </td>
      </tr>
    `;
  }).join('');
}