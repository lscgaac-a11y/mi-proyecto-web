// ==========================================
// 6. USUARIOS Y EQUIPO (CON ASIGNACIÓN DE ZONAS DE AUDITORÍA PARA CAPTURISTA)
// ==========================================
let zonasAuditoriaFormUsuario = new Set();
let zonasAuditoriaModalUsuario = new Set();
let modalZonasEsCambioRol = false;

function escaparHTMLUsuario(txt) {
  return String(txt || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parsearZonasAuditoriaTexto(raw) {
  return Array.from(
    new Set(
      String(raw || '')
        .split(',')
        .map(z => Number(z.replace(/\D/g, '')))
        .filter(z => z >= 1 && z <= 20)
    )
  ).sort((a, b) => a - b);
}

function inicializarChipsZonasAuditoriaUsuarios() {
  renderizarChipsZonasAuditoriaFormUsuario();
  toggleCampoSeccionUsuario();
}

function renderizarChipsZonasAuditoriaFormUsuario() {
  const grid = document.getElementById('grid-usu-zonas-auditoria');
  const txt = document.getElementById('texto-usu-zonas-auditoria');
  if (!grid) return;

  const chips = [];
  for (let z = 1; z <= 20; z++) {
    const sel = zonasAuditoriaFormUsuario.has(z);
    chips.push(
      `<div class="chip-seccion ${sel ? 'seleccionada' : ''}" onclick="toggleChipZonaAuditoriaFormUsuario(${z})">Zona ${z}</div>`
    );
  }
  grid.innerHTML = chips.join('');

  if (txt) {
    const arr = Array.from(zonasAuditoriaFormUsuario).sort((a, b) => a - b);
    txt.textContent = arr.length > 0 ? arr.map(z => `Zona ${z}`).join(', ') : 'Ninguna';
  }
}

function toggleChipZonaAuditoriaFormUsuario(zonaNum) {
  const z = Number(zonaNum);
  if (zonasAuditoriaFormUsuario.has(z)) {
    zonasAuditoriaFormUsuario.delete(z);
  } else {
    zonasAuditoriaFormUsuario.add(z);
  }
  renderizarChipsZonasAuditoriaFormUsuario();
}

function limpiarZonasAuditoriaFormUsuario() {
  zonasAuditoriaFormUsuario.clear();
  renderizarChipsZonasAuditoriaFormUsuario();
}

function toggleCampoSeccionUsuario() {
  const rol = document.getElementById('usu-rol')?.value || 'capturista';
  const grpSec = document.getElementById('grupo-usu-seccion');
  const inpSec = document.getElementById('usu-seccion');
  const grpRep = document.getElementById('grupo-usu-representacion');
  const grpZona = document.getElementById('grupo-usu-zona');
  const selZona = document.getElementById('usu-zona');
  const grpZonasAud = document.getElementById('grupo-usu-zonas-auditoria');

  const esRC = rol === 'rc' || rol === 'pase_lista';
  const esCZ = rol === 'coord_zona';
  const esCap = rol === 'capturista';

  if (grpSec) grpSec.classList.toggle('oculto', !esRC);
  if (inpSec) inpSec.required = esRC;
  if (grpRep) grpRep.classList.toggle('oculto', !esRC);

  if (grpZona) grpZona.classList.toggle('oculto', !esCZ);
  if (selZona) selZona.required = esCZ;

  if (grpZonasAud) grpZonasAud.classList.toggle('oculto', !esCap);
}

async function cargarUsuarios() {
  if (!esSuperUsuario()) return;
  try {
    const res = await fetch('/api/usuarios');
    if (res.ok) {
      cacheUsuarios = await res.json();
      renderizarUsuariosTabla();
    }
  } catch (err) {
    console.error('Error al cargar usuarios:', err);
  }
}

function renderizarUsuariosTabla() {
  const tbody = document.getElementById('tabla-usuarios-body');
  if (!tbody) return;

  const meta = paginarLista('usuarios', cacheUsuarios, '');

  if (meta.itemsPagina.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#6b7280; padding:16px;">No hay usuarios registrados.</td></tr>';
    renderizarPaginacion('usuarios', tbody, meta);
    return;
  }

  tbody.innerHTML = meta.itemsPagina.map(u => {
    const esAdminPrincipal = u.usuario === 'admin';
    const rolNorm = u.rol === 'pase_lista' ? 'rc' : (u.rol || 'capturista');

    let asignacionHtml = '<span style="color:#6b7280;">General</span>';
    if (rolNorm === 'admin') {
      asignacionHtml = '<span class="badge badge-morado">Acceso total</span>';
    } else if (rolNorm === 'rc') {
      asignacionHtml = `<strong>Sección ${escaparHTMLUsuario(u.seccion_asignada || '-')}</strong><br><small style="color:#6b7280;">${escaparHTMLUsuario(u.tipo_representacion || 'PROPIETARIO')}</small>`;
    } else if (rolNorm === 'coord_zona') {
      asignacionHtml = `<span class="badge badge-morado">Zona ${escaparHTMLUsuario(u.zona_asignada || '-')}</span>`;
    } else if (rolNorm === 'capturista') {
      const zArr = parsearZonasAuditoriaTexto(u.zonas_auditoria);
      asignacionHtml = zArr.length > 0
        ? `<span class="badge badge-verde">Auditoría: ${zArr.map(z => `Z-${z}`).join(', ')}</span>`
        : '<span style="color:#6b7280; font-size:0.8rem;">Solo captura (sin zonas de auditoría)</span>';
    }

    const selectorRolHtml = esAdminPrincipal
      ? '<span class="badge badge-morado">ADMIN PRINCIPAL</span>'
      : `
        <select class="select-tabla-rol" onchange="cambiarRolUsuario(${u.id}, this.value)">
          <option value="capturista" ${rolNorm === 'capturista' ? 'selected' : ''}>capturista</option>
          <option value="rc" ${rolNorm === 'rc' ? 'selected' : ''}>rc (Pase de Lista)</option>
          <option value="coord_zona" ${rolNorm === 'coord_zona' ? 'selected' : ''}>coord_zona</option>
          <option value="admin" ${rolNorm === 'admin' ? 'selected' : ''}>admin</option>
        </select>
      `;

    const accionesHtml = esAdminPrincipal
      ? '<span style="color:#6b7280; font-size:0.8rem;">Protegido</span>'
      : `
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          ${rolNorm === 'capturista'
            ? `<button type="button" class="btn btn-sm btn-editar" onclick="abrirModalZonasAuditoriaUsuario(${u.id}, false)">🛡️ Zonas</button>`
            : ''}
          ${u.correo
            ? `<button type="button" class="btn btn-sm btn-morado" onclick="reenviarCredencialesUsuario(${u.id}, this)">✉️ Reenviar</button>`
            : ''}
          <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarUsuario(${u.id})">Eliminar</button>
        </div>
      `;

    return `
      <tr>
        <td>
          <strong>${escaparHTMLUsuario(u.nombre || u.usuario)}</strong><br>
          <small style="font-family:monospace; color:#6b7280;">@${escaparHTMLUsuario(u.usuario)}</small>
        </td>
        <td style="font-size:0.82rem;">
          ${escaparHTMLUsuario(u.telefono || '-')}<br>
          <small style="color:#6b7280;">${escaparHTMLUsuario(u.correo || '-')}</small>
        </td>
        <td style="font-family:monospace; font-size:0.84rem;">${escaparHTMLUsuario(u.password || '')}</td>
        <td>${selectorRolHtml}</td>
        <td>${asignacionHtml}</td>
        <td class="no-print">${accionesHtml}</td>
      </tr>
    `;
  }).join('');

  renderizarPaginacion('usuarios', tbody, meta);
}

async function crearUsuario(e) {
  e.preventDefault();
  const rol = document.getElementById('usu-rol').value;
  const payload = {
    nombre: document.getElementById('usu-nombre').value.trim(),
    telefono: document.getElementById('usu-telefono').value.trim(),
    correo: document.getElementById('usu-correo').value.trim(),
    rol,
    seccion_asignada: rol === 'rc' ? document.getElementById('usu-seccion').value.trim() : null,
    tipo_representacion: rol === 'rc' ? document.getElementById('usu-representacion').value : null,
    zona_asignada: rol === 'coord_zona' ? document.getElementById('usu-zona').value : null,
    zonas_auditoria: rol === 'capturista' ? Array.from(zonasAuditoriaFormUsuario).sort((a, b) => a - b) : []
  };

  try {
    const res = await fetch('/api/usuarios', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(data.error || 'No se pudo crear el usuario.');
      return;
    }

    const avisoCorreo = data.correoEnviado
      ? 'Correo de credenciales enviado correctamente.'
      : `Usuario creado, pero el correo no se envió (${data.motivoCorreo || 'sin configuración de correo'}). Comparte estas credenciales manualmente:`;

    alert(
      `${avisoCorreo}\n\nUsuario: ${data.usuario}\nContraseña temporal: ${data.passwordTemporal}`
    );

    document.getElementById('form-usuario').reset();
    zonasAuditoriaFormUsuario.clear();
    inicializarChipsZonasAuditoriaUsuarios();
    await cargarUsuarios();
  } catch (err) {
    console.error('Error creando usuario:', err);
    alert('Error de conexión al crear usuario.');
  }
}

async function cambiarRolUsuario(id, nuevoRol) {
  const u = cacheUsuarios.find(item => Number(item.id) === Number(id));
  if (!u) return;

  if (nuevoRol === 'capturista') {
    abrirModalZonasAuditoriaUsuario(id, true);
    return;
  }

  let seccion_asignada = null;
  let tipo_representacion = null;
  let zona_asignada = null;

  if (nuevoRol === 'rc') {
    const secInput = prompt(
      `Ingresa la sección electoral de Cunduacán (4 dígitos, ej. 0615) para ${u.nombre || u.usuario}:`,
      u.seccion_asignada || ''
    );
    if (secInput === null) {
      renderizarUsuariosTabla();
      return;
    }
    const secNorm = String(secInput).replace(/\D/g, '').padStart(4, '0');
    if (!SECCIONES_CUNDUACAN.includes(secNorm)) {
      alert('Sección electoral no válida para Cunduacán.');
      renderizarUsuariosTabla();
      return;
    }
    const repInput = prompt('Tipo de representación: escribe PROPIETARIO o SUPLENTE', u.tipo_representacion || 'PROPIETARIO');
    if (repInput === null) {
      renderizarUsuariosTabla();
      return;
    }
    seccion_asignada = secNorm;
    tipo_representacion = String(repInput).trim().toUpperCase() === 'SUPLENTE' ? 'SUPLENTE' : 'PROPIETARIO';
  } else if (nuevoRol === 'coord_zona') {
    const zonaInput = prompt(
      `Ingresa el número de Zona (1 a 20) para ${u.nombre || u.usuario}:`,
      u.zona_asignada || ''
    );
    if (zonaInput === null) {
      renderizarUsuariosTabla();
      return;
    }
    const zNum = Number(String(zonaInput).replace(/\D/g, ''));
    if (!zNum || zNum < 1 || zNum > 20) {
      alert('Zona inválida (debe ser entre 1 y 20).');
      renderizarUsuariosTabla();
      return;
    }
    zona_asignada = zNum;
  } else if (nuevoRol === 'admin') {
    if (!confirm(`¿Seguro que deseas dar permisos de SUPER USUARIO (admin) a ${u.nombre || u.usuario}?`)) {
      renderizarUsuariosTabla();
      return;
    }
  }

  try {
    const res = await fetch(`/api/usuarios/${id}/rol`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rol: nuevoRol,
        seccion_asignada,
        tipo_representacion,
        zona_asignada,
        zonas_auditoria: []
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(data.error || 'No se pudo cambiar el rol.');
    }
    await cargarUsuarios();
  } catch (err) {
    console.error('Error cambiando rol:', err);
    alert('Error de conexión al cambiar el rol.');
    renderizarUsuariosTabla();
  }
}

// ==========================================
// MODAL DE ZONAS A AUDITAR PARA CAPTURISTA
// ==========================================
function abrirModalZonasAuditoriaUsuario(id, esCambioRol = false) {
  const u = cacheUsuarios.find(item => Number(item.id) === Number(id));
  const modal = document.getElementById('modal-zonas-auditoria-usuario');
  if (!u || !modal) return;

  modalZonasEsCambioRol = Boolean(esCambioRol);
  document.getElementById('mod-zau-usuario-id').value = String(u.id);
  const tit = document.getElementById('mod-zau-titulo');
  const sub = document.getElementById('mod-zau-subtitulo');
  if (tit) tit.textContent = `🛡️ Zonas a Auditar · ${u.nombre || u.usuario}`;
  if (sub) {
    sub.textContent = esCambioRol
      ? 'Selecciona las zonas que auditará al cambiar al rol capturista (puedes dejarlo vacío si solo capturará).'
      : 'Selecciona las zonas que podrá auditar este capturista y recibir en su línea WhatsApp Business.';
  }

  zonasAuditoriaModalUsuario = new Set(parsearZonasAuditoriaTexto(u.zonas_auditoria));
  renderizarChipsModalZonasAuditoria();
  modal.classList.remove('oculto');
}

function renderizarChipsModalZonasAuditoria() {
  const grid = document.getElementById('mod-zau-grid');
  const txt = document.getElementById('mod-zau-seleccionadas');
  if (!grid) return;

  const chips = [];
  for (let z = 1; z <= 20; z++) {
    const sel = zonasAuditoriaModalUsuario.has(z);
    chips.push(
      `<div class="chip-seccion ${sel ? 'seleccionada' : ''}" onclick="toggleChipZonaModalAuditoria(${z})">Zona ${z}</div>`
    );
  }
  grid.innerHTML = chips.join('');

  if (txt) {
    const arr = Array.from(zonasAuditoriaModalUsuario).sort((a, b) => a - b);
    txt.textContent = arr.length > 0 ? arr.map(z => `Zona ${z}`).join(', ') : 'Ninguna (solo captura)';
  }
}

function toggleChipZonaModalAuditoria(zonaNum) {
  const z = Number(zonaNum);
  if (zonasAuditoriaModalUsuario.has(z)) {
    zonasAuditoriaModalUsuario.delete(z);
  } else {
    zonasAuditoriaModalUsuario.add(z);
  }
  renderizarChipsModalZonasAuditoria();
}

function limpiarZonasModalAuditoriaUsuario() {
  zonasAuditoriaModalUsuario.clear();
  renderizarChipsModalZonasAuditoria();
}

function cerrarModalZonasAuditoriaUsuario() {
  const modal = document.getElementById('modal-zonas-auditoria-usuario');
  if (modal) modal.classList.add('oculto');
  if (modalZonasEsCambioRol) {
    modalZonasEsCambioRol = false;
    renderizarUsuariosTabla();
  }
}

async function guardarZonasAuditoriaUsuario() {
  const id = Number(document.getElementById('mod-zau-usuario-id')?.value || 0);
  if (!id) return;

  const zonasArr = Array.from(zonasAuditoriaModalUsuario).sort((a, b) => a - b);

  try {
    const res = await fetch(`/api/usuarios/${id}/rol`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rol: 'capturista',
        seccion_asignada: null,
        tipo_representacion: null,
        zona_asignada: null,
        zonas_auditoria: zonasArr
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(data.error || 'No se pudieron guardar las zonas de auditoría.');
      return;
    }

    modalZonasEsCambioRol = false;
    document.getElementById('modal-zonas-auditoria-usuario')?.classList.add('oculto');
    await cargarUsuarios();
  } catch (err) {
    console.error('Error guardando zonas de auditoría:', err);
    alert('Error de conexión al guardar las zonas.');
  }
}

async function reenviarCredencialesUsuario(id, btnEl) {
  if (!confirm('¿Reenviar las credenciales de acceso al correo registrado de este usuario?')) return;
  const textoOrig = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Enviando...';
  }

  try {
    const res = await fetch(`/api/usuarios/${id}/reenviar-credenciales`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(data.error || 'No se pudieron reenviar las credenciales.');
    } else if (data.correoEnviado) {
      alert(`✓ Credenciales reenviadas correctamente a ${data.correo}.`);
    } else {
      alert(`No se pudo enviar el correo (${data.motivoCorreo || 'revisa configuración de correo'}).`);
    }
  } catch {
    alert('Error de conexión al reenviar las credenciales.');
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = textoOrig;
    }
  }
}

