// ==========================================
// 5. USUARIOS Y EQUIPO (ALTA CON CREDENCIALES TEMPORALES, RC Y PROPIETARIO/SUPLENTE)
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
  const rol = document.getElementById('usu-rol').value;
  const grupoSec = document.getElementById('grupo-usu-seccion');
  const grupoZona = document.getElementById('grupo-usu-zona');
  const grupoRep = document.getElementById('grupo-usu-representacion');
  const inpSec = document.getElementById('usu-seccion');
  const selZona = document.getElementById('usu-zona');
  const selRep = document.getElementById('usu-representacion');

  const esRC = rol === 'rc' || rol === 'pase_lista';
  const esCZ = rol === 'coord_zona';

  grupoSec.classList.toggle('oculto', !esRC);
  grupoZona.classList.toggle('oculto', !esCZ);
  if (grupoRep) grupoRep.classList.toggle('oculto', !esRC);

  inpSec.required = esRC;
  selZona.required = esCZ;
  if (selRep) selRep.required = esRC;

  if (!esRC) inpSec.value = '';
  if (!esCZ) selZona.value = '';
  if (!esRC && selRep) selRep.value = '';
}

async function cargarUsuarios() {
  if (!esSuperUsuario()) return;
  const res = await fetch('/api/usuarios');
  cacheUsuarios = await res.json();
  renderizarUsuariosTabla();
}

function renderizarUsuariosTabla() {
  const tbody = document.getElementById('tabla-usuarios-body');
  if (!tbody) return;

  const meta = paginarLista('usuarios', cacheUsuarios, String(cacheUsuarios.length));

  tbody.innerHTML = meta.itemsPagina.map(u => {
    const rolNorm = normalizarRolUsuarioUI(u.rol);
    const esAdminBase = u.usuario === 'admin';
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
          ${esAdminBase
            ? '<span style="color:#6b7280; font-size:0.82rem;">Protegido</span>'
            : `<button type="button" class="btn btn-sm btn-rojo" onclick="eliminarUsuario(${u.id})">Eliminar</button>`}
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
  const nombre = document.getElementById('usu-nombre').value.trim();
  const telefono = document.getElementById('usu-telefono').value.trim();
  const correo = document.getElementById('usu-correo').value.trim();
  const rol = document.getElementById('usu-rol').value;
  const seccion_asignada = document.getElementById('usu-seccion').value.trim();
  const zona_asignada = document.getElementById('usu-zona').value;
  const tipo_representacion = document.getElementById('usu-representacion')?.value || '';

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
  const data = await res.json();
  if (!res.ok) {
    alert(data.error || 'No se pudo crear el usuario.');
    return;
  }

  document.getElementById('form-usuario').reset();
  toggleCampoSeccionUsuario();

  const avisoCorreo = data.correoEnviado
    ? `Correo enviado a ${correo}.`
    : `No se pudo enviar correo automáticamente (${data.motivoCorreo || 'revisa SMTP en Render'}). Comparte estas credenciales manualmente:`;

  alert(
    `Usuario creado correctamente.\n${avisoCorreo}\n\nUsuario: ${data.usuario}\nContraseña temporal: ${data.passwordTemporal}`
  );
  cargarUsuarios();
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

  const res = await fetch(`/api/usuarios/${id}/rol`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rol: nuevoRol, seccion_asignada, zona_asignada, tipo_representacion })
  });
  const data = await res.json();
  if (!res.ok) {
    alert(data.error || 'No se pudo cambiar el rol.');
  }
  cargarUsuarios();
}

async function eliminarUsuario(id) {
  if (!confirm('¿Eliminar este usuario?')) return;
  const res = await fetch(`/api/usuarios/${id}`, { method: 'DELETE' });
  if (res.ok) cargarUsuarios();
}