// ==========================================
// 5. USUARIOS / EQUIPO (SOLO SUPER USUARIO ADMIN)
// ==========================================
function toggleCampoSeccionUsuario() {
  const rol = document.getElementById('usu-rol')?.value || '';
  const grupoSec = document.getElementById('grupo-usu-seccion');
  const grupoZona = document.getElementById('grupo-usu-zona');

  if (grupoSec) {
    if (rol === 'pase_lista') grupoSec.classList.remove('oculto');
    else grupoSec.classList.add('oculto');
  }
  if (grupoZona) {
    if (rol === 'coord_zona') grupoZona.classList.remove('oculto');
    else grupoZona.classList.add('oculto');
  }
}

function onCambioSelectRolUsuario(id) {
  const selRol = document.getElementById(`edit-rol-${id}`);
  const selSec = document.getElementById(`edit-sec-${id}`);
  const selZona = document.getElementById(`edit-zona-${id}`);
  const txtSec = document.getElementById(`edit-sec-texto-${id}`);
  if (!selRol || !selSec || !selZona || !txtSec) return;

  selSec.classList.add('oculto');
  selZona.classList.add('oculto');
  txtSec.classList.add('oculto');

  if (selRol.value === 'pase_lista') {
    selSec.classList.remove('oculto');
  } else if (selRol.value === 'coord_zona') {
    selZona.classList.remove('oculto');
  } else {
    txtSec.classList.remove('oculto');
  }
}

async function cambiarRolUsuario(id) {
  const u = cacheUsuarios.find(item => item.id === id);
  const selRol = document.getElementById(`edit-rol-${id}`);
  const selSec = document.getElementById(`edit-sec-${id}`);
  const selZona = document.getElementById(`edit-zona-${id}`);
  if (!selRol) return;

  const nuevoRol = selRol.value;
  const nuevaSeccion = nuevoRol === 'pase_lista' ? (selSec ? selSec.value : '') : null;
  const nuevaZona = nuevoRol === 'coord_zona' ? (selZona ? Number(selZona.value) : null) : null;

  if (nuevoRol === 'pase_lista' && !nuevaSeccion) {
    alert('Selecciona la sección asignada para el rol Pase de Lista.');
    if (selSec) selSec.focus();
    return;
  }

  if (nuevoRol === 'coord_zona' && (!nuevaZona || nuevaZona < 1 || nuevaZona > 20)) {
    alert('Selecciona la zona asignada (1 a 20) para el rol Coordinador de Zona.');
    if (selZona) selZona.focus();
    return;
  }

  const nombreUsuario = u ? u.usuario : 'este usuario';
  let detalleRol = nuevoRol;
  if (nuevoRol === 'pase_lista') detalleRol = `pase_lista (Sección ${nuevaSeccion})`;
  if (nuevoRol === 'coord_zona') detalleRol = `coord_zona (Zona ${nuevaZona})`;

  if (!confirm(`¿Cambiar el rol de "${nombreUsuario}" a "${detalleRol}"?`)) return;

  const res = await fetch(`/api/usuarios/${id}/rol`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rol: nuevoRol,
      seccion_asignada: nuevaSeccion,
      zona_asignada: nuevaZona
    })
  });

  const data = await res.json();
  if (res.ok) {
    alert(`Rol de "${nombreUsuario}" actualizado correctamente.`);
    await cargarUsuarios();
  } else {
    alert(data.error || 'No se pudo cambiar el rol.');
  }
}

