// ==========================================
// 7. AUDITORÍA DE SIMPATIZANTES, ENLACES PÚBLICOS, UBICACIÓN DE ESTRUCTURA Y LÍNEAS WHATSAPP BUSINESS
// ==========================================
let cacheAuditoriaConfig = { wa_habilitado: false, modo_reparto: 'ROTACION' };
let cacheAuditoriaContexto = { es_admin: false, es_capturista: false, zonas_asignadas: [], total_secciones_asignadas: 0 };
let cacheAuditoriaLineas = [];
let cacheAuditoriaRespuestas = [];
let cacheAuditoriaNecesidades = [];
let cacheAuditoriaPromotores = [];
let promotoresAuditoriaExpandidos = new Set();
let tabAuditoriaActiva = 'respuestas';
let eventosAuditoriaConfigurados = false;
let tokenEncuestaPublicaActual = '';
let tokenEstructuraPublicaActual = '';
let enviandoEncuestaPublica = false;
let enviandoUbicacionEstructura = false;

const CLAVE_DEVICE_HASH_AUD = 'cunduacan_aud_device_id_v1';

function escaparHTMLAuditoria(txt) {
  return String(txt || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function mostrarAlertaAuditoria(idCaja, mensaje, tipo = 'info') {
  const caja = document.getElementById(idCaja);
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

function obtenerHeadersAuditoria(incluirJson = false) {
  const headers = {};
  if (incluirJson) headers['Content-Type'] = 'application/json';
  if (typeof usuarioActual !== 'undefined' && usuarioActual) {
    if (usuarioActual.id) headers['X-User-Id'] = String(usuarioActual.id);
    if (usuarioActual.rol) headers['X-User-Rol'] = String(usuarioActual.rol);
  }
  return headers;
}

function obtenerOHacerDeviceHash() {
  try {
    let id = localStorage.getItem(CLAVE_DEVICE_HASH_AUD);
    if (!id) {
      const rand = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
      id = `dev_${rand}`;
      localStorage.setItem(CLAVE_DEVICE_HASH_AUD, id);
    }
    return id;
  } catch {
    return '';
  }
}

function normalizarTelefono10UI(tel) {
  const d = String(tel || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('52')) return d.slice(2);
  if (d.length === 13 && d.startsWith('521')) return d.slice(3);
  return d;
}

function copiarEnlaceTexto(texto, btnEl) {
  if (!texto) return;
  const finalizar = () => {
    if (!btnEl) return;
    const orig = btnEl.textContent;
    btnEl.textContent = '✓ Copiado';
    setTimeout(() => { btnEl.textContent = orig; }, 1600);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(texto).then(finalizar).catch(() => {
      prompt('Copia este enlace:', texto);
    });
  } else {
    prompt('Copia este enlace:', texto);
  }
}

// ==========================================
// CAPTURA GPS AFINADA CON watchPosition (MEJOR LECTURA HASTA 7.5 SEGUNDOS)
// ==========================================
function obtenerCoordenadasAfinadas(duracionMaxMs = 7500, precisionObjetivoM = 25) {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('NO_SOPORTADO'));
      return;
    }

    let watchId = null;
    let timer = null;
    let mejorLectura = null;
    let finalizado = false;

    const limpiar = () => {
      if (watchId !== null) {
        try { navigator.geolocation.clearWatch(watchId); } catch (_) {}
        watchId = null;
      }
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const concluirOk = (lectura) => {
      if (finalizado) return;
      finalizado = true;
      limpiar();
      resolve(lectura);
    };

    const concluirError = (err) => {
      if (finalizado) return;
      finalizado = true;
      limpiar();
      reject(err || new Error('ERROR_GPS'));
    };

    timer = setTimeout(() => {
      if (mejorLectura) {
        concluirOk(mejorLectura);
      } else {
        concluirError(new Error('TIMEOUT_GPS'));
      }
    }, duracionMaxMs);

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const acc = Math.round(pos.coords.accuracy || 9999);
        const lectura = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: acc
        };

        if (!mejorLectura || lectura.accuracy < mejorLectura.accuracy) {
          mejorLectura = lectura;
        }

        // Si ya obtuvimos señal precisa de satélite, enviamos de inmediato
        if (lectura.accuracy <= precisionObjetivoM) {
          concluirOk(lectura);
        }
      },
      (err) => {
        // Si el usuario denegó el permiso (code 1), abortar de inmediato
        if (err && err.code === 1) {
          concluirError(err);
          return;
        }
        // Si ya tenemos una lectura previa válida y ocurre un fallo temporal, usar la mejor
        if (mejorLectura) {
          concluirOk(mejorLectura);
        } else if (err && err.code === 3) {
          concluirError(err);
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0
      }
    );
  });
}

// ==========================================
// DETECCIÓN Y ARRANQUE DE VISTAS PÚBLICAS (SIN LOGIN)
// ==========================================
function detectarRutaPublicaAuditoria() {
  const params = new URLSearchParams(window.location.search || '');
  const tokenPromotor = (params.get('promotor') || '').trim();
  const tokenEncuesta = (params.get('encuesta') || '').trim();
  const tokenEstructura = (params.get('ubicar-estructura') || '').trim();
  if (tokenEncuesta) return { tipo: 'encuesta', token: tokenEncuesta };
  if (tokenPromotor) return { tipo: 'promotor', token: tokenPromotor };
  if (tokenEstructura) return { tipo: 'estructura', token: tokenEstructura };
  return null;
}

function inicializarVistaPublicaAuditoria() {
  const ruta = detectarRutaPublicaAuditoria();
  if (!ruta) return false;

  const vistaLogin = document.getElementById('vista-login');
  const vistaApp = document.getElementById('vista-app');
  if (vistaLogin) vistaLogin.classList.add('oculto');
  if (vistaApp) vistaApp.classList.add('oculto');

  if (ruta.tipo === 'promotor') {
    const vistaProm = document.getElementById('vista-publica-promotor');
    if (vistaProm) vistaProm.classList.remove('oculto');
    cargarVistaPublicaPromotor(ruta.token);
    return true;
  }

  if (ruta.tipo === 'encuesta') {
    const vistaEnc = document.getElementById('vista-publica-encuesta');
    if (vistaEnc) vistaEnc.classList.remove('oculto');
    cargarVistaPublicaEncuesta(ruta.token);
    return true;
  }

  if (ruta.tipo === 'estructura') {
    const vistaEst = document.getElementById('vista-publica-estructura');
    if (vistaEst) vistaEst.classList.remove('oculto');
    cargarVistaPublicaEstructura(ruta.token);
    return true;
  }

  return false;
}

