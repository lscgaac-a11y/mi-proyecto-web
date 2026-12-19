// ==========================================
// 5. USUARIOS Y EQUIPO (ALTA CON CREDENCIALES TEMPORALES, RC, BREVO API, REENVÍO Y PROPIETARIO/SUPLENTE)
// ==========================================
function normalizarRolUsuarioUI(rol) {
  if (rol === 'pase_lista') return 'rc';
  return rol || 'capturista';
}

function etiquetaRolUsuario(rol) {
  const r = normalizarRolUsuarioUI(rol);
  if (r === 'admin') return 'admin (Super Usuario)';
  if (r === 'coord_zona') return 'coord_zona (Solo lectura de su zona + mapa)';
  if (r === 'rc') return 'rc (Representante de Casilla · Pase de Lista)';
  return 'capturista (Solo captura)';
}

function toggleCampoSeccionUsuario() {
  const rol = document.getElementById('usu-rol')?.value || 'capturista';
  const grupoSec = document.getElementById('grupo-usu-seccion');
  const grupoZona = document.getElementById('grupo-usu-zona');
  const grupoRep = document.getElementById('grupo-usu-representacion');
  const inpSec = document.getElementById('usu-seccion');
  const selZona = document.getElementById('usu-zona');
  const selRep = document.getElementById('usu-representacion');

  const esRC = rol === 'rc' || rol === 'pase_lista';
  const esCZ = rol === 'coord_zona';

  if (grupoSec) grupoSec.classList.toggle('oculto', !esRC);
  if (grupoZona) grupoZona.classList.toggle('oculto', !esCZ);
  if (grupoRep) grupoRep.classList.toggle('oculto', !esRC);

  if (inpSec) {
    inpSec.required = esRC;
    if (!esRC) inpSec.value = '';
  }
  if (selZona) {
    selZona.required = esCZ;
    if (!esCZ) selZona.value = '';
  }
  if (selRep) {
    selRep.required = esRC;
    if (!esRC) selRep.value = 'PROPIETARIO';
  }
}

async function cargarUsuarios() {
  if (!esSuperUsuario()) return;
  try {
    const res = await fetch('/api/usuarios');
    if (!res.ok) {
      console.error(`Error al cargar usuarios (HTTP ${res.status})`);
      return;
    }
    cacheUsuarios = await res.json();
    renderizarUsuariosTabla();
  } catch (err) {
    console.error('Error de conexión al cargar usuarios:', err);
  }
}

function renderizarUsuariosTabla() {
  const tbody = document.getElementById('tabla-usuarios-body');
  if (!tbody) return;

  const meta = paginarLista('usuarios', cacheUsuarios, String(cacheUsuarios.length));

  tbody.innerHTML = meta.itemsPagina.map(u => {
    const rolNorm = normalizarRolUsuarioUI(u.rol);
    const esAdminBase = u.usuario === 'admin';
    const tieneCorreo = Boolean(u.correo && String(u.correo).includes('@'));
    const repTexto = u.tipo_representacion ? ` · ${u.tipo_representacion}` : '';
    const ubicacionTexto = rolNorm === 'rc'
      ? `Sec. ${u.seccion_asignada || '-'}${repTexto}`
      : (rolNorm === 'coord_zona'
          ? `Zona ${u.zona_asignada || '-'}`
          : 'Todas');

    const contactoTexto = [
      u.telefono ? `📞 ${u.telefono}` : '',
      u.correo ? `✉️ ${u.correo}` : ''
    ].filter(Boolean).join('<br>');

    const btnReenviar = tieneCorreo
      ? `<button type="button" class="btn btn-sm btn-editar" onclick="reenviarCredencialesUsuario(${u.id}, this)" title="Reenviar credenciales por correo">✉️ Reenviar</button>`
      : '';

    const btnEliminar = esAdminBase
      ? '<span style="color:#6b7280; font-size:0.82rem;">Protegido</span>'
      : `<button type="button" class="btn btn-sm btn-rojo" onclick="eliminarUsuario(${u.id})">Eliminar</button>`;

    return `
      <tr>
        <td>
          <strong>${u.nombre || u.usuario}</strong>
          <div style="font-size:0.78rem; color:#6b7280;">@${u.usuario}</div>
        </td>
        <td style="font-size:0.82rem;">${contactoTexto || '-'}</td>
        <td><code>${u.password}</code></td>
        <td>
          ${esAdminBase
            ? '<span class="badge badge-morado">admin</span>'
            : `<select onchange="cambiarRolUsuario(${u.id}, this.value)" style="padding:4px 8px; border-radius:6px; border:1px solid #d1d5db;">
                <option value="capturista" ${rolNorm === 'capturista' ? 'selected' : ''}>capturista</option>
                <option value="rc" ${rolNorm === 'rc' ? 'selected' : ''}>rc (Pase de Lista)</option>
                <option value="coord_zona" ${rolNorm === 'coord_zona' ? 'selected' : ''}>coord_zona</option>
                <option value="admin" ${rolNorm === 'admin' ? 'selected' : ''}>admin</option>
              </select>`}
        </td>
        <td>${ubicacionTexto}</td>
        <td class="no-print">
          <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            ${btnReenviar}
            ${btnEliminar}
          </div>
        </td>
      </tr>
    `;
  }).join('');

  renderizarPaginacion('usuarios', tbody, meta);
}