function renderizarUsuariosTabla() {
  const tbody = document.getElementById('tabla-usuarios-body');
  if (!tbody) return;

  const meta = paginarLista('usuarios', cacheUsuarios, 'all');
  const opcionesZonas = Array.from({ length: 20 }, (_, i) => i + 1);

  tbody.innerHTML = meta.itemsPagina.map(u => {
    if (u.usuario === 'admin') {
      return `
        <tr>
          <td><strong>${u.usuario}</strong></td>
          <td>${u.password}</td>
          <td><span class="badge badge-morado">admin (Super Usuario)</span></td>
          <td>-</td>
          <td class="no-print"><span style="color:#9ca3af; font-size:0.82rem;">Principal</span></td>
        </tr>
      `;
    }

    return `
      <tr>
        <td><strong>${u.usuario}</strong></td>
        <td>${u.password}</td>
        <td>
          <select id="edit-rol-${u.id}" class="select-tabla-rol" onchange="onCambioSelectRolUsuario(${u.id})">
            <option value="capturista" ${u.rol === 'capturista' ? 'selected' : ''}>capturista</option>
            <option value="pase_lista" ${u.rol === 'pase_lista' ? 'selected' : ''}>pase_lista</option>
            <option value="coord_zona" ${u.rol === 'coord_zona' ? 'selected' : ''}>coord_zona</option>
            <option value="admin" ${u.rol === 'admin' ? 'selected' : ''}>admin (Super Usuario)</option>
          </select>
        </td>
        <td>
          <select id="edit-sec-${u.id}" class="select-tabla-rol ${u.rol === 'pase_lista' ? '' : 'oculto'}">
            <option value="">Selecciona sección...</option>
            ${SECCIONES_CUNDUACAN.map(sec => `<option value="${sec}" ${u.seccion_asignada === sec ? 'selected' : ''}>${sec}</option>`).join('')}
          </select>
          <select id="edit-zona-${u.id}" class="select-tabla-rol ${u.rol === 'coord_zona' ? '' : 'oculto'}">
            <option value="">Selecciona zona...</option>
            ${opcionesZonas.map(z => `<option value="${z}" ${Number(u.zona_asignada) === z ? 'selected' : ''}>Zona ${z}</option>`).join('')}
          </select>
          <span id="edit-sec-texto-${u.id}" class="${(u.rol === 'pase_lista' || u.rol === 'coord_zona') ? 'oculto' : ''}" style="color:#9ca3af;">-</span>
        </td>
        <td class="no-print">
          <button type="button" class="btn btn-sm btn-editar" onclick="cambiarRolUsuario(${u.id})">Guardar Rol</button>
          <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarUsuario(${u.id})">Eliminar</button>
        </td>
      </tr>
    `;
  }).join('');

  renderizarPaginacion('usuarios', tbody, meta);
}

async function cargarUsuarios() {
  const res = await fetch('/api/usuarios');
  if (!res.ok) return;
  cacheUsuarios = await res.json();
  renderizarUsuariosTabla();
}

function exportarPDFUsuarios() {
  const filas = cacheUsuarios.map(u => {
    let asignacion = 'Todas';
    if (u.rol === 'pase_lista') asignacion = u.seccion_asignada ? `Sec. ${u.seccion_asignada}` : 'Sin asignar';
    else if (u.rol === 'coord_zona') asignacion = u.zona_asignada ? `Zona ${u.zona_asignada}` : 'Sin asignar';

    return [
      u.usuario,
      u.password,
      u.rol === 'admin' ? 'admin (Super Usuario)' : u.rol,
      asignacion
    ];
  });
  generarPDFTabla({
    titulo: 'Usuarios y Equipo del Sistema',
    subtitulo: 'Control de accesos y roles',
    columnas: ['Usuario', 'Contraseña', 'Rol', 'Sección / Zona Asignada'],
    filas,
    nombreArchivo: 'Usuarios_Sistema_Cunduacan_2027.pdf',
    orientacion: 'portrait'
  });
}

async function crearUsuario(e) {
  e.preventDefault();
  const rol = document.getElementById('usu-rol').value;
  const payload = {
    usuario: document.getElementById('usu-nombre').value,
    password: document.getElementById('usu-password').value,
    rol,
    seccion_asignada: rol === 'pase_lista' ? document.getElementById('usu-seccion').value : null,
    zona_asignada: rol === 'coord_zona' ? document.getElementById('usu-zona').value : null
  };
  const res = await fetch('/api/usuarios', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (res.ok) {
    document.getElementById('form-usuario').reset();
    toggleCampoSeccionUsuario();
    cargarUsuarios();
  } else {
    alert(data.error || 'Error al crear usuario.');
  }
}

async function eliminarUsuario(id) {
  if (!confirm('¿Eliminar este usuario?')) return;
  const res = await fetch(`/api/usuarios/${id}`, { method: 'DELETE' });
  if (res.ok) cargarUsuarios();
}