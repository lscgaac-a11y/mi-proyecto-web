// ==========================================
// 2. SIMPATIZANTES, PASE DE LISTA Y VOTO EXTERNO (CON SOPORTE OFFLINE, APERTURA, CIERRE SEPARADO, FILTRO APELLIDO Y GEO)
// ==========================================
const CLAVE_CASILLA_OPERADOR_PREFIX = 'territorial_casilla_operador_v1_';
let rangoApellidoPaseLista = 'ALL';
let letraApellidoPaseLista = '';
let _aperturaFormEnlazado = false;

function obtenerClaveCasillaOperador() {
  const userKey = String(usuarioActual?.usuario || usuarioActual?.id || 'default').trim().toLowerCase();
  const secKey = String(usuarioActual?.seccion_asignada || '').replace(/\D/g, '').padStart(4, '0');
  return `${CLAVE_CASILLA_OPERADOR_PREFIX}${userKey}_${secKey}`;
}

function leerCasillaActivaOperador() {
  if (!esPaseLista()) return null;
  try {
    const raw = localStorage.getItem(obtenerClaveCasillaOperador());
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.seccion || !parsed.tipo) return null;
    return parsed;
  } catch {
    return null;
  }
}

function guardarCasillaActivaOperador(datos) {
  if (!esPaseLista()) return;
  try {
    localStorage.setItem(obtenerClaveCasillaOperador(), JSON.stringify(datos));
  } catch (_) {}
}

function limpiarCasillaActivaOperador() {
  if (!esPaseLista()) return;
  try {
    localStorage.removeItem(obtenerClaveCasillaOperador());
  } catch (_) {}
}