function exportarPDFUsuarios() {
  const filas = cacheUsuarios.map(u => {
    const rolNorm = normalizarRolUsuarioUI(u.rol);
    const repTexto = u.tipo_representacion ? ` (${u.tipo_representacion})` : '';
    const ubicacionTexto = rolNorm === 'rc'
      ? `Sec. ${u.seccion_asignada || '-'}${repTexto}`
      : (rolNorm === 'coord_zona' ? `Zona ${u.zona_asignada || '-'}` : 'Todas');
    return [
      u.nombre || u.usuario,
      u.usuario,
      u.telefono || '-',
      u.correo || '-',
      u.password,
      rolNorm,
      ubicacionTexto
    ];
  });
  generarPDFTabla({
    titulo: 'Usuarios y Equipo del Sistema',
    subtitulo: 'Cuentas de acceso y roles operativos',
    columnas: ['Nombre', 'Usuario', 'Teléfono', 'Correo', 'Contraseña', 'Rol', 'Sección / Zona'],
    filas,
    nombreArchivo: 'Usuarios_Cunduacan_2027.pdf',
    orientacion: 'portrait'
  });
}

async function crearUsuario(e) {
  e.preventDefault();
  const btnSubmit = document.querySelector('#form-usuario button[type="submit"]');
  const textoOriginal = btnSubmit ? btnSubmit.textContent : '';

  const nombre = document.getElementById('usu-nombre')?.value.trim() || '';
  const telefono = document.getElementById('usu-telefono')?.value.trim() || '';
  const correo = document.getElementById('usu-correo')?.value.trim() || '';
  const rol = document.getElementById('usu-rol')?.value || 'capturista';
  const seccion_asignada = document.getElementById('usu-seccion')?.value.trim() || '';
  const zona_asignada = document.getElementById('usu-zona')?.value || '';
  const tipo_representacion = document.getElementById('usu-representacion')?.value || '';

  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.textContent = '⏳ Creando y enviando...';
  }

  try {
    const res = await fetch('/api/usuarios', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombre,
        telefono,
        correo,
        rol,
        seccion_asignada,
        zona_asignada,
        tipo_representacion
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(data.error || `No se pudo crear el usuario (HTTP ${res.status}).`);
      return;
    }

    document.getElementById('form-usuario')?.reset();
    toggleCampoSeccionUsuario();

    const avisoCorreo = data.correoEnviado
      ? `Correo enviado a ${correo}.`
      : `Usuario guardado, pero no se pudo enviar el correo (${data.motivoCorreo || 'revisa BREVO_API_KEY y BREVO_SENDER_EMAIL en Render'}). Comparte estas credenciales manualmente:`;

    alert(
      `Usuario creado correctamente.\n${avisoCorreo}\n\nUsuario: ${data.usuario}\nContraseña temporal: ${data.passwordTemporal}`
    );
    await cargarUsuarios();
  } catch (err) {
    console.error('Error creando usuario:', err);
    alert('Error de conexión con el servidor al crear el usuario. Verifica tu red e intenta de nuevo.');
  } finally {
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.textContent = textoOriginal;
    }
  }
}

async function reenviarCredencialesUsuario(id, btnEl) {
  const reg = cacheUsuarios.find(u => String(u.id) === String(id));
  const destinoTxt = reg && reg.correo ? reg.correo : 'su correo registrado';

  if (!confirm(`¿Reenviar las credenciales de acceso a ${destinoTxt}?`)) return;

  const textoOriginal = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '⏳ Enviando...';
  }

  try {
    const res = await fetch(`/api/usuarios/${id}/reenviar-credenciales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      alert(data.error || `No se pudieron reenviar las credenciales (HTTP ${res.status}).`);
      return;
    }

    if (data.correoEnviado) {
      alert(`Credenciales reenviadas correctamente a ${data.correo || destinoTxt}.`);
    } else {
      alert(
        `No se pudo enviar el correo (${data.motivoCorreo || 'revisa BREVO_API_KEY y BREVO_SENDER_EMAIL en Render'}).`
      );
    }
  } catch (err) {
    console.error('Error reenviando credenciales:', err);
    alert('Error de conexión con el servidor al intentar reenviar las credenciales.');
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = textoOriginal;
    }
  }
}

async function cambiarRolUsuario(id, nuevoRol) {
  let seccion_asignada = null;
  let zona_asignada = null;
  let tipo_representacion = null;

  if (nuevoRol === 'rc') {
    seccion_asignada = prompt('Ingresa la sección electoral asignada para RC (4 dígitos, ej. 0615):');
    if (!seccion_asignada) {
      renderizarUsuariosTabla();
      return;
    }
    const repInput = prompt('¿Es PROPIETARIO o SUPLENTE? (escribe PROPIETARIO o SUPLENTE):', 'PROPIETARIO');
    tipo_representacion = String(repInput || 'PROPIETARIO').trim().toUpperCase() === 'SUPLENTE'
      ? 'SUPLENTE'
      : 'PROPIETARIO';
  } else if (nuevoRol === 'coord_zona') {
    zona_asignada = prompt('Ingresa la zona asignada (1 a 20):');
    if (!zona_asignada) {
      renderizarUsuariosTabla();
      return;
    }
  }

  try {
    const res = await fetch(`/api/usuarios/${id}/rol`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rol: nuevoRol, seccion_asignada, zona_asignada, tipo_representacion })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(data.error || 'No se pudo cambiar el rol.');
    }
  } catch (err) {
    console.error('Error cambiando rol:', err);
    alert('Error de conexión al cambiar el rol del usuario.');
  } finally {
    cargarUsuarios();
  }
}

async function eliminarUsuario(id) {
  if (!confirm('¿Eliminar este usuario?')) return;
  try {
    const res = await fetch(`/api/usuarios/${id}`, { method: 'DELETE' });
    if (res.ok) {
      cargarUsuarios();
    } else {
      const data = await res.json().catch(() => ({}));
      alert(data.error || 'No se pudo eliminar el usuario.');
    }
  } catch (err) {
    console.error('Error eliminando usuario:', err);
    alert('Error de conexión al eliminar el usuario.');
  }
}