// ==========================================
// VISTA PÚBLICA 3: UBICACIÓN DE INTEGRANTE DE ESTRUCTURA PRINCIPAL
// ==========================================
async function cargarVistaPublicaEstructura(token) {
  tokenEstructuraPublicaActual = token;
  const nomEl = document.getElementById('pub-est-nombre');
  const detEl = document.getElementById('pub-est-detalle');
  const contEl = document.getElementById('pub-est-contenido');
  const yaUbicEl = document.getElementById('pub-est-ya-ubicado');

  try {
    const res = await fetch(`/api/publico/estructura-ubicacion/${encodeURIComponent(token)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      if (nomEl) nomEl.textContent = 'Enlace no disponible';
      if (detEl) detEl.textContent = '';
      mostrarAlertaAuditoria('pub-est-error', data.error || 'No se encontró este enlace de ubicación.', 'error');
      return;
    }

    const i = data.integrante || {};
    if (nomEl) nomEl.textContent = i.nombre_completo || 'Integrante de Estructura';
    const partes = [i.rol, i.folio, i.zona ? `Zona ${i.zona}` : '', i.ruta ? `Ruta ${i.ruta}` : ''].filter(Boolean);
    if (detEl) detEl.textContent = partes.join(' · ');

    if (yaUbicEl) {
      if (data.ya_ubicado) {
        yaUbicEl.textContent = 'Ya tienes una ubicación registrada en el mapa. Si deseas actualizarla a tu posición actual, presiona el botón de abajo.';
        yaUbicEl.style.color = '#15803d';
        yaUbicEl.style.borderLeftColor = '#15803d';
        yaUbicEl.style.background = '#dcfce7';
        yaUbicEl.classList.remove('oculto');
      } else {
        yaUbicEl.classList.add('oculto');
      }
    }

    if (contEl) contEl.classList.remove('oculto');
  } catch (err) {
    console.error('Error cargando vista pública de estructura:', err);
    if (nomEl) nomEl.textContent = 'Error de conexión';
    mostrarAlertaAuditoria('pub-est-error', 'No se pudo cargar el enlace. Verifica tu conexión a internet.', 'error');
  }
}

async function enviarUbicacionEstructuraPublica() {
  if (enviandoUbicacionEstructura || !tokenEstructuraPublicaActual) return;

  const btn = document.getElementById('btn-pub-est-enviar');
  enviandoUbicacionEstructura = true;
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Obteniendo señal precisa...';
  }
  mostrarAlertaAuditoria('pub-est-error', '');

  let coords = null;
  try {
    coords = await obtenerCoordenadasAfinadas(7500, 25);
  } catch (geoErr) {
    enviandoUbicacionEstructura = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = '📍 Registrar mi ubicación actual';
    }
    const esDenegado = geoErr && (geoErr.code === 1 || geoErr.message === 'DENEGADO');
    const msg = esDenegado
      ? 'Tu ubicación no se registra si no aceptas el permiso. Acepta el permiso en tu navegador y vuelve a intentarlo.'
      : 'No se pudo obtener la señal GPS de tu dispositivo. Activa la ubicación e intenta nuevamente.';
    mostrarAlertaAuditoria('pub-est-error', msg, 'error');
    return;
  }

  try {
    if (btn) btn.textContent = 'Guardando ubicación...';
    const res = await fetch(`/api/publico/estructura-ubicacion/${encodeURIComponent(tokenEstructuraPublicaActual)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: coords.lat,
        lng: coords.lng,
        accuracy: coords.accuracy
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      mostrarAlertaAuditoria('pub-est-error', data.error || 'No se pudo guardar tu ubicación.', 'error');
      return;
    }

    document.getElementById('pub-est-contenido')?.classList.add('oculto');
    const exitoEl = document.getElementById('pub-est-exito');
    const exitoDet = document.getElementById('pub-est-exito-detalle');
    if (exitoDet) {
      const secTxt = data.seccion_detectada ? ` (Sección detectada: ${data.seccion_detectada})` : '';
      exitoDet.textContent = `Gracias ${data.nombre_completo || ''}. Tu ubicación quedó guardada en el mapa territorial${secTxt}.`;
    }
    if (exitoEl) exitoEl.classList.remove('oculto');
  } catch (err) {
    console.error('Error guardando ubicación de estructura:', err);
    mostrarAlertaAuditoria('pub-est-error', 'Error de conexión al guardar. Intenta de nuevo.', 'error');
  } finally {
    enviandoUbicacionEstructura = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = '📍 Registrar mi ubicación actual';
    }
  }
}

// ==========================================
// VISTA PÚBLICA 1 Y 2: PROMOTOR Y ENCUESTA DEL SIMPATIZANTE
// ==========================================
async function cargarVistaPublicaPromotor(token) {
  const tituloEl = document.getElementById('pub-prom-nombre');
  const detEl = document.getElementById('pub-prom-detalle');
  const listaEl = document.getElementById('pub-prom-lista');

  try {
    const res = await fetch(`/api/publico/promotor/${encodeURIComponent(token)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      if (tituloEl) tituloEl.textContent = 'Enlace no disponible';
      if (detEl) detEl.textContent = '';
      mostrarAlertaAuditoria('pub-prom-error', data.error || 'No se encontró este enlace de promotor.', 'error');
      return;
    }

    const p = data.promotor;
    const promovidos = Array.isArray(data.promovidos) ? data.promovidos : [];
    const contestados = promovidos.filter(x => x.estado === 'CONTESTADA').length;

    if (tituloEl) tituloEl.textContent = p.nombre;
    if (detEl) detEl.textContent = `Sección ${p.seccion}${p.localidad ? ` · ${p.localidad}` : ''}`;

    mostrarAlertaAuditoria(
      'pub-prom-resumen',
      `Promovidos en tu lista: ${promovidos.length} · Encuestas enviadas: ${contestados} de ${promovidos.length}. Toca "Enviar encuesta" en cada persona.`,
      'info'
    );

    if (!listaEl) return;
    if (promovidos.length === 0) {
      listaEl.innerHTML = '<p style="text-align:center; color:#6b7280; padding:16px;">Aún no tienes simpatizantes vinculados en tu lista.</p>';
      return;
    }

    listaEl.innerHTML = promovidos.map((s, idx) => {
      const yaContesto = s.estado === 'CONTESTADA';
      const msgWA = `Hola ${s.nombre}, te comparto esta breve encuesta de Cunduacán 2027 para confirmar tu participación: ${s.enlace_encuesta}`;
      const urlWA = s.telefono_10 && s.telefono_10.length === 10
        ? `https://wa.me/52${s.telefono_10}?text=${encodeURIComponent(msgWA)}`
        : `https://wa.me/?text=${encodeURIComponent(msgWA)}`;

      return `
        <div class="promovido-item-card ${yaContesto ? 'contestado' : ''}">
          <div style="flex:1 1 200px; min-width:0;">
            <div style="font-weight:700; color:var(--morado-oscuro); font-size:0.94rem;">
              ${idx + 1}. ${escaparHTMLAuditoria(s.nombre)}
            </div>
            <div style="font-size:0.8rem; color:#6b7280; margin-top:2px;">
              Sección ${escaparHTMLAuditoria(s.seccion)}${s.telefono_10 ? ` · Tel: ${escaparHTMLAuditoria(s.telefono_10)}` : ' · Sin teléfono registrado'}
            </div>
          </div>
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            ${yaContesto
              ? '<span class="badge badge-verde">✓ Contestada</span>'
              : `<a href="${urlWA}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-verde" style="text-decoration:none;">📲 Enviar encuesta</a>
                 <button type="button" class="btn btn-sm btn-gris" onclick="copiarEnlaceTexto('${escaparHTMLAuditoria(s.enlace_encuesta)}', this)">📋 Copiar</button>`}
          </div>
        </div>
      `;
    }).join('');
  } catch (err) {
    console.error('Error cargando vista pública de promotor:', err);
    if (tituloEl) tituloEl.textContent = 'Error de conexión';
    mostrarAlertaAuditoria('pub-prom-error', 'No se pudo cargar tu lista. Verifica tu conexión a internet e intenta de nuevo.', 'error');
  }
}

