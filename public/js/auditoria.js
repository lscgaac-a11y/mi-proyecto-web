// ==========================================
// 7. AUDITORÍA DE SIMPATIZANTES, ENLACES PÚBLICOS Y LÍNEAS WHATSAPP BUSINESS
// ==========================================
let cacheAuditoriaConfig = { wa_habilitado: false, modo_reparto: 'ROTACION' };
let cacheAuditoriaLineas = [];
let cacheAuditoriaRespuestas = [];
let cacheAuditoriaNecesidades = [];
let cacheAuditoriaPromotores = [];
let tabAuditoriaActiva = 'respuestas';
let eventosAuditoriaConfigurados = false;
let tokenEncuestaPublicaActual = '';
let enviandoEncuestaPublica = false;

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
// DETECCIÓN Y ARRANQUE DE VISTAS PÚBLICAS (SIN LOGIN)
// ==========================================
function detectarRutaPublicaAuditoria() {
  const params = new URLSearchParams(window.location.search || '');
  const tokenPromotor = (params.get('promotor') || '').trim();
  const tokenEncuesta = (params.get('encuesta') || '').trim();
  if (tokenEncuesta) return { tipo: 'encuesta', token: tokenEncuesta };
  if (tokenPromotor) return { tipo: 'promotor', token: tokenPromotor };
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

  return false;
}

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

function obtenerCoordenadasSilenciosas() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('NO_SOPORTADO'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy || 0)
        });
      },
      (err) => {
        reject(err || new Error('DENEGADO'));
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0
      }
    );
  });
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
    coords = await obtenerCoordenadasSilenciosas();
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
// PANEL ADMINISTRATIVO DE AUDITORÍA (SOLO ADMIN)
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

