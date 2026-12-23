// ==========================================
// 5. USUARIOS Y EQUIPO (ALTA CON CREDENCIALES TEMPORALES, RC, BREVO API, REENVÍO, FILTRO Y PROPIETARIO/SUPLENTE)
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

function normalizarTextoBusquedaUsuario(txt) {
  return String(txt || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function escaparTextoUsuarioUI(txt) {
  return String(txt || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function asegurarBarraBusquedaUsuarios() {
  if (document.getElementById('barra-busqueda-usuarios')) return;
  const tbody = document.getElementById('tabla-usuarios-body');
  if (!tbody) return;
  const tabla = tbody.closest('table');
  const contenedorTabla = tabla
    ? (tabla.closest('.tabla-wrap, .tabla-responsive, .table-responsive') || tabla)
    : null;
  if (!contenedorTabla || !contenedorTabla.parentNode) return;

  const barra = document.createElement('div');
  barra.id = 'barra-busqueda-usuarios';
  barra.className = 'no-print';
  barra.style.cssText = 'display:flex; gap:8px; flex-wrap:wrap; align-items:center; justify-content:space-between; margin:12px 0 10px 0;';
  barra.innerHTML = `
    <div style="display:flex; gap:8px; flex:1; min-width:240px; align-items:center;">
      <input
        type="text"
        id="filtro-buscar-usuario"
        placeholder="🔍 Buscar por nombre, @usuario o correo..."
        oninput="filtrarUsuariosPorNombre()"
        style="flex:1; padding:8px 12px; border:1px solid #d1d5db; border-radius:8px; font-size:0.9rem;"
      />
      <button
        type="button"
        id="btn-limpiar-filtro-usuario"
        class="btn btn-sm"
        onclick="limpiarFiltroUsuarios()"
        style="display:none; background:#e5e7eb; color:#374151;"
      >Limpiar</button>
    </div>
    <div id="contador-filtro-usuarios" style="font-size:0.82rem; color:#6b7280; font-weight:600;"></div>
  `;

  contenedorTabla.parentNode.insertBefore(barra, contenedorTabla);
}

function obtenerUsuariosFiltrados() {
  const input = document.getElementById('filtro-buscar-usuario');
  const filtroRaw = input ? input.value.trim() : '';
  const filtroNorm = normalizarTextoBusquedaUsuario(filtroRaw);

  if (!filtroNorm) {
    return { lista: cacheUsuarios, filtroRaw: '', filtroNorm: '' };
  }

  const palabras = filtroNorm.split(/\s+/).filter(Boolean);
  const lista = cacheUsuarios.filter(u => {
    const campoBusqueda = normalizarTextoBusquedaUsuario(
      `${u.nombre || ''} ${u.usuario || ''} ${u.correo || ''}`
    );
    return palabras.every(p => campoBusqueda.includes(p));
  });

  return { lista, filtroRaw, filtroNorm };
}

function filtrarUsuariosPorNombre() {
  renderizarUsuariosTabla();
}

function limpiarFiltroUsuarios() {
  const input = document.getElementById('filtro-buscar-usuario');
  if (input) {
    input.value = '';
    input.focus();
  }
  renderizarUsuariosTabla();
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

  asegurarBarraBusquedaUsuarios();

  const { lista: listaFiltrada, filtroRaw, filtroNorm } = obtenerUsuariosFiltrados();
  const btnLimpiar = document.getElementById('btn-limpiar-filtro-usuario');
  const contadorEl = document.getElementById('contador-filtro-usuarios');

  if (btnLimpiar) {
    btnLimpiar.style.display = filtroNorm ? 'inline-block' : 'none';
  }
  if (contadorEl) {
    contadorEl.textContent = filtroNorm
      ? `Mostrando ${listaFiltrada.length} de ${cacheUsuarios.length} usuarios`
      : `${cacheUsuarios.length} usuarios registrados`;
  }

  const meta = paginarLista('usuarios', listaFiltrada, `${filtroNorm}|${listaFiltrada.length}`);

  if (listaFiltrada.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align:center; padding:18px; color:#6b7280;">
          ${filtroNorm
            ? `No se encontraron usuarios que coincidan con "<strong>${escaparTextoUsuarioUI(filtroRaw)}</strong>".`
            : 'No hay usuarios registrados.'}
        </td>
      </tr>
    `;
    renderizarPaginacion('usuarios', tbody, meta);
    return;
  }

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