async function cargarVistaPublicaEncuesta(token) {
  tokenEncuestaPublicaActual = token;
  const saludoEl = document.getElementById('pub-enc-saludo');
  const secEl = document.getElementById('pub-enc-seccion');
  const formEl = document.getElementById('form-pub-encuesta');
  const promNomEl = document.getElementById('pub-enc-promotor-nombre');
  const telEl = document.getElementById('pub-enc-telefono');
  const exitoEl = document.getElementById('pub-enc-exito');

  if (formEl && !formEl.dataset.enlazado) {
    formEl.dataset.enlazado = '1';
    formEl.addEventListener('submit', enviarEncuestaPublica);
  }

  try {
    const res = await fetch(`/api/publico/encuesta/${encodeURIComponent(token)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      if (saludoEl) saludoEl.textContent = 'Enlace no disponible';
      if (secEl) secEl.textContent = '';
      mostrarAlertaAuditoria('pub-enc-error', data.error || 'Este enlace de encuesta no es válido.', 'error');
      return;
    }

    const s = data.simpatizante || {};
    if (saludoEl) saludoEl.textContent = `Hola, ${s.nombre || 'ciudadano'}`;
    if (secEl) secEl.textContent = `Sección ${s.seccion || ''} · Tu participación nos ayuda a mejorar Cunduacán.`;

    if (data.ya_contestada) {
      mostrarPantallaExitoEncuesta(data.folio, data.wa_habilitado, data.wa_url);
      return;
    }

    if (promNomEl) promNomEl.textContent = s.promotor || 'tu promotor';
    if (telEl && s.telefono_sugerido && s.telefono_sugerido.length === 10) {
      telEl.value = s.telefono_sugerido;
    }

    if (exitoEl) exitoEl.classList.add('oculto');
    if (formEl) formEl.classList.remove('oculto');
  } catch (err) {
    console.error('Error cargando encuesta pública:', err);
    if (saludoEl) saludoEl.textContent = 'Error de conexión';
    mostrarAlertaAuditoria('pub-enc-error', 'No se pudo cargar la encuesta. Verifica tu conexión a internet.', 'error');
  }
}

function mostrarPantallaExitoEncuesta(folio, waHabilitado, waUrl) {
  const formEl = document.getElementById('form-pub-encuesta');
  const exitoEl = document.getElementById('pub-enc-exito');
  const folioEl = document.getElementById('pub-enc-folio-exito');
  const waBloque = document.getElementById('pub-enc-wa-bloque');
  const waLink = document.getElementById('pub-enc-wa-link');

  mostrarAlertaAuditoria('pub-enc-error', '');
  if (formEl) formEl.classList.add('oculto');
  if (exitoEl) exitoEl.classList.remove('oculto');
  if (folioEl) folioEl.textContent = folio || 'CONFIRMADO';

  if (waBloque && waLink) {
    if (waHabilitado && waUrl) {
      waLink.href = waUrl;
      waBloque.classList.remove('oculto');
    } else {
      waBloque.classList.add('oculto');
    }
  }
}

async function enviarEncuestaPublica(e) {
  e.preventDefault();
  if (enviandoEncuestaPublica || !tokenEncuestaPublicaActual) return;

  const telRaw = document.getElementById('pub-enc-telefono')?.value || '';
  const tel10 = normalizarTelefono10UI(telRaw);
  const conoce = document.querySelector('input[name="pub_conoce"]:checked')?.value || '';
  const apoya = document.querySelector('input[name="pub_apoya"]:checked')?.value || '';
  const necesidad = document.querySelector('input[name="pub_necesidad"]:checked')?.value || '';
  const detalle = (document.getElementById('pub-enc-necesidad-detalle')?.value || '').trim();

  if (!/^\d{10}$/.test(tel10)) {
    mostrarAlertaAuditoria('pub-enc-error', 'Ingresa un número de celular válido a 10 dígitos.', 'alerta');
    document.getElementById('pub-enc-telefono')?.focus();
    return;
  }

  if (!conoce || !apoya || !necesidad) {
    mostrarAlertaAuditoria('pub-enc-error', 'Responde las 3 preguntas antes de enviar.', 'alerta');
    return;
  }

  const btnEnviar = document.getElementById('btn-pub-enc-enviar');
  enviandoEncuestaPublica = true;
  if (btnEnviar) {
    btnEnviar.disabled = true;
    btnEnviar.textContent = 'Enviando...';
  }
  mostrarAlertaAuditoria('pub-enc-error', '');

  let coords = null;
  try {
    coords = await obtenerCoordenadasAfinadas(7500, 25);
  } catch (geoErr) {
    enviandoEncuestaPublica = false;
    if (btnEnviar) {
      btnEnviar.disabled = false;
      btnEnviar.textContent = 'Enviar';
    }
    const esPermisoDenegado = geoErr && (geoErr.code === 1 || geoErr.message === 'DENEGADO');
    const msgPermiso = esPermisoDenegado
      ? 'Tu encuesta no se envía si no aceptas el permiso. Acepta el permiso en tu navegador y vuelve a presionar Enviar.'
      : 'Tu encuesta no se envía si no aceptas el permiso o activas la señal de tu dispositivo. Intenta presionar Enviar nuevamente.';
    mostrarAlertaAuditoria('pub-enc-error', msgPermiso, 'error');
    return;
  }

  try {
    const res = await fetch(`/api/publico/encuesta/${encodeURIComponent(tokenEncuestaPublicaActual)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        telefono: tel10,
        conoce_promotor: conoce,
        apoya_proyecto: apoya,
        necesidad_categoria: necesidad,
        necesidad_detalle: detalle,
        lat: coords.lat,
        lng: coords.lng,
        accuracy: coords.accuracy,
        device_hash: obtenerOHacerDeviceHash()
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      mostrarAlertaAuditoria('pub-enc-error', data.error || 'No se pudo registrar tu encuesta.', 'error');
      return;
    }

    mostrarPantallaExitoEncuesta(data.folio, data.wa_habilitado, data.wa_url);
  } catch (err) {
    console.error('Error enviando encuesta pública:', err);
    mostrarAlertaAuditoria('pub-enc-error', 'Error de conexión al enviar. Verifica tu internet e intenta de nuevo.', 'error');
  } finally {
    enviandoEncuestaPublica = false;
    if (btnEnviar) {
      btnEnviar.disabled = false;
      btnEnviar.textContent = 'Enviar';
    }
  }
}

// ==========================================
// PANEL DE AUDITORÍA (ADMIN Y CAPTURISTA CON ZONAS ASIGNADAS)
// ==========================================
function configurarFormulariosAuditoria() {
  if (eventosAuditoriaConfigurados) return;
  eventosAuditoriaConfigurados = true;

  const formCfg = document.getElementById('form-aud-config');
  if (formCfg) formCfg.addEventListener('submit', guardarConfigAuditoria);

  const formLin = document.getElementById('form-aud-linea');
  if (formLin) formLin.addEventListener('submit', agregarLineaWhatsAppAuditoria);
}

function cambiarTabAuditoria(tab) {
  tabAuditoriaActiva = tab;
  const paneles = {
    respuestas: document.getElementById('aud-panel-respuestas'),
    enlaces: document.getElementById('aud-panel-enlaces'),
    lineas: document.getElementById('aud-panel-lineas'),
    necesidades: document.getElementById('aud-panel-necesidades')
  };
  const botones = {
    respuestas: document.getElementById('aud-tab-btn-respuestas'),
    enlaces: document.getElementById('aud-tab-btn-enlaces'),
    lineas: document.getElementById('aud-tab-btn-lineas'),
    necesidades: document.getElementById('aud-tab-btn-necesidades')
  };

  Object.keys(paneles).forEach(k => {
    if (paneles[k]) paneles[k].classList.toggle('oculto', k !== tab);
    if (botones[k]) {
      botones[k].classList.toggle('btn-morado', k === tab);
      botones[k].classList.toggle('btn-gris', k !== tab);
    }
  });
}

function aplicarPermisosVistaAuditoria() {
  const esAdmin = esSuperUsuario();
  const cardCfgGeneral = document.getElementById('card-aud-config-general');
  const btnTabLineas = document.getElementById('aud-tab-btn-lineas');
  const tituloFormLin = document.getElementById('aud-titulo-form-linea');
  const grpZonaIni = document.getElementById('grupo-aud-lin-zona-ini');
  const grpZonaFin = document.getElementById('grupo-aud-lin-zona-fin');
  const inputNomLin = document.getElementById('aud-lin-nombre');

  if (cardCfgGeneral) cardCfgGeneral.classList.toggle('oculto', !esAdmin);
  if (btnTabLineas) btnTabLineas.textContent = esAdmin ? '📱 Líneas WhatsApp' : '📱 Mi Línea WhatsApp';
  if (tituloFormLin) {
    tituloFormLin.textContent = esAdmin
      ? 'Agregar Línea de WhatsApp Business'
      : 'Registrar Mi Línea de WhatsApp Business';
  }
  if (grpZonaIni) grpZonaIni.classList.toggle('oculto', !esAdmin);
  if (grpZonaFin) grpZonaFin.classList.toggle('oculto', !esAdmin);

  if (!esAdmin) {
    const zonas = Array.isArray(cacheAuditoriaContexto.zonas_asignadas) ? cacheAuditoriaContexto.zonas_asignadas : [];
    if (inputNomLin && !inputNomLin.value) {
      inputNomLin.value = (usuarioActual?.nombre || usuarioActual?.usuario || '').toUpperCase();
    }
    if (zonas.length === 0) {
      mostrarAlertaAuditoria(
        'aud-aviso-zonas-capturista',
        'El administrador aún no te ha asignado zonas para auditar. Solicita al administrador asignar tus zonas en Usuarios y Equipo.',
        'alerta'
      );
      mostrarAlertaAuditoria(
        'aud-info-linea-capturista',
        'Cuando el administrador te asigne zonas, podrás registrar aquí tu número de WhatsApp Business.',
        'alerta'
      );
    } else {
      const zTexto = zonas.map(z => `Zona ${z}`).join(', ');
      mostrarAlertaAuditoria(
        'aud-aviso-zonas-capturista',
        `🛡️ Alcance de auditoría asignado: ${zTexto} (${cacheAuditoriaContexto.total_secciones_asignadas || 0} secciones). Solo ves promotores y encuestas de tu territorio.`,
        'info'
      );
      mostrarAlertaAuditoria(
        'aud-info-linea-capturista',
        `Tu número de WhatsApp Business recibirá automáticamente los folios de confirmación de: ${zTexto}.`,
        'ok'
      );
    }
  } else {
    mostrarAlertaAuditoria('aud-aviso-zonas-capturista', '');
    mostrarAlertaAuditoria('aud-info-linea-capturista', '');
  }
}

async function cargarAuditoria() {
  if (!esSuperUsuario() && !esCapturista()) return;
  configurarFormulariosAuditoria();

  const headers = obtenerHeadersAuditoria(false);

  try {
    const [cfgRes, resumenRes, promsRes] = await Promise.all([
      fetch('/api/auditoria/config', { headers }),
      fetch('/api/auditoria/resumen', { headers }),
      fetch('/api/auditoria/promotores-enlaces', { headers })
    ]);

    if (cfgRes.ok) {
      const cfgData = await cfgRes.json();
      cacheAuditoriaConfig = cfgData.config || { wa_habilitado: false, modo_reparto: 'ROTACION' };
      cacheAuditoriaLineas = Array.isArray(cfgData.lineas) ? cfgData.lineas : [];
      cacheAuditoriaContexto = cfgData.contexto || {
        es_admin: esSuperUsuario(),
        es_capturista: esCapturista(),
        zonas_asignadas: [],
        total_secciones_asignadas: 0
      };
    }
    if (resumenRes.ok) {
      const resData = await resumenRes.json();
      cacheAuditoriaRespuestas = Array.isArray(resData.respuestas) ? resData.respuestas : [];
      cacheAuditoriaNecesidades = Array.isArray(resData.necesidades) ? resData.necesidades : [];
    }
    if (promsRes.ok) {
      const promsData = await promsRes.json();
      cacheAuditoriaPromotores = Array.isArray(promsData) ? promsData : [];
    }

    const chkWa = document.getElementById('aud-cfg-wa-habilitado');
    const selModo = document.getElementById('aud-cfg-modo-reparto');
    if (chkWa) chkWa.checked = Boolean(cacheAuditoriaConfig.wa_habilitado);
    if (selModo) selModo.value = cacheAuditoriaConfig.modo_reparto || 'ROTACION';

    aplicarPermisosVistaAuditoria();
    actualizarKPIsAuditoria();
    renderizarRespuestasAuditoria();
    renderizarEnlacesPromotoresAuditoria();
    renderizarLineasAuditoria();
    renderizarNecesidadesAuditoria();
  } catch (err) {
    console.error('Error cargando auditoría:', err);
  }
}

function actualizarKPIsAuditoria() {
  const total = cacheAuditoriaRespuestas.length;
  const auditadas = cacheAuditoriaRespuestas.filter(r => r.estado === 'AUDITADO').length;
  const alertas = cacheAuditoriaRespuestas.filter(r => r.estado === 'CON_ALERTA' || (r.alertas_lista && r.alertas_lista.length > 0)).length;
  const lineasActivas = cacheAuditoriaLineas.filter(l => Boolean(l.activa)).length;

  const elRec = document.getElementById('aud-kpi-recibidas');
  const elAud = document.getElementById('aud-kpi-auditadas');
  const elAle = document.getElementById('aud-kpi-alertas');
  const elLin = document.getElementById('aud-kpi-lineas');
  const elWaEst = document.getElementById('aud-kpi-wa-estado');

  if (elRec) elRec.textContent = total;
  if (elAud) elAud.textContent = auditadas;
  if (elAle) elAle.textContent = alertas;
  if (elLin) elLin.textContent = lineasActivas;
  if (elWaEst) {
    if (cacheAuditoriaConfig.wa_habilitado) {
      elWaEst.textContent = lineasActivas > 0
        ? (esSuperUsuario()
            ? `Activo (${cacheAuditoriaConfig.modo_reparto === 'ZONAS' ? 'Por zonas' : 'Rotación'})`
            : 'Tu línea activa')
        : 'Activo (sin línea registrada)';
    } else {
      elWaEst.textContent = 'Desactivado por admin (solo web)';
    }
  }
}

function traducirAlertaAuditoria(codigo) {
  if (codigo === 'TELEFONO_DE_PROMOTOR') return '🚨 Tel. pertenece a promotor';
  if (codigo === 'BAJA_PRECISION_GPS') return 'GPS baja precisión (>150m)';
  if (codigo === 'TELEFONO_DISTINTO_AL_PADRON') return 'Tel. distinto al padrón';
  if (codigo === 'MISMO_DISPOSITIVO') return 'Mismo dispositivo';
  if (codigo === 'FUERA_DE_CUNDUACAN') return 'GPS fuera de Cunduacán';
  if (codigo === 'NO_CONOCE_PROMOTOR') return 'No conoce al promotor';
  if (codigo === 'NO_APOYA_PROYECTO') return 'No apoya el proyecto';
  if (String(codigo).startsWith('FUERA_DE_SECCION_EN_')) {
    return `GPS en Sec. ${String(codigo).replace('FUERA_DE_SECCION_EN_', '')}`;
  }
  return codigo;
}

function etiquetaConocePromotor(val) {
  if (val === 'SI_INVITO') return 'Sí, lo invitó';
  if (val === 'CONOZCO_NO_REGISTRO') return 'Lo conoce (no lo registró)';
  if (val === 'NO_CONOZCO') return 'No lo conoce';
  return '-';
}

function etiquetaApoyaProyecto(val) {
  if (val === 'SI_APOYO') return 'Sí apoya';
  if (val === 'VALORANDO') return 'Valorando';
  if (val === 'NO_INTERESA') return 'No le interesa';
  return '-';
}

function badgeEstadoAuditoria(estado) {
  if (estado === 'AUDITADO') return '<span class="badge badge-verde">✅ Auditado</span>';
  if (estado === 'RECHAZADO') return '<span class="badge badge-rojo">❌ Rechazado</span>';
  if (estado === 'CON_ALERTA') return '<span class="badge badge-rojo">⚠️ Con Alerta</span>';
  if (estado === 'WEB_RECIBIDA') return '<span class="badge badge-ambar">🟡 Web + GPS</span>';
  return '<span class="badge badge-morado" style="background:#f3f4f6; color:#4b5563;">Pendiente</span>';
}

function obtenerRespuestasAuditoriaFiltradas() {
  const fBusq = quitarAcentosPreservandoEnie(document.getElementById('aud-filtro-busqueda')?.value || '').trim().toUpperCase();
  const fSec = (document.getElementById('aud-filtro-seccion')?.value || '').trim();
  const fEst = document.getElementById('aud-filtro-estado')?.value || 'todos';

  return cacheAuditoriaRespuestas.filter(r => {
    if (fSec && !String(r.seccion || '').includes(fSec)) return false;
    if (fEst !== 'todos' && r.estado !== fEst) return false;
    if (fBusq) {
      const txt = `${r.folio || ''} ${r.simpatizante_nombre || ''} ${r.promotor_nombre || ''} ${r.telefono_confirmado || ''} ${r.necesidad_categoria || ''}`.toUpperCase();
      if (!txt.includes(fBusq)) return false;
    }
    return true;
  });
}

function renderizarRespuestasAuditoria() {
  const tbody = document.getElementById('aud-tabla-respuestas-body');
  if (!tbody) return;

  const filtradas = obtenerRespuestasAuditoriaFiltradas();
  const cntEl = document.getElementById('aud-contador-respuestas');
  if (cntEl) cntEl.textContent = filtradas.length;

  const fBusq = (document.getElementById('aud-filtro-busqueda')?.value || '').trim();
  const fSec = (document.getElementById('aud-filtro-seccion')?.value || '').trim();
  const fEst = document.getElementById('aud-filtro-estado')?.value || 'todos';
  const meta = paginarLista('auditoriaRespuestas', filtradas, `${fBusq}|${fSec}|${fEst}`);

  if (meta.itemsPagina.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#6b7280; padding:16px;">Aún no hay encuestas recibidas con este filtro.</td></tr>';
    renderizarPaginacion('auditoriaRespuestas', tbody, meta);
    return;
  }

  const esAdmin = esSuperUsuario();

  tbody.innerHTML = meta.itemsPagina.map(r => {
    const alertasHtml = (r.alertas_lista || []).length > 0
      ? (r.alertas_lista || []).map(a => `<span class="alerta-pill">${escaparHTMLAuditoria(traducirAlertaAuditoria(a))}</span>`).join('')
      : '<span style="color:#15803d; font-size:0.78rem; font-weight:600;">✓ Sin alertas</span>';

    const notaPinRetenido = r.estado === 'CON_ALERTA'
      ? '<div style="font-size:0.72rem; color:#b45309; margin-top:2px;">🔒 Pin retenido fuera del mapa hasta aprobar</div>'
      : '';

    const urlMaps = `https://www.google.com/maps?q=${encodeURIComponent(`${r.lat},${r.lng}`)}`;
    const fechaTxt = r.creado_en
      ? new Date(r.creado_en).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })
      : '';

    return `
      <tr>
        <td>
          <strong style="font-family:monospace;">${escaparHTMLAuditoria(r.folio)}</strong><br>
          ${badgeEstadoAuditoria(r.estado)}
          <div style="font-size:0.74rem; color:#6b7280; margin-top:2px;">${fechaTxt}</div>
        </td>
        <td>
          <span class="badge badge-morado">${escaparHTMLAuditoria(r.seccion)}</span><br>
          <strong>${escaparHTMLAuditoria(r.simpatizante_nombre || 'Sin nombre')}</strong>
        </td>
        <td style="font-size:0.82rem;">${escaparHTMLAuditoria(r.promotor_nombre || '-')}</td>
        <td style="font-size:0.81rem;">
          <strong>📞 ${escaparHTMLAuditoria(r.telefono_confirmado)}</strong><br>
          Promotor: <strong>${etiquetaConocePromotor(r.conoce_promotor)}</strong><br>
          Proyecto: <strong>${etiquetaApoyaProyecto(r.apoya_proyecto)}</strong><br>
          Necesidad: <strong>${escaparHTMLAuditoria(r.necesidad_categoria)}</strong>${r.necesidad_detalle ? ` (${escaparHTMLAuditoria(r.necesidad_detalle)})` : ''}
        </td>
        <td style="font-size:0.8rem;">
          <a href="${urlMaps}" target="_blank" rel="noopener noreferrer" style="color:var(--morado-principal); font-weight:700; text-decoration:none;">📍 Ver punto GPS</a>
          ${r.accuracy_metros ? `<span style="color:${r.accuracy_metros > 150 ? '#b91c1c' : '#6b7280'}; font-weight:${r.accuracy_metros > 150 ? '700' : '400'};"> (±${r.accuracy_metros}m)</span>` : ''}
          ${r.linea_wa_telefono ? `<div style="font-size:0.74rem; color:#6b7280;">Línea WA: ${escaparHTMLAuditoria(r.linea_wa_telefono)}</div>` : ''}
          <div style="margin-top:4px;">${alertasHtml}</div>
          ${notaPinRetenido}
        </td>
        <td class="no-print">
          <div style="display:flex; gap:5px; flex-wrap:wrap;">
            ${r.estado !== 'AUDITADO'
              ? `<button type="button" class="btn btn-sm btn-verde" onclick="actualizarDictamenAuditoria(${r.id}, 'AUDITADO')">✅ Aprobar</button>`
              : ''}
            ${r.estado !== 'RECHAZADO'
              ? `<button type="button" class="btn btn-sm btn-ambar" onclick="actualizarDictamenAuditoria(${r.id}, 'RECHAZADO')">❌ Rechazar</button>`
              : ''}
            ${esAdmin
              ? `<button type="button" class="btn btn-sm btn-rojo" onclick="eliminarRespuestaAuditoria(${r.id})" title="Eliminar prueba">🗑️</button>`
              : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');

  renderizarPaginacion('auditoriaRespuestas', tbody, meta);
}

async function actualizarDictamenAuditoria(id, nuevoEstado) {
  try {
    const res = await fetch(`/api/auditoria/respuestas/${id}/dictamen`, {
      method: 'PATCH',
      headers: obtenerHeadersAuditoria(true),
      body: JSON.stringify({ estado: nuevoEstado, wa_confirmado: nuevoEstado === 'AUDITADO' })
    });
    if (res.ok) {
      await cargarAuditoria();
    } else {
      const data = await res.json().catch(() => ({}));
      alert(data.error || 'No se pudo actualizar el dictamen.');
    }
  } catch (err) {
    console.error('Error dictaminando auditoría:', err);
  }
}

async function eliminarRespuestaAuditoria(id) {
  if (!esSuperUsuario()) return;
  if (!confirm('¿Eliminar esta respuesta de auditoría? El simpatizante volverá a estado PENDIENTE.')) return;
  try {
    const res = await fetch(`/api/auditoria/respuestas/${id}?rol=admin`, {
      method: 'DELETE',
      headers: obtenerHeadersAuditoria(true),
      body: JSON.stringify({ rol: 'admin' })
    });
    if (res.ok) {
      await cargarAuditoria();
    } else {
      const data = await res.json().catch(() => ({}));
      alert(data.error || 'No se pudo eliminar la respuesta.');
    }
  } catch (err) {
    console.error('Error eliminando respuesta de auditoría:', err);
  }
}

// ==========================================
// TAB 2: ENLACES DE PROMOTORES CON DESPLEGABLE DE SUS 15 PROMOVIDOS
// ==========================================
function toggleExpandirPromotorAuditoria(promId) {
  const clave = String(promId);
  if (promotoresAuditoriaExpandidos.has(clave)) {
    promotoresAuditoriaExpandidos.delete(clave);
  } else {
    promotoresAuditoriaExpandidos.add(clave);
  }
  renderizarEnlacesPromotoresAuditoria();
}

function renderizarEnlacesPromotoresAuditoria() {
  const tbody = document.getElementById('aud-tabla-promotores-body');
  if (!tbody) return;

  const fSec = (document.getElementById('aud-prom-filtro-seccion')?.value || '').trim();
  const fBusq = quitarAcentosPreservandoEnie(document.getElementById('aud-prom-filtro-busqueda')?.value || '').trim().toUpperCase();

  const filtrados = cacheAuditoriaPromotores.filter(p => {
    if (fSec && !String(p.seccion || '').includes(fSec)) return false;
    if (fBusq) {
      const txtProm = `${p.nombre} ${p.localidad || ''} ${p.telefono || ''}`.toUpperCase();
      const enPromovidos = (p.promovidos || []).some(s =>
        `${s.nombre || ''} ${s.folio || ''} ${s.telefono || ''}`.toUpperCase().includes(fBusq)
      );
      if (!txtProm.includes(fBusq) && !enPromovidos) return false;
    }
    return true;
  });

  const cntEl = document.getElementById('aud-contador-promotores');
  if (cntEl) cntEl.textContent = filtrados.length;

  const meta = paginarLista('auditoriaPromotores', filtrados, `${fSec}|${fBusq}`);

  if (meta.itemsPagina.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:#6b7280; padding:16px;">No hay promotores disponibles en tu alcance con este filtro.</td></tr>';
    renderizarPaginacion('auditoriaPromotores', tbody, meta);
    return;
  }

  tbody.innerHTML = meta.itemsPagina.map(p => {
    const clave = String(p.id);
    const estaExpandido = promotoresAuditoriaExpandidos.has(clave);
    const promovidos = Array.isArray(p.promovidos) ? p.promovidos : [];
    const contestados = Number(p.auditados || 0) + Number(p.web_recibidas || 0) + Number(p.con_alerta || 0);
    const msgWA = `Hola ${p.nombre}, aquí tienes tu enlace personal para enviar la encuesta a tus promovidos de la Sección ${p.seccion}: ${p.enlace_promotor}`;
    const urlWA = p.telefono && p.telefono.length === 10
      ? `https://wa.me/52${p.telefono}?text=${encodeURIComponent(msgWA)}`
      : `https://wa.me/?text=${encodeURIComponent(msgWA)}`;

    const filaPromotor = `
      <tr class="fila-promotor-click ${estaExpandido ? 'expandida' : ''}" onclick="toggleExpandirPromotorAuditoria(${p.id})">
        <td><span class="badge badge-morado">${escaparHTMLAuditoria(p.seccion)}</span></td>
        <td>
          <span class="indicador-expandir">${estaExpandido ? '▼' : '▶'}</span>
          <strong>${escaparHTMLAuditoria(p.nombre)}</strong>
          <div style="font-size:0.78rem; color:#6b7280; padding-left:20px;">${escaparHTMLAuditoria(p.localidad || '')}</div>
        </td>
        <td>${escaparHTMLAuditoria(p.telefono || '-')}</td>
        <td style="font-size:0.8rem;">
          <strong>${contestados} / ${p.total || 0}</strong> contestadas (Meta: ${META_SIMPATIZANTES_PROMOTOR})
          <div style="margin-top:3px; display:flex; gap:4px; flex-wrap:wrap;">
            <span class="badge badge-verde">✅ ${p.auditados || 0}</span>
            ${(p.web_recibidas || 0) > 0 ? `<span class="badge badge-ambar">🟡 ${p.web_recibidas}</span>` : ''}
            ${(p.con_alerta || 0) > 0 ? `<span class="badge badge-rojo">⚠️ ${p.con_alerta}</span>` : ''}
            ${(p.rechazados || 0) > 0 ? `<span class="badge badge-rojo">❌ ${p.rechazados}</span>` : ''}
          </div>
        </td>
        <td class="no-print" onclick="event.stopPropagation()">
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <a href="${urlWA}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-verde" style="text-decoration:none;">📲 Enviar por WA</a>
            <button type="button" class="btn btn-sm btn-editar" onclick="copiarEnlaceTexto('${escaparHTMLAuditoria(p.enlace_promotor)}', this)">📋 Copiar enlace</button>
          </div>
        </td>
      </tr>
    `;

    if (!estaExpandido) return filaPromotor;

    const contenidoDetalle = promovidos.length === 0
      ? '<div class="detalle-vacio">Este promotor aún no tiene simpatizantes vinculados en el padrón.</div>'
      : `
        <div class="tabla-wrap">
          <table class="subtabla-detalle">
            <thead>
              <tr>
                <th>#</th>
                <th>Simpatizante</th>
                <th>Teléfono</th>
                <th>Estatus Auditoría / Folio</th>
                <th>GPS / Alertas</th>
                <th class="no-print">Acción</th>
              </tr>
            </thead>
            <tbody>
              ${promovidos.map((s, idx) => {
                const alertasHtml = (s.alertas_lista || []).length > 0
                  ? (s.alertas_lista || []).map(a => `<span class="alerta-pill">${escaparHTMLAuditoria(traducirAlertaAuditoria(a))}</span>`).join('')
                  : (s.respuesta_id ? '<span style="color:#15803d; font-size:0.76rem; font-weight:600;">✓ Sin alertas</span>' : '<span style="color:#9ca3af; font-size:0.76rem;">Sin contestar</span>');

                const gpsHtml = (s.lat !== null && s.lng !== null)
                  ? `<a href="https://www.google.com/maps?q=${encodeURIComponent(`${s.lat},${s.lng}`)}" target="_blank" rel="noopener noreferrer" style="color:var(--morado-principal); font-weight:700; text-decoration:none; font-size:0.78rem;">📍 GPS${s.accuracy_metros ? ` (±${s.accuracy_metros}m)` : ''}</a>`
                  : '';

                const msgSimp = `Hola ${s.nombre}, te comparto esta breve encuesta de Cunduacán 2027 para confirmar tu participación: ${s.enlace_encuesta}`;
                const urlSimpWA = s.telefono && s.telefono.length === 10
                  ? `https://wa.me/52${s.telefono}?text=${encodeURIComponent(msgSimp)}`
                  : `https://wa.me/?text=${encodeURIComponent(msgSimp)}`;

                const accionesHtml = s.respuesta_id
                  ? `<div style="display:flex; gap:4px; flex-wrap:wrap;">
                       ${s.estado !== 'AUDITADO' ? `<button type="button" class="btn btn-sm btn-verde" onclick="actualizarDictamenAuditoria(${s.respuesta_id}, 'AUDITADO')">✅ Aprobar</button>` : ''}
                       ${s.estado !== 'RECHAZADO' ? `<button type="button" class="btn btn-sm btn-ambar" onclick="actualizarDictamenAuditoria(${s.respuesta_id}, 'RECHAZADO')">❌ Rechazar</button>` : ''}
                     </div>`
                  : (s.enlace_encuesta
                      ? `<div style="display:flex; gap:4px; flex-wrap:wrap;">
                           <a href="${urlSimpWA}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-verde" style="text-decoration:none;">📲 Encuesta</a>
                           <button type="button" class="btn btn-sm btn-gris" onclick="copiarEnlaceTexto('${escaparHTMLAuditoria(s.enlace_encuesta)}', this)">📋</button>
                         </div>`
                      : '-');

                return `
                  <tr>
                    <td><strong>${idx + 1}</strong></td>
                    <td>
                      <strong>${escaparHTMLAuditoria(s.nombre)}</strong>
                      <div style="font-size:0.74rem; color:#6b7280;">Sec. ${escaparHTMLAuditoria(s.seccion)}${s.localidad ? ` · ${escaparHTMLAuditoria(s.localidad)}` : ''}</div>
                    </td>
                    <td style="font-size:0.8rem;">
                      ${escaparHTMLAuditoria(s.telefono_confirmado || s.telefono || '-')}
                    </td>
                    <td>
                      ${badgeEstadoAuditoria(s.estado)}
                      ${s.folio ? `<div style="font-family:monospace; font-size:0.75rem; color:#4b5563; margin-top:2px;">${escaparHTMLAuditoria(s.folio)}</div>` : ''}
                    </td>
                    <td>
                      ${gpsHtml}
                      <div style="margin-top:2px;">${alertasHtml}</div>
                    </td>
                    <td class="no-print">${accionesHtml}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;

    const filaDetalle = `
      <tr class="fila-detalle-promotor">
        <td colspan="5">
          <div class="panel-detalle-promotor">
            <div class="panel-detalle-header">
              <strong>Promovidos de ${escaparHTMLAuditoria(p.nombre)} (${promovidos.length} registrados)</strong>
              <div class="panel-detalle-badges">
                <span class="badge badge-verde">Auditados: ${p.auditados || 0}</span>
                <span class="badge badge-ambar">Web + GPS: ${p.web_recibidas || 0}</span>
                <span class="badge badge-rojo">Con Alerta: ${p.con_alerta || 0}</span>
                <span class="badge badge-morado">Pendientes: ${Math.max(0, promovidos.length - contestados - Number(p.rechazados || 0))}</span>
              </div>
            </div>
            ${contenidoDetalle}
          </div>
        </td>
      </tr>
    `;

    return filaPromotor + filaDetalle;
  }).join('');

  renderizarPaginacion('auditoriaPromotores', tbody, meta);
}

// ==========================================
// TAB 3: LÍNEAS WHATSAPP BUSINESS (ADMIN Y CAPTURISTA)
// ==========================================
async function guardarConfigAuditoria(e) {
  e.preventDefault();
  if (!esSuperUsuario()) return;
  const waHabilitado = Boolean(document.getElementById('aud-cfg-wa-habilitado')?.checked);
  const modoReparto = document.getElementById('aud-cfg-modo-reparto')?.value || 'ROTACION';

  try {
    const res = await fetch('/api/auditoria/config', {
      method: 'PATCH',
      headers: obtenerHeadersAuditoria(true),
      body: JSON.stringify({ wa_habilitado: waHabilitado, modo_reparto: modoReparto })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      mostrarAlertaAuditoria('aud-estado-config', data.error || 'No se pudo guardar la configuración.', 'error');
      return;
    }
    cacheAuditoriaConfig = data.config || { wa_habilitado: waHabilitado, modo_reparto: modoReparto };
    actualizarKPIsAuditoria();
    mostrarAlertaAuditoria(
      'aud-estado-config',
      waHabilitado
        ? '✓ Envío final a WhatsApp Business activado.'
        : '✓ Guardado: WhatsApp desactivado (las encuestas solo se registran en web).',
      'ok'
    );
  } catch {
    mostrarAlertaAuditoria('aud-estado-config', 'Error de conexión al guardar la configuración.', 'error');
  }
}

async function agregarLineaWhatsAppAuditoria(e) {
  e.preventDefault();
  const payload = {
    nombre_operador: document.getElementById('aud-lin-nombre')?.value.trim() || '',
    telefono: document.getElementById('aud-lin-telefono')?.value.trim() || '',
    zona_inicio: Number(document.getElementById('aud-lin-zona-ini')?.value) || 1,
    zona_fin: Number(document.getElementById('aud-lin-zona-fin')?.value) || 20,
    activa: true
  };

  try {
    const res = await fetch('/api/auditoria/lineas', {
      method: 'POST',
      headers: obtenerHeadersAuditoria(true),
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      mostrarAlertaAuditoria('aud-estado-lineas', data.error || 'No se pudo agregar la línea.', 'error');
      return;
    }
    document.getElementById('form-aud-linea')?.reset();
    if (document.getElementById('aud-lin-zona-ini')) document.getElementById('aud-lin-zona-ini').value = '1';
    if (document.getElementById('aud-lin-zona-fin')) document.getElementById('aud-lin-zona-fin').value = '20';
    mostrarAlertaAuditoria('aud-estado-lineas', '✓ Línea de WhatsApp Business agregada correctamente.', 'ok');
    await cargarAuditoria();
  } catch {
    mostrarAlertaAuditoria('aud-estado-lineas', 'Error de conexión al agregar la línea.', 'error');
  }
}

async function toggleLineaWhatsAppAuditoria(id, activa) {
  try {
    const res = await fetch(`/api/auditoria/lineas/${id}`, {
      method: 'PATCH',
      headers: obtenerHeadersAuditoria(true),
      body: JSON.stringify({ activa: Boolean(activa) })
    });
    if (res.ok) await cargarAuditoria();
  } catch (err) {
    console.error('Error actualizando línea WA:', err);
  }
}

async function eliminarLineaWhatsAppAuditoria(id) {
  if (!confirm('¿Eliminar esta línea de WhatsApp Business?')) return;
  try {
    const res = await fetch(`/api/auditoria/lineas/${id}`, {
      method: 'DELETE',
      headers: obtenerHeadersAuditoria(false)
    });
    if (res.ok) await cargarAuditoria();
  } catch (err) {
    console.error('Error eliminando línea WA:', err);
  }
}

function renderizarLineasAuditoria() {
  const tbody = document.getElementById('aud-tabla-lineas-body');
  if (!tbody) return;

  if (cacheAuditoriaLineas.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#6b7280; padding:14px;">Aún no hay líneas de WhatsApp Business registradas.</td></tr>';
    return;
  }

  tbody.innerHTML = cacheAuditoriaLineas.map(l => {
    const zonasTexto = l.owner_zonas_auditoria || l.zonas_asignadas
      ? `Zonas: ${l.owner_zonas_auditoria || l.zonas_asignadas}`
      : `Zonas ${l.zona_inicio} – ${l.zona_fin}`;

    const ownerBadge = l.owner_usuario
      ? `<div style="font-size:0.74rem; color:#6b7280;">Capturista: <strong>${escaparHTMLAuditoria(l.owner_usuario)}</strong></div>`
      : '<div style="font-size:0.74rem; color:#6b7280;">Línea general (Admin)</div>';

    return `
      <tr>
        <td>
          <strong>${escaparHTMLAuditoria(l.nombre_operador)}</strong>
          ${ownerBadge}
        </td>
        <td style="font-family:monospace;">${escaparHTMLAuditoria(l.telefono)}</td>
        <td>${escaparHTMLAuditoria(zonasTexto)}</td>
        <td><span class="badge badge-morado">${l.total_asignados || 0}</span></td>
        <td>${l.activa ? '<span class="badge badge-verde">Activa</span>' : '<span class="badge badge-ambar">Pausada</span>'}</td>
        <td class="no-print">
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm ${l.activa ? 'btn-gris' : 'btn-verde'}" onclick="toggleLineaWhatsAppAuditoria(${l.id}, ${!l.activa})">
              ${l.activa ? 'Pausar' : 'Activar'}
            </button>
            <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarLineaWhatsAppAuditoria(${l.id})">Eliminar</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function renderizarNecesidadesAuditoria() {
  const tbody = document.getElementById('aud-tabla-necesidades-body');
  if (!tbody) return;

  const total = cacheAuditoriaRespuestas.length;
  if (cacheAuditoriaNecesidades.length === 0) {
    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; color:#6b7280; padding:14px;">Aún no hay necesidades reportadas.</td></tr>';
    return;
  }

  tbody.innerHTML = cacheAuditoriaNecesidades.map(n => {
    const pct = total > 0 ? ((n.total / total) * 100).toFixed(1) : '0.0';
    return `
      <tr>
        <td><strong>${escaparHTMLAuditoria(n.categoria)}</strong></td>
        <td><span class="badge badge-morado">${n.total}</span></td>
        <td>
          <strong>${pct}%</strong>
          <div class="progreso-wrap"><div class="progreso-barra verde" style="width:${pct}%;"></div></div>
        </td>
      </tr>
    `;
  }).join('');
}

function exportarExcelAuditoria() {
  const datos = obtenerRespuestasAuditoriaFiltradas().map(r => ({
    Folio: r.folio,
    Estado: r.estado,
    Seccion: r.seccion,
    Simpatizante: r.simpatizante_nombre || '',
    Promotor: r.promotor_nombre || '',
    Telefono_Confirmado: r.telefono_confirmado,
    Conoce_Promotor: etiquetaConocePromotor(r.conoce_promotor),
    Apoya_Proyecto: etiquetaApoyaProyecto(r.apoya_proyecto),
    Necesidad: r.necesidad_categoria,
    Detalle_Necesidad: r.necesidad_detalle || '',
    Latitud: r.lat,
    Longitud: r.lng,
    Precision_Metros: r.accuracy_metros || '',
    Dentro_Seccion: r.dentro_seccion === null ? 'SIN MAPA' : (r.dentro_seccion ? 'SI' : 'NO'),
    Alertas: (r.alertas_lista || []).map(traducirAlertaAuditoria).join('; '),
    Linea_WA_Asignada: r.linea_wa_telefono || '',
    Fecha: r.creado_en || ''
  }));
  const ws = XLSX.utils.json_to_sheet(datos);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Auditoria_Encuestas');
  XLSX.writeFile(wb, 'Auditoria_Simpatizantes_Cunduacan_2027.xlsx');
}