async function cargarAuditoria() {
  if (!esSuperUsuario()) return;
  configurarFormulariosAuditoria();

  try {
    const [cfgRes, resumenRes, promsRes] = await Promise.all([
      fetch('/api/auditoria/config'),
      fetch('/api/auditoria/resumen'),
      fetch('/api/auditoria/promotores-enlaces')
    ]);

    if (cfgRes.ok) {
      const cfgData = await cfgRes.json();
      cacheAuditoriaConfig = cfgData.config || { wa_habilitado: false, modo_reparto: 'ROTACION' };
      cacheAuditoriaLineas = Array.isArray(cfgData.lineas) ? cfgData.lineas : [];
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
    elWaEst.textContent = cacheAuditoriaConfig.wa_habilitado && lineasActivas > 0
      ? `Activo (${cacheAuditoriaConfig.modo_reparto === 'ZONAS' ? 'Por zonas' : 'Rotación'})`
      : 'Desactivado (solo web)';
  }
}

function traducirAlertaAuditoria(codigo) {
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
  return 'No lo conoce';
}

function etiquetaApoyaProyecto(val) {
  if (val === 'SI_APOYO') return 'Sí apoya';
  if (val === 'VALORANDO') return 'Valorando';
  return 'No le interesa';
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

  tbody.innerHTML = meta.itemsPagina.map(r => {
    const badgeEst = r.estado === 'AUDITADO'
      ? '<span class="badge badge-verde">✅ Auditado</span>'
      : (r.estado === 'RECHAZADO'
          ? '<span class="badge badge-rojo">❌ Rechazado</span>'
          : (r.estado === 'CON_ALERTA'
              ? '<span class="badge badge-rojo">⚠️ Con Alerta</span>'
              : '<span class="badge badge-ambar">🟡 Web + GPS</span>'));

    const alertasHtml = (r.alertas_lista || []).length > 0
      ? (r.alertas_lista || []).map(a => `<span class="alerta-pill">${escaparHTMLAuditoria(traducirAlertaAuditoria(a))}</span>`).join('')
      : '<span style="color:#15803d; font-size:0.78rem; font-weight:600;">✓ Sin alertas</span>';

    const urlMaps = `https://www.google.com/maps?q=${encodeURIComponent(`${r.lat},${r.lng}`)}`;
    const fechaTxt = r.creado_en
      ? new Date(r.creado_en).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })
      : '';

    return `
      <tr>
        <td>
          <strong style="font-family:monospace;">${escaparHTMLAuditoria(r.folio)}</strong><br>
          ${badgeEst}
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
          ${r.accuracy_metros ? `<span style="color:#6b7280;"> (±${r.accuracy_metros}m)</span>` : ''}
          ${r.linea_wa_telefono ? `<div style="font-size:0.74rem; color:#6b7280;">Línea WA: ${escaparHTMLAuditoria(r.linea_wa_telefono)}</div>` : ''}
          <div style="margin-top:4px;">${alertasHtml}</div>
        </td>
        <td class="no-print">
          <div style="display:flex; gap:5px; flex-wrap:wrap;">
            ${r.estado !== 'AUDITADO'
              ? `<button type="button" class="btn btn-sm btn-verde" onclick="actualizarDictamenAuditoria(${r.id}, 'AUDITADO')">✅ Aprobar</button>`
              : ''}
            ${r.estado !== 'RECHAZADO'
              ? `<button type="button" class="btn btn-sm btn-ambar" onclick="actualizarDictamenAuditoria(${r.id}, 'RECHAZADO')">❌ Rechazar</button>`
              : ''}
            <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarRespuestaAuditoria(${r.id})" title="Eliminar prueba">🗑️</button>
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
      headers: { 'Content-Type': 'application/json' },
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
  if (!confirm('¿Eliminar esta respuesta de auditoría? El simpatizante volverá a estado PENDIENTE.')) return;
  try {
    const res = await fetch(`/api/auditoria/respuestas/${id}?rol=admin`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', 'X-User-Rol': 'admin' },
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

function renderizarEnlacesPromotoresAuditoria() {
  const tbody = document.getElementById('aud-tabla-promotores-body');
  if (!tbody) return;

  const fSec = (document.getElementById('aud-prom-filtro-seccion')?.value || '').trim();
  const fBusq = quitarAcentosPreservandoEnie(document.getElementById('aud-prom-filtro-busqueda')?.value || '').trim().toUpperCase();

  const filtrados = cacheAuditoriaPromotores.filter(p => {
    if (fSec && !String(p.seccion || '').includes(fSec)) return false;
    if (fBusq && !`${p.nombre} ${p.localidad || ''}`.toUpperCase().includes(fBusq)) return false;
    return true;
  });

  const cntEl = document.getElementById('aud-contador-promotores');
  if (cntEl) cntEl.textContent = filtrados.length;

  const meta = paginarLista('auditoriaPromotores', filtrados, `${fSec}|${fBusq}`);

  if (meta.itemsPagina.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:#6b7280; padding:16px;">No hay promotores registrados con este filtro.</td></tr>';
    renderizarPaginacion('auditoriaPromotores', tbody, meta);
    return;
  }

  tbody.innerHTML = meta.itemsPagina.map(p => {
    const contestados = Number(p.auditados || 0) + Number(p.web_recibidas || 0) + Number(p.con_alerta || 0);
    const msgWA = `Hola ${p.nombre}, aquí tienes tu enlace personal para enviar la encuesta a tus promovidos de la Sección ${p.seccion}: ${p.enlace_promotor}`;
    const urlWA = p.telefono && p.telefono.length === 10
      ? `https://wa.me/52${p.telefono}?text=${encodeURIComponent(msgWA)}`
      : `https://wa.me/?text=${encodeURIComponent(msgWA)}`;

    return `
      <tr>
        <td><span class="badge badge-morado">${escaparHTMLAuditoria(p.seccion)}</span></td>
        <td>
          <strong>${escaparHTMLAuditoria(p.nombre)}</strong>
          <div style="font-size:0.78rem; color:#6b7280;">${escaparHTMLAuditoria(p.localidad || '')}</div>
        </td>
        <td>${escaparHTMLAuditoria(p.telefono || '-')}</td>
        <td style="font-size:0.8rem;">
          <strong>${contestados} / ${p.total || 0}</strong> contestadas
          <div style="margin-top:3px; display:flex; gap:4px; flex-wrap:wrap;">
            <span class="badge badge-verde">✅ ${p.auditados || 0}</span>
            ${(p.con_alerta || 0) > 0 ? `<span class="badge badge-rojo">⚠️ ${p.con_alerta}</span>` : ''}
          </div>
        </td>
        <td class="no-print">
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <a href="${urlWA}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-verde" style="text-decoration:none;">📲 Enviar por WA</a>
            <button type="button" class="btn btn-sm btn-editar" onclick="copiarEnlaceTexto('${escaparHTMLAuditoria(p.enlace_promotor)}', this)">📋 Copiar enlace</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  renderizarPaginacion('auditoriaPromotores', tbody, meta);
}

async function guardarConfigAuditoria(e) {
  e.preventDefault();
  const waHabilitado = Boolean(document.getElementById('aud-cfg-wa-habilitado')?.checked);
  const modoReparto = document.getElementById('aud-cfg-modo-reparto')?.value || 'ROTACION';

  try {
    const res = await fetch('/api/auditoria/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      mostrarAlertaAuditoria('aud-estado-lineas', data.error || 'No se pudo agregar la línea.', 'error');
      return;
    }
    document.getElementById('form-aud-linea')?.reset();
    document.getElementById('aud-lin-zona-ini').value = '1';
    document.getElementById('aud-lin-zona-fin').value = '20';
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
      headers: { 'Content-Type': 'application/json' },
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
    const res = await fetch(`/api/auditoria/lineas/${id}`, { method: 'DELETE' });
    if (res.ok) await cargarAuditoria();
  } catch (err) {
    console.error('Error eliminando línea WA:', err);
  }
}

function renderizarLineasAuditoria() {
  const tbody = document.getElementById('aud-tabla-lineas-body');
  if (!tbody) return;

  if (cacheAuditoriaLineas.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#6b7280; padding:14px;">Aún no has registrado líneas de WhatsApp Business. Puedes agregarlas cuando las tengas listas.</td></tr>';
    return;
  }

  tbody.innerHTML = cacheAuditoriaLineas.map(l => `
    <tr>
      <td><strong>${escaparHTMLAuditoria(l.nombre_operador)}</strong></td>
      <td style="font-family:monospace;">${escaparHTMLAuditoria(l.telefono)}</td>
      <td>Zonas ${l.zona_inicio} – ${l.zona_fin}</td>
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
  `).join('');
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