async function eliminarUsuario(id) {
  if (!confirm('¿Eliminar este usuario del sistema (también se eliminará su línea WhatsApp registrada)?')) return;
  try {
    const res = await fetch(`/api/usuarios/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await cargarUsuarios();
    }
  } catch (err) {
    console.error('Error eliminando usuario:', err);
  }
}

function exportarPDFUsuarios() {
  const filas = cacheUsuarios.map(u => {
    const rolNorm = u.rol === 'pase_lista' ? 'rc' : (u.rol || 'capturista');
    let asig = 'General';
    if (rolNorm === 'admin') asig = 'Acceso total';
    else if (rolNorm === 'rc') asig = `Sec. ${u.seccion_asignada || '-'} (${u.tipo_representacion || 'PROPIETARIO'})`;
    else if (rolNorm === 'coord_zona') asig = `Zona ${u.zona_asignada || '-'}`;
    else if (rolNorm === 'capturista' && u.zonas_auditoria) asig = `Auditoría Zonas: ${u.zonas_auditoria}`;

    return [
      u.nombre || u.usuario,
      u.usuario,
      u.telefono || '-',
      u.correo || '-',
      rolNorm.toUpperCase(),
      asig
    ];
  });

  generarPDFTabla({
    titulo: 'Usuarios y Equipo del Sistema',
    subtitulo: 'Accesos, roles y zonas de auditoría asignadas',
    columnas: ['Nombre Completo', 'Usuario', 'Teléfono', 'Correo', 'Rol', 'Asignación / Zonas'],
    filas,
    nombreArchivo: 'Usuarios_Sistema_Cunduacan_2027.pdf'
  });
}