function mostrarEstadoAperturaPL(mensaje, tipo = 'info') {
  const caja = document.getElementById('pl-ap-estado');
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

function inicializarControlesApellidoPaseLista() {
  const contLetras = document.getElementById('pl-abecedario-rapido');
  if (!contLetras || contLetras.dataset.listo === '1') return;
  contLetras.dataset.listo = '1';

  const letras = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  contLetras.innerHTML = letras.map(letra => `
    <button type="button" class="btn btn-sm btn-gris" data-letra-ap="${letra}" onclick="seleccionarLetraApellidoPaseLista('${letra}')" style="padding:3px 8px; font-size:0.75rem; min-width:28px;">${letra}</button>
  `).join('');
}

function actualizarUIControlesApellidoPaseLista() {
  inicializarControlesApellidoPaseLista();

  document.querySelectorAll('#pl-filtro-apellido-rapido [data-rango-ap]').forEach(btn => {
    const r = btn.getAttribute('data-rango-ap');
    const activo = !letraApellidoPaseLista && rangoApellidoPaseLista === r;
    btn.classList.toggle('btn-morado', activo);
    btn.classList.toggle('btn-gris', !activo);
  });

  document.querySelectorAll('#pl-abecedario-rapido [data-letra-ap]').forEach(btn => {
    const l = btn.getAttribute('data-letra-ap');
    const activo = letraApellidoPaseLista === l;
    btn.classList.toggle('btn-morado', activo);
    btn.classList.toggle('btn-gris', !activo);
  });

  const lbl = document.getElementById('pl-rango-apellido-activo');
  if (lbl) {
    if (letraApellidoPaseLista) {
      lbl.textContent = `Inicial "${letraApellidoPaseLista}"`;
    } else if (rangoApellidoPaseLista && rangoApellidoPaseLista !== 'ALL') {
      lbl.textContent = `Rango ${rangoApellidoPaseLista}`;
    } else {
      lbl.textContent = 'Todas (A–Z)';
    }
  }
}

function seleccionarRangoApellidoPaseLista(rango) {
  letraApellidoPaseLista = '';
  rangoApellidoPaseLista = rango || 'ALL';
  actualizarUIControlesApellidoPaseLista();
  renderizarPaseLista();
}

function seleccionarLetraApellidoPaseLista(letra) {
  const l = String(letra || '').toUpperCase();
  if (letraApellidoPaseLista === l) {
    letraApellidoPaseLista = '';
    rangoApellidoPaseLista = 'ALL';
  } else {
    letraApellidoPaseLista = l;
    rangoApellidoPaseLista = 'LETRA';
  }
  actualizarUIControlesApellidoPaseLista();
  renderizarPaseLista();
}

function coincideFiltroApellidoPaseLista(nombreCompleto) {
  const limpio = quitarAcentosPreservandoEnie(String(nombreCompleto || '')).trim().toUpperCase();
  if (!limpio) return true;
  const primeraLetra = limpio.charAt(0);

  if (letraApellidoPaseLista) {
    return primeraLetra === letraApellidoPaseLista;
  }

  if (!rangoApellidoPaseLista || rangoApellidoPaseLista === 'ALL') {
    return true;
  }

  const mapasRango = {
    'A-F': ['A', 'B', 'C', 'D', 'E', 'F'],
    'G-L': ['G', 'H', 'I', 'J', 'K', 'L'],
    'M-R': ['M', 'N', 'Ñ', 'O', 'P', 'Q', 'R'],
    'S-Z': ['S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z']
  };
  const permitidas = mapasRango[rangoApellidoPaseLista];
  if (!permitidas) return true;
  return permitidas.includes(primeraLetra);
}

function aplicarPendientesOfflineEnCacheSimpatizantes(listaServidor) {
  const cola = obtenerColaOffline();
  if (cola.length === 0) return listaServidor;

  const resultado = listaServidor.map(item => ({ ...item }));

  cola.forEach((accion, idx) => {
    if (accion.tipo === 'asistencia') {
      const target = resultado.find(s => String(s.id) === String(accion.simpatizanteId));
      if (target) {
        target.asistio = Boolean(accion.body?.asistio);
        if (!target.asistio) {
          target.casilla_tipo = null;
        } else if (accion.body?.casilla_tipo) {
          target.casilla_tipo = accion.body.casilla_tipo;
        }
        target._pendienteOffline = true;
      }
    } else if (accion.tipo === 'voto_externo') {
      const nom = String(accion.body?.nombre || '').trim().toUpperCase();
      const sec = String(accion.body?.seccion || '').trim().padStart(4, '0');
      const yaEsta = resultado.some(s => String(s.nombre || '').toUpperCase() === nom && String(s.seccion) === sec);
      if (!yaEsta) {
        resultado.unshift({
          id: `offline_ext_${accion.uid || idx}`,
          nombre: nom,
          seccion: sec,
          casilla_tipo: accion.body?.casilla_tipo || null,
          es_externo: true,
          asistio: true,
          localidad: 'VOTO EXTERNO (PENDIENTE SYNC)',
          referencia: '',
          _pendienteOffline: true
        });
      }
    } else if (accion.tipo === 'simpatizante_nuevo') {
      resultado.unshift({
        id: `offline_simp_${accion.uid || idx}`,
        nombre: String(accion.body?.nombre || '').trim().toUpperCase(),
        curp: accion.body?.curp || '',
        clave_elector: accion.body?.clave_elector || '',
        telefono: accion.body?.telefono || '',
        seccion: String(accion.body?.seccion || '').trim().padStart(4, '0'),
        localidad: accion.body?.localidad || '',
        referencia: accion.body?.referencia || '',
        lat: accion.body?.lat ?? null,
        lng: accion.body?.lng ?? null,
        geo_precision: accion.body?.geo_precision || '',
        es_externo: false,
        asistio: false,
        _pendienteOffline: true
      });
    }
  });

  return resultado;
}

async function sincronizarAperturaCasillaConServidor() {
  if (!esPaseLista() || !usuarioActual?.seccion_asignada) return;
  const secNorm = String(usuarioActual.seccion_asignada).replace(/\D/g, '').padStart(4, '0');

  try {
    const res = await fetch('/api/jornada/casillas');
    if (!res.ok) return;
    const casillas = await res.json();
    if (!Array.isArray(casillas)) return;

    const local = leerCasillaActivaOperador();
    let encontrada = null;

    if (local && local.tipo) {
      encontrada = casillas.find(
        c => String(c.seccion).padStart(4, '0') === secNorm &&
             String(c.tipo || '').toUpperCase() === String(local.tipo).toUpperCase() &&
             (c.estado === 'INSTALADA' || c.estado === 'CERRADA')
      );
    }

    if (!encontrada && !local) {
      encontrada = casillas.find(
        c => String(c.seccion).padStart(4, '0') === secNorm &&
             (c.estado === 'INSTALADA' || c.estado === 'CERRADA')
      );
    }

    if (encontrada) {
      guardarCasillaActivaOperador({
        id: encontrada.id,
        seccion: secNorm,
        tipo: String(encontrada.tipo || 'B1').toUpperCase(),
        estado: encontrada.estado,
        hora_instalacion: encontrada.hora_instalacion || '',
        hora_cierre: encontrada.hora_cierre || '',
        ubicacion: encontrada.ubicacion || '',
        lista_nominal: Number(encontrada.lista_nominal) || 0,
        folio_boletas_apertura: encontrada.folio_boletas_apertura || '',
        actas_entregadas: Number(encontrada.actas_entregadas) || 0,
        folio_sobrantes_inicio: encontrada.folio_sobrantes_inicio || '',
        folio_sobrantes_fin: encontrada.folio_sobrantes_fin || '',
        boletas_sobrantes_cierre: Number(encontrada.boletas_sobrantes_cierre) || 0,
        checklist_cierre: encontrada.checklist_cierre || '{}',
        rc_nombre: encontrada.rc_nombre || '',
        rg_nombre: encontrada.rg_nombre || ''
      });
    } else if (local) {
      const cola = typeof obtenerColaOffline === 'function' ? obtenerColaOffline() : [];
      const tienePendienteOffline = cola.some(
        a => a.tipo === 'je_casilla_nueva' &&
             String(a.body?.seccion || '').replace(/\D/g, '').padStart(4, '0') === secNorm &&
             String(a.body?.tipo || '').toUpperCase() === String(local.tipo || '').toUpperCase()
      );
      if (!tienePendienteOffline) {
        limpiarCasillaActivaOperador();
      }
    }
  } catch (_) {}
}

function enlazarFormularioAperturaPL() {
  if (_aperturaFormEnlazado) return;
  const form = document.getElementById('form-pl-apertura-casilla');
  if (!form) return;
  _aperturaFormEnlazado = true;
  form.addEventListener('submit', guardarAperturaCasillaOperador);
}

function refrescarFlujoOperadorCasilla(subtabDestino = 'lista') {
  enlazarFormularioAperturaPL();

  const cardApertura = document.getElementById('card-apertura-casilla-pl');
  const cardBarraActiva = document.getElementById('card-barra-casilla-activa');
  const bloqueLista = document.getElementById('pl-bloque-operativo');
  const bloqueInc = document.getElementById('pl-bloque-incidencia');
  const bloqueCierre = document.getElementById('pl-bloque-cierre');
  const bloqueActa = document.getElementById('pl-bloque-acta');

  if (!esPaseLista()) {
    if (cardApertura) cardApertura.classList.add('oculto');
    if (cardBarraActiva) cardBarraActiva.classList.add('oculto');
    if (bloqueLista) {
      bloqueLista.classList.remove('oculto');
      bloqueLista.style.display = '';
    }
    if (bloqueInc) bloqueInc.classList.add('oculto');
    if (bloqueCierre) bloqueCierre.classList.add('oculto');
    if (bloqueActa) bloqueActa.classList.add('oculto');
    return;
  }

  const secAsignada = String(usuarioActual?.seccion_asignada || '').replace(/\D/g, '').padStart(4, '0');
  const inputSecAp = document.getElementById('pl-ap-seccion');
  if (inputSecAp) inputSecAp.value = secAsignada;

  const casillaActiva = leerCasillaActivaOperador();
  if (!casillaActiva) {
    if (cardApertura) {
      cardApertura.classList.remove('oculto');
      cardApertura.style.display = '';
    }
    if (cardBarraActiva) cardBarraActiva.classList.add('oculto');
    if (bloqueLista) {
      bloqueLista.classList.add('oculto');
      bloqueLista.style.display = 'none';
    }
    if (bloqueInc) bloqueInc.classList.add('oculto');
    if (bloqueCierre) bloqueCierre.classList.add('oculto');
    if (bloqueActa) bloqueActa.classList.add('oculto');

    const inputHora = document.getElementById('pl-ap-hora');
    if (inputHora && !inputHora.value) {
      inputHora.value = new Date().toLocaleTimeString('es-MX', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
    }
    return;
  }

  if (cardApertura) {
    cardApertura.classList.add('oculto');
    cardApertura.style.display = 'none';
  }
  if (cardBarraActiva) {
    cardBarraActiva.classList.remove('oculto');
    cardBarraActiva.style.display = '';
  }

  const badgeEl = document.getElementById('pl-casilla-activa-badge');
  const detEl = document.getElementById('pl-casilla-activa-detalle');
  if (badgeEl) {
    badgeEl.textContent = `Sección ${casillaActiva.seccion} · Casilla ${casillaActiva.tipo} · ${casillaActiva.estado || 'INSTALADA'}`;
  }
  if (detEl) {
    const partes = [];
    if (casillaActiva.hora_instalacion) partes.push(`Apertura: ${casillaActiva.hora_instalacion}`);
    if (casillaActiva.hora_cierre) partes.push(`Cierre: ${casillaActiva.hora_cierre}`);
    if (casillaActiva.folio_boletas_apertura) partes.push(`Boletas: ${casillaActiva.folio_boletas_apertura}`);
    if (Number(casillaActiva.actas_entregadas) > 0) {
      const lnTxt = Number(casillaActiva.lista_nominal) > 0 ? ` / LN: ${casillaActiva.lista_nominal}` : '';
      partes.push(`Actas: ${casillaActiva.actas_entregadas}${lnTxt}`);
    }
    if (casillaActiva.folio_sobrantes_inicio || casillaActiva.folio_sobrantes_fin) {
      partes.push(`Sobrantes: ${casillaActiva.folio_sobrantes_inicio || '?'}–${casillaActiva.folio_sobrantes_fin || '?'}`);
    }
    if (casillaActiva.ubicacion) partes.push(casillaActiva.ubicacion);
    detEl.textContent = partes.join(' · ');
  }

  if (typeof cambiarSubtabOperadorCasilla === 'function') {
    cambiarSubtabOperadorCasilla(subtabDestino || 'lista');
  } else if (bloqueLista) {
    bloqueLista.classList.remove('oculto');
    bloqueLista.style.display = '';
  }
}

async function guardarAperturaCasillaOperador(e) {
  e.preventDefault();
  if (!esPaseLista()) return;

  const seccion = String(usuarioActual?.seccion_asignada || '').replace(/\D/g, '').padStart(4, '0');
  const tipo = String(document.getElementById('pl-ap-tipo')?.value || 'B1').trim().toUpperCase();
  const horaInstalacion = String(document.getElementById('pl-ap-hora')?.value || '').trim() ||
    new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
  const ubicacion = String(document.getElementById('pl-ap-ubicacion')?.value || '').trim().toUpperCase();

  if (!seccion || seccion === '0000' || !ubicacion) {
    mostrarEstadoAperturaPL('Completa la ubicación de la casilla para abrirla.', 'alerta');
    return;
  }

  const evObj = typeof obtenerEvidenciaAdjunta === 'function' ? obtenerEvidenciaAdjunta('apertura_pl') : null;
  const folioBoletas = String(document.getElementById('pl-ap-folio-boletas')?.value || '').trim().toUpperCase();
  const rawActas = String(document.getElementById('pl-ap-actas')?.value ?? '').trim();
  const actasEntregadas = rawActas === '' ? '' : Math.max(0, Number(rawActas) || 0);

  const payload = {
    seccion,
    tipo,
    estado: 'INSTALADA',
    hora_instalacion: horaInstalacion,
    lista_nominal: Math.max(0, Number(document.getElementById('pl-ap-lista')?.value) || 0),
    folio_boletas_apertura: folioBoletas,
    actas_entregadas: actasEntregadas,
    rc_nombre: String(document.getElementById('pl-ap-rc')?.value || '').trim().toUpperCase(),
    rg_nombre: String(document.getElementById('pl-ap-rg')?.value || '').trim().toUpperCase(),
    ubicacion,
    observaciones: String(document.getElementById('pl-ap-obs')?.value || '').trim(),
    evidencia_foto: evObj?.foto || '',
    evidencia_nombre: evObj?.nombre || ''
  };

  try {
    const res = await fetch('/api/jornada/casillas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      mostrarEstadoAperturaPL(data.error || 'No se pudo registrar la apertura de la casilla.', 'error');
      return;
    }

    if (typeof limpiarFotoEvidencia === 'function') await limpiarFotoEvidencia('apertura_pl');
    guardarCasillaActivaOperador({
      id: data.registro?.id || null,
      seccion,
      tipo,
      estado: data.registro?.estado || 'INSTALADA',
      hora_instalacion: horaInstalacion,
      hora_cierre: data.registro?.hora_cierre || '',
      ubicacion,
      lista_nominal: payload.lista_nominal,
      folio_boletas_apertura: data.registro?.folio_boletas_apertura ?? folioBoletas,
      actas_entregadas: data.registro?.actas_entregadas ?? (actasEntregadas === '' ? 0 : actasEntregadas),
      folio_sobrantes_inicio: data.registro?.folio_sobrantes_inicio || '',
      folio_sobrantes_fin: data.registro?.folio_sobrantes_fin || '',
      boletas_sobrantes_cierre: Number(data.registro?.boletas_sobrantes_cierre) || 0,
      checklist_cierre: data.registro?.checklist_cierre || '{}',
      rc_nombre: payload.rc_nombre,
      rg_nombre: payload.rg_nombre
    });

    refrescarFlujoOperadorCasilla('lista');
    renderizarPaseLista();
  } catch (err) {
    if (esErrorDeRed(err)) {
      encolarAccionOffline({
        tipo: 'je_casilla_nueva',
        url: '/api/jornada/casillas',
        method: 'POST',
        body: payload
      });
      if (typeof limpiarFotoEvidencia === 'function') await limpiarFotoEvidencia('apertura_pl');
      guardarCasillaActivaOperador({
        id: null,
        seccion,
        tipo,
        estado: 'INSTALADA',
        hora_instalacion: horaInstalacion,
        hora_cierre: '',
        ubicacion,
        lista_nominal: payload.lista_nominal,
        folio_boletas_apertura: folioBoletas,
        actas_entregadas: actasEntregadas === '' ? 0 : actasEntregadas,
        folio_sobrantes_inicio: '',
        folio_sobrantes_fin: '',
        boletas_sobrantes_cierre: 0,
        checklist_cierre: '{}',
        rc_nombre: payload.rc_nombre,
        rg_nombre: payload.rg_nombre
      });
      refrescarFlujoOperadorCasilla('lista');
      renderizarPaseLista();
    } else {
      mostrarEstadoAperturaPL('Error de conexión al registrar la apertura de casilla.', 'error');
    }
  }
}

async function cargarSimpatizantes() {
  if (esCapturista() || esCoordZona()) return;

  if (esPaseLista()) {
    if (!usuarioActual.seccion_asignada) {
      cacheSimpatizantes = [];
      refrescarFlujoOperadorCasilla();
      renderizarPaseLista();
      return;
    }

    await sincronizarAperturaCasillaConServidor();
    refrescarFlujoOperadorCasilla();

    try {
      const res = await fetch(`/api/simpatizantes/${encodeURIComponent(usuarioActual.seccion_asignada)}?basico=1`);
      if (res.ok) {
        const datos = await res.json();
        guardarCacheLocalDatos(CLAVE_CACHE_SIMP, datos);
        cacheSimpatizantes = aplicarPendientesOfflineEnCacheSimpatizantes(datos);
        renderizarPaseLista();
        return;
      }
    } catch (err) {
      if (!esErrorDeRed(err)) console.error('Error cargando pase de lista:', err);
    }

    const respaldo = leerCacheLocalDatos(CLAVE_CACHE_SIMP);
    cacheSimpatizantes = aplicarPendientesOfflineEnCacheSimpatizantes(respaldo);
    renderizarPaseLista();
    actualizarBannerOffline();
    return;
  }

  try {
    const res = await fetch('/api/simpatizantes-todos');
    if (res.ok) {
      const datos = await res.json();
      guardarCacheLocalDatos(CLAVE_CACHE_SIMP, datos);
      cacheSimpatizantes = aplicarPendientesOfflineEnCacheSimpatizantes(datos);
      renderizarSimpatizantes();
      renderizarPaseLista();
      renderizarPromotores();
      renderizarAvancePromotores();
      return;
    }
  } catch (err) {
    if (!esErrorDeRed(err)) console.error('Error cargando simpatizantes:', err);
  }

  const respaldo = leerCacheLocalDatos(CLAVE_CACHE_SIMP);
  cacheSimpatizantes = aplicarPendientesOfflineEnCacheSimpatizantes(respaldo);
  renderizarSimpatizantes();
  renderizarPaseLista();
  renderizarPromotores();
  renderizarAvancePromotores();
  actualizarBannerOffline();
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

  tbody.innerHTML = meta.itemsPagina.map(s => {
    const esLocalOffline = String(s.id).startsWith('offline_');
    const tienePin = s.lat !== null && s.lng !== null && s.lat !== undefined && s.lng !== undefined;
    return `
      <tr>
        <td>
          <input type="checkbox" ${s.asistio ? 'checked' : ''} ${esLocalOffline ? 'disabled' : ''} onchange="toggleAsistencia(${s.id}, this.checked)" style="width:18px; height:18px; accent-color: var(--morado-principal); cursor:pointer;" />
        </td>
        <td><span class="badge badge-morado">${s.seccion}</span></td>
        <td>
          ${s.es_externo
            ? '<span class="badge badge-ambar">Externo</span>'
            : '<span class="badge badge-verde">Nuestro</span>'}
          ${s.casilla_tipo ? `<span class="badge badge-morado" style="margin-left:4px;">${s.casilla_tipo}</span>` : ''}
          ${s._pendienteOffline ? '<span class="badge badge-ambar" style="margin-left:4px;">⏳ Sync</span>' : ''}
        </td>
        <td><strong>${s.nombre}</strong></td>
        <td style="font-family:monospace; font-size:0.84rem;">${s.curp || '-'}</td>
        <td style="font-family:monospace; font-size:0.84rem;">${s.clave_elector || '-'}</td>
        <td>${s.telefono || ''}</td>
        <td>
          ${s.localidad || ''}
          ${tienePin ? `<span class="badge badge-verde" style="margin-left:4px; font-size:0.7rem;" title="Ubicado en mapa (${s.geo_precision || 'PIN'})">📍</span>` : ''}
        </td>
        <td>${s.referencia || ''}</td>
        <td class="no-print">
          ${esLocalOffline
            ? '<span style="color:#b45309; font-size:0.8rem; font-weight:600;">Guardado en equipo</span>'
            : `<button type="button" class="btn btn-sm btn-editar" onclick="editarSimpatizante(${s.id})">Editar</button>
               <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarSimpatizante(${s.id})">Eliminar</button>`}
        </td>
      </tr>
    `;
  }).join('');

  renderizarPaginacion('simpatizantes', tbody, meta);
}

async function registrarVotoExternoRapido(e) {
  e.preventDefault();
  if (guardandoVotoExterno) return;

  const casillaActiva = esPaseLista() ? leerCasillaActivaOperador() : null;
  if (esPaseLista() && !casillaActiva) {
    refrescarFlujoOperadorCasilla();
    alert('Primero debes completar la apertura de tu casilla.');
    return;
  }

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

  const payload = {
    nombre,
    seccion,
    casilla_tipo: casillaActiva?.tipo || null,
    rol: usuarioActual ? usuarioActual.rol : '',
    seccion_asignada: usuarioActual ? usuarioActual.seccion_asignada : ''
  };

  guardandoVotoExterno = true;
  if (btnGuardar) btnGuardar.disabled = true;

  try {
    const res = await fetch('/api/simpatizantes/externo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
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
      `✓ Voto externo registrado: ${data.registro?.nombre || nombre.toUpperCase()}${casillaActiva ? ` · Casilla ${casillaActiva.tipo}` : ''}.`,
      'ok'
    );

    await cargarSimpatizantes();
    if (esSuperUsuario()) await cargarAvances();
  } catch (err) {
    if (esErrorDeRed(err)) {
      const nombreMayus = nombre.toUpperCase();
      const yaEnCache = cacheSimpatizantes.some(
        s => String(s.nombre || '').toUpperCase() === nombreMayus && String(s.seccion) === seccion.padStart(4, '0')
      );
      if (yaEnCache) {
        const filtroNombre = document.getElementById('pl-filtro-nombre');
        if (filtroNombre) filtroNombre.value = nombre;
        renderizarPaseLista();
        mostrarEstadoINE(
          'votoExterno',
          `"${nombreMayus}" ya figura en la lista local de esta sección.`,
          'alerta'
        );
        return;
      }

      encolarAccionOffline({
        tipo: 'voto_externo',
        url: '/api/simpatizantes/externo',
        method: 'POST',
        body: payload
      });

      const baseLocal = leerCacheLocalDatos(CLAVE_CACHE_SIMP);
      cacheSimpatizantes = aplicarPendientesOfflineEnCacheSimpatizantes(baseLocal);
      if (inputNombre) inputNombre.value = '';
      renderizarPaseLista();
      if (!esPaseLista()) renderizarSimpatizantes();

      mostrarEstadoINE(
        'votoExterno',
        `📡 Sin internet: voto externo de "${nombreMayus}" guardado en el dispositivo y listo para sincronizar.`,
        'alerta'
      );
    } else {
      mostrarEstadoINE('votoExterno', 'Error de conexión al registrar voto externo.', 'error');
    }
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
    if (!coincideFiltroApellidoPaseLista(s.nombre)) return false;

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
  actualizarUIControlesApellidoPaseLista();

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
    const meta = paginarLista('paseLista', filtrados, `${secFija}|${fNom}|${rangoApellidoPaseLista}|${letraApellidoPaseLista}`);

    tbody.innerHTML = meta.itemsPagina.map(s => `
      <tr>
        <td class="celda-nombre-pl">
          <strong>${s.nombre}</strong>
          ${s.casilla_tipo ? ` <span class="badge badge-morado" style="font-size:0.72rem;">${s.casilla_tipo}</span>` : ''}
          ${s._pendienteOffline ? ' <span class="badge badge-ambar" style="font-size:0.72rem;">⏳ Guardado local</span>' : ''}
        </td>
        <td>
          ${s.asistio
            ? (s._pendienteOffline
                ? '<button type="button" class="btn btn-sm btn-ambar" disabled style="opacity:0.9; cursor:not-allowed;">⏳ Pendiente sync</button>'
                : '<button type="button" class="btn btn-sm btn-gris" disabled style="opacity:0.78; cursor:not-allowed;">🔒 Confirmado</button>')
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
  const meta = paginarLista('paseLista', filtrados, `${fSec}|${fNom}|${fOrig}|${fEst}|${rangoApellidoPaseLista}|${letraApellidoPaseLista}`);

  tbody.innerHTML = meta.itemsPagina.map(s => {
    const esLocalOffline = String(s.id).startsWith('offline_');
    return `
      <tr>
        <td>
          ${s.asistio
            ? (s._pendienteOffline
                ? '<span class="badge badge-ambar">⏳ Sync pendiente</span>'
                : '<span class="badge badge-verde">Asistió</span>')
            : '<span class="badge badge-ambar">Pendiente</span>'}
        </td>
        <td><span class="badge badge-morado">${s.seccion}</span></td>
        <td>
          ${s.es_externo
            ? '<span class="badge badge-ambar">Externo</span>'
            : '<span class="badge badge-verde">Nuestro</span>'}
          ${s.casilla_tipo ? `<span class="badge badge-morado" style="margin-left:4px;">${s.casilla_tipo}</span>` : ''}
        </td>
        <td><strong>${s.nombre}</strong></td>
        <td>${s.localidad || ''}</td>
        <td>${s.referencia || ''}</td>
        <td>
          ${esLocalOffline
            ? '<span style="color:#b45309; font-size:0.8rem; font-weight:600;">Guardado local</span>'
            : `<button type="button" class="btn btn-sm ${s.asistio ? 'btn-gris' : 'btn-verde'}" onclick="toggleAsistencia(${s.id}, ${!s.asistio})">
                ${s.asistio ? 'Desmarcar' : '✓ Confirmar Asistencia'}
               </button>`}
        </td>
      </tr>
    `;
  }).join('');

  renderizarPaginacion('paseLista', tbody, meta);
}

function exportarExcelPaseLista() {
  if (esPaseLista()) return;

  const datos = obtenerPaseListaFiltrado().map(s => ({
    Estado: s.asistio ? 'ASISTIO' : 'PENDIENTE',
    Origen: s.es_externo ? 'EXTERNO' : 'NUESTRO',
    Casilla: s.casilla_tipo || '',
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
  const geo = typeof obtenerUbicacionDeFormulario === 'function'
    ? obtenerUbicacionDeFormulario('simpatizante')
    : { lat: null, lng: null, geo_precision: '' };

  const payload = {
    nombre: quitarAcentosPreservandoEnie(nombreVal),
    curp: document.getElementById('simp-curp').value,
    clave_elector: document.getElementById('simp-clave-elector').value,
    telefono: document.getElementById('simp-telefono').value,
    seccion: document.getElementById('simp-seccion').value,
    localidad: document.getElementById('simp-localidad').value,
    referencia: document.getElementById('simp-referencia').value,
    lat: geo.lat,
    lng: geo.lng,
    geo_precision: geo.geo_precision
  };

  const url = id ? `/api/simpatizantes/${id}/editar` : '/api/simpatizantes';
  const method = id ? 'PATCH' : 'POST';

  try {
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
  } catch (err) {
    if (esErrorDeRed(err) && !id) {
      encolarAccionOffline({
        tipo: 'simpatizante_nuevo',
        url: '/api/simpatizantes',
        method: 'POST',
        body: payload
      });
      resetFormSimpatizante();
      mostrarEstadoINE(
        'simpatizante',
        '📡 Sin internet: simpatizante guardado localmente en este dispositivo. Se subirá automáticamente al recuperar conexión.',
        'alerta'
      );
      if (!esCapturista()) {
        const baseLocal = leerCacheLocalDatos(CLAVE_CACHE_SIMP);
        cacheSimpatizantes = aplicarPendientesOfflineEnCacheSimpatizantes(baseLocal);
        renderizarSimpatizantes();
      }
    } else if (esErrorDeRed(err) && id) {
      alert('No es posible editar registros existentes sin conexión a internet.');
    } else {
      alert('Error de conexión al guardar simpatizante.');
    }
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
  if (typeof establecerUbicacionEnFormulario === 'function') {
    establecerUbicacionEnFormulario('simpatizante', s.lat, s.lng, s.geo_precision || '');
  }
  document.getElementById('titulo-form-simp').textContent = 'Editar Simpatizante';
  document.getElementById('btn-cancelar-simp').classList.remove('oculto');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetFormSimpatizante() {
  document.getElementById('form-simpatizante').reset();
  desbloquearCamposINE(['simp-nombre', 'simp-curp', 'simp-clave-elector', 'simp-seccion', 'simp-localidad']);
  document.getElementById('simp-id').value = '';
  if (typeof limpiarUbicacionFormulario === 'function') {
    limpiarUbicacionFormulario('simpatizante');
  }
  document.getElementById('titulo-form-simp').textContent = 'Registrar Simpatizante';
  document.getElementById('btn-cancelar-simp').classList.add('oculto');
  document.getElementById('estado-ine-simpatizante').classList.add('oculto');
}

async function toggleAsistencia(id, asistio) {
  const item = cacheSimpatizantes.find(s => s.id === id);
  const casillaActiva = esPaseLista() ? leerCasillaActivaOperador() : null;

  if (!esSuperUsuario()) {
    if (item && item.asistio) return;
    if (!asistio) return;
    if (esPaseLista() && !casillaActiva) {
      refrescarFlujoOperadorCasilla();
      alert('Primero debes completar la apertura de tu casilla.');
      return;
    }

    const nombreComp = item ? item.nombre : 'este simpatizante';
    const seccionComp = item ? item.seccion : (usuarioActual.seccion_asignada || '');
    const etiquetaCas = casillaActiva?.tipo ? ` · Casilla ${casillaActiva.tipo}` : '';
    const confirmado = confirm(
      `¿Confirmar la asistencia de "${nombreComp}" (Sección ${seccionComp}${etiquetaCas})?\n\nUna vez confirmada, el registro quedará bloqueado.`
    );
    if (!confirmado) return;
  }

  const payload = {
    asistio: Boolean(asistio),
    casilla_tipo: asistio ? (casillaActiva?.tipo || null) : null,
    rol: usuarioActual ? usuarioActual.rol : '',
    seccion_asignada: usuarioActual ? usuarioActual.seccion_asignada : ''
  };

  try {
    const res = await fetch(`/api/simpatizantes/${id}/asistencia`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || 'No se pudo actualizar el estatus.');
      await cargarSimpatizantes();
      return;
    }

    if (item) {
      item.asistio = Boolean(asistio);
      if (!asistio) {
        item.casilla_tipo = null;
      } else if (payload.casilla_tipo) {
        item.casilla_tipo = payload.casilla_tipo;
      }
      item._pendienteOffline = false;
    }
    renderizarSimpatizantes();
    renderizarPaseLista();
    renderizarAvancePromotores();
    if (esSuperUsuario()) cargarAvances();
  } catch (err) {
    if (esErrorDeRed(err)) {
      encolarAccionOffline({
        tipo: 'asistencia',
        simpatizanteId: id,
        url: `/api/simpatizantes/${id}/asistencia`,
        method: 'PATCH',
        body: payload
      });

      if (item) {
        item.asistio = Boolean(asistio);
        if (!asistio) {
          item.casilla_tipo = null;
        } else if (payload.casilla_tipo) {
          item.casilla_tipo = payload.casilla_tipo;
        }
        item._pendienteOffline = true;
      }
      renderizarSimpatizantes();
      renderizarPaseLista();
      renderizarAvancePromotores();
    } else {
      alert('Error de conexión al actualizar la asistencia.');
    }
  }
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
    Casilla: s.casilla_tipo || '',
    Nombre: s.nombre,
    CURP: s.curp || '',
    Clave_Elector: s.clave_elector || '',
    Telefono: s.telefono || '',
    Localidad: s.localidad || '',
    Referencia: s.referencia || '',
    Asistio: s.asistio ? 'SI' : 'NO',
    Latitud: s.lat ?? '',
    Longitud: s.lng ?? ''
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
// 3. PROMOTORES (CON CACHÉ LOCAL, COLA OFFLINE Y GEO)
// ==========================================
function aplicarPendientesOfflineEnCachePromotores(listaServidor) {
  const cola = obtenerColaOffline();
  if (cola.length === 0) return listaServidor;

  const resultado = listaServidor.map(item => ({ ...item }));
  cola.forEach((accion, idx) => {
    if (accion.tipo === 'promotor_nuevo') {
      resultado.unshift({
        id: `offline_prom_${accion.uid || idx}`,
        nombre: String(accion.body?.nombre || '').trim().toUpperCase(),
        telefono: accion.body?.telefono || '',
        seccion: String(accion.body?.seccion || '').trim().padStart(4, '0'),
        localidad: accion.body?.localidad || '',
        lat: accion.body?.lat ?? null,
        lng: accion.body?.lng ?? null,
        geo_precision: accion.body?.geo_precision || '',
        _pendienteOffline: true
      });
    }
  });
  return resultado;
}

async function cargarPromotores() {
  try {
    const res = await fetch('/api/promotores');
    if (res.ok) {
      const datos = await res.json();
      guardarCacheLocalDatos(CLAVE_CACHE_PROM, datos);
      cachePromotores = aplicarPendientesOfflineEnCachePromotores(datos);
      actualizarDatalistPromotores();
      if (!esCapturista()) {
        renderizarPromotores();
        renderizarAvancePromotores();
      }
      return;
    }
  } catch (err) {
    if (!esErrorDeRed(err)) console.error('Error cargando promotores:', err);
  }

  const respaldo = leerCacheLocalDatos(CLAVE_CACHE_PROM);
  cachePromotores = aplicarPendientesOfflineEnCachePromotores(respaldo);
  actualizarDatalistPromotores();
  if (!esCapturista()) {
    renderizarPromotores();
    renderizarAvancePromotores();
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
    const esLocalOffline = String(p.id).startsWith('offline_');
    const nombreProm = String(p.nombre || '').trim().toUpperCase();
    const totalReferidos = cacheSimpatizantes.filter(
      s => !s.es_externo && String(s.referencia || '').trim().toUpperCase() === nombreProm
    ).length;
    const tienePin = p.lat !== null && p.lng !== null && p.lat !== undefined && p.lng !== undefined;

    return `
      <tr>
        <td><span class="badge badge-morado">${p.seccion}</span></td>
        <td>
          <strong>${p.nombre}</strong>
          ${p._pendienteOffline ? ' <span class="badge badge-ambar">⏳ Sync</span>' : ''}
        </td>
        <td>${p.telefono || ''}</td>
        <td>
          ${p.localidad || ''}
          ${tienePin ? `<span class="badge badge-verde" style="margin-left:4px; font-size:0.7rem;" title="Ubicado en mapa (${p.geo_precision || 'PIN'})">📍</span>` : ''}
        </td>
        <td><span class="badge badge-verde">${totalReferidos} / ${META_SIMPATIZANTES_PROMOTOR}</span></td>
        <td class="no-print">
          ${esLocalOffline
            ? '<span style="color:#b45309; font-size:0.8rem; font-weight:600;">Guardado en equipo</span>'
            : `<button type="button" class="btn btn-sm btn-editar" onclick="editarPromotor(${p.id})">Editar</button>
               <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarPromotor(${p.id})">Eliminar</button>`}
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
  const geo = typeof obtenerUbicacionDeFormulario === 'function'
    ? obtenerUbicacionDeFormulario('promotor')
    : { lat: null, lng: null, geo_precision: '' };

  const payload = {
    nombre: quitarAcentosPreservandoEnie(nombreVal),
    telefono: document.getElementById('prom-telefono').value,
    seccion: document.getElementById('prom-seccion').value,
    localidad: document.getElementById('prom-localidad').value,
    lat: geo.lat,
    lng: geo.lng,
    geo_precision: geo.geo_precision
  };

  const url = id ? `/api/promotores/${id}/editar` : '/api/promotores';
  const method = id ? 'PATCH' : 'POST';

  try {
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
  } catch (err) {
    if (esErrorDeRed(err) && !id) {
      encolarAccionOffline({
        tipo: 'promotor_nuevo',
        url: '/api/promotores',
        method: 'POST',
        body: payload
      });
      resetFormPromotor();
      const baseLocal = leerCacheLocalDatos(CLAVE_CACHE_PROM);
      cachePromotores = aplicarPendientesOfflineEnCachePromotores(baseLocal);
      actualizarDatalistPromotores();
      if (!esCapturista()) renderizarPromotores();

      mostrarEstadoINE(
        'promotor',
        '📡 Sin internet: promotor guardado localmente en este dispositivo. Se subirá automáticamente al recuperar conexión.',
        'alerta'
      );
    } else if (esErrorDeRed(err) && id) {
      alert('No es posible editar promotores existentes sin conexión a internet.');
    } else {
      alert('Error de conexión al guardar promotor.');
    }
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
  if (typeof establecerUbicacionEnFormulario === 'function') {
    establecerUbicacionEnFormulario('promotor', p.lat, p.lng, p.geo_precision || '');
  }
  document.getElementById('titulo-form-prom').textContent = 'Editar Promotor';
  document.getElementById('btn-cancelar-prom').classList.remove('oculto');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetFormPromotor() {
  document.getElementById('form-promotor').reset();
  desbloquearCamposINE(['prom-nombre', 'prom-seccion', 'prom-localidad']);
  document.getElementById('prom-id').value = '';
  if (typeof limpiarUbicacionFormulario === 'function') {
    limpiarUbicacionFormulario('promotor');
  }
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
      Simpatizantes: totalReferidos,
      Latitud: p.lat ?? '',
      Longitud: p.lng ?? ''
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