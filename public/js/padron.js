// ==========================================
// 2. SIMPATIZANTES, PASE DE LISTA Y VOTO EXTERNO
// ==========================================
async function cargarSimpatizantes() {
  if (esCapturista() || esCoordZona()) return;

  if (esPaseLista()) {
    if (!usuarioActual.seccion_asignada) {
      cacheSimpatizantes = [];
      renderizarPaseLista();
      return;
    }
    const res = await fetch(`/api/simpatizantes/${encodeURIComponent(usuarioActual.seccion_asignada)}?basico=1`);
    if (res.ok) {
      cacheSimpatizantes = await res.json();
      renderizarPaseLista();
    }
    return;
  }

  const res = await fetch('/api/simpatizantes-todos');
  if (res.ok) {
    cacheSimpatizantes = await res.json();
    renderizarSimpatizantes();
    renderizarPaseLista();
    renderizarPromotores();
    renderizarAvancePromotores();
  }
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

  tbody.innerHTML = meta.itemsPagina.map(s => `
    <tr>
      <td>
        <input type="checkbox" ${s.asistio ? 'checked' : ''} onchange="toggleAsistencia(${s.id}, this.checked)" style="width:18px; height:18px; accent-color: var(--morado-principal); cursor:pointer;" />
      </td>
      <td><span class="badge badge-morado">${s.seccion}</span></td>
      <td>
        ${s.es_externo
          ? '<span class="badge badge-ambar">Externo</span>'
          : '<span class="badge badge-verde">Nuestro</span>'}
      </td>
      <td><strong>${s.nombre}</strong></td>
      <td style="font-family:monospace; font-size:0.84rem;">${s.curp || '-'}</td>
      <td style="font-family:monospace; font-size:0.84rem;">${s.clave_elector || '-'}</td>
      <td>${s.telefono || ''}</td>
      <td>${s.localidad || ''}</td>
      <td>${s.referencia || ''}</td>
      <td class="no-print">
        <button type="button" class="btn btn-sm btn-editar" onclick="editarSimpatizante(${s.id})">Editar</button>
        <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarSimpatizante(${s.id})">Eliminar</button>
      </td>
    </tr>
  `).join('');

  renderizarPaginacion('simpatizantes', tbody, meta);
}

async function registrarVotoExternoRapido(e) {
  e.preventDefault();
  if (guardandoVotoExterno) return;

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

  guardandoVotoExterno = true;
  if (btnGuardar) btnGuardar.disabled = true;

  try {
    const res = await fetch('/api/simpatizantes/externo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombre,
        seccion,
        rol: usuarioActual ? usuarioActual.rol : '',
        seccion_asignada: usuarioActual ? usuarioActual.seccion_asignada : ''
      })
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
      `✓ Voto externo registrado: ${data.registro?.nombre || nombre.toUpperCase()}.`,
      'ok'
    );

    await cargarSimpatizantes();
    if (esSuperUsuario()) await cargarAvances();
  } catch {
    mostrarEstadoINE('votoExterno', 'Error de conexión al registrar voto externo.', 'error');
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
    const meta = paginarLista('paseLista', filtrados, `${secFija}|${fNom}`);

    tbody.innerHTML = meta.itemsPagina.map(s => `
      <tr>
        <td class="celda-nombre-pl"><strong>${s.nombre}</strong></td>
        <td>
          ${s.asistio
            ? '<button type="button" class="btn btn-sm btn-gris" disabled style="opacity:0.78; cursor:not-allowed;">🔒 Confirmado</button>'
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
  const meta = paginarLista('paseLista', filtrados, `${fSec}|${fNom}|${fOrig}|${fEst}`);

  tbody.innerHTML = meta.itemsPagina.map(s => `
    <tr>
      <td>
        ${s.asistio
          ? '<span class="badge badge-verde">Asistió</span>'
          : '<span class="badge badge-ambar">Pendiente</span>'}
      </td>
      <td><span class="badge badge-morado">${s.seccion}</span></td>
      <td>
        ${s.es_externo
          ? '<span class="badge badge-ambar">Externo</span>'
          : '<span class="badge badge-verde">Nuestro</span>'}
      </td>
      <td><strong>${s.nombre}</strong></td>
      <td>${s.localidad || ''}</td>
      <td>${s.referencia || ''}</td>
      <td>
        <button type="button" class="btn btn-sm ${s.asistio ? 'btn-gris' : 'btn-verde'}" onclick="toggleAsistencia(${s.id}, ${!s.asistio})">
          ${s.asistio ? 'Desmarcar' : '✓ Confirmar Asistencia'}
        </button>
      </td>
    </tr>
  `).join('');

  renderizarPaginacion('paseLista', tbody, meta);
}

function exportarExcelPaseLista() {
  if (esPaseLista()) return;

  const datos = obtenerPaseListaFiltrado().map(s => ({
    Estado: s.asistio ? 'ASISTIO' : 'PENDIENTE',
    Origen: s.es_externo ? 'EXTERNO' : 'NUESTRO',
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
  const payload = {
    nombre: quitarAcentosPreservandoEnie(nombreVal),
    curp: document.getElementById('simp-curp').value,
    clave_elector: document.getElementById('simp-clave-elector').value,
    telefono: document.getElementById('simp-telefono').value,
    seccion: document.getElementById('simp-seccion').value,
    localidad: document.getElementById('simp-localidad').value,
    referencia: document.getElementById('simp-referencia').value
  };

  const url = id ? `/api/simpatizantes/${id}/editar` : '/api/simpatizantes';
  const method = id ? 'PATCH' : 'POST';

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
  document.getElementById('titulo-form-simp').textContent = 'Editar Simpatizante';
  document.getElementById('btn-cancelar-simp').classList.remove('oculto');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetFormSimpatizante() {
  document.getElementById('form-simpatizante').reset();
  desbloquearCamposINE(['simp-nombre', 'simp-curp', 'simp-clave-elector', 'simp-seccion', 'simp-localidad']);
  document.getElementById('simp-id').value = '';
  document.getElementById('titulo-form-simp').textContent = 'Registrar Simpatizante';
  document.getElementById('btn-cancelar-simp').classList.add('oculto');
  document.getElementById('estado-ine-simpatizante').classList.add('oculto');
}

async function toggleAsistencia(id, asistio) {
  const item = cacheSimpatizantes.find(s => s.id === id);

  if (!esSuperUsuario()) {
    if (item && item.asistio) return;
    if (!asistio) return;

    const nombreComp = item ? item.nombre : 'este simpatizante';
    const seccionComp = item ? item.seccion : (usuarioActual.seccion_asignada || '');
    const confirmado = confirm(
      `¿Confirmar la asistencia de "${nombreComp}" (Sección ${seccionComp})?\n\nUna vez confirmada, el registro quedará bloqueado.`
    );
    if (!confirmado) return;
  }

  const res = await fetch(`/api/simpatizantes/${id}/asistencia`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      asistio: Boolean(asistio),
      rol: usuarioActual ? usuarioActual.rol : '',
      seccion_asignada: usuarioActual ? usuarioActual.seccion_asignada : ''
    })
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    alert(data.error || 'No se pudo actualizar el estatus.');
    await cargarSimpatizantes();
    return;
  }

  if (item) item.asistio = Boolean(asistio);
  renderizarSimpatizantes();
  renderizarPaseLista();
  renderizarAvancePromotores();
  if (esSuperUsuario()) cargarAvances();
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
    Nombre: s.nombre,
    CURP: s.curp || '',
    Clave_Elector: s.clave_elector || '',
    Telefono: s.telefono || '',
    Localidad: s.localidad || '',
    Referencia: s.referencia || '',
    Asistio: s.asistio ? 'SI' : 'NO'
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
// 3. PROMOTORES
// ==========================================
async function cargarPromotores() {
  const res = await fetch('/api/promotores');
  if (res.ok) {
    cachePromotores = await res.json();
    actualizarDatalistPromotores();
    if (!esCapturista()) {
      renderizarPromotores();
      renderizarAvancePromotores();
    }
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
    const nombreProm = String(p.nombre || '').trim().toUpperCase();
    const totalReferidos = cacheSimpatizantes.filter(
      s => !s.es_externo && String(s.referencia || '').trim().toUpperCase() === nombreProm
    ).length;

    return `
      <tr>
        <td><span class="badge badge-morado">${p.seccion}</span></td>
        <td><strong>${p.nombre}</strong></td>
        <td>${p.telefono || ''}</td>
        <td>${p.localidad || ''}</td>
        <td><span class="badge badge-verde">${totalReferidos} / ${META_SIMPATIZANTES_PROMOTOR}</span></td>
        <td class="no-print">
          <button type="button" class="btn btn-sm btn-editar" onclick="editarPromotor(${p.id})">Editar</button>
          <button type="button" class="btn btn-sm btn-rojo" onclick="eliminarPromotor(${p.id})">Eliminar</button>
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
  const payload = {
    nombre: quitarAcentosPreservandoEnie(nombreVal),
    telefono: document.getElementById('prom-telefono').value,
    seccion: document.getElementById('prom-seccion').value,
    localidad: document.getElementById('prom-localidad').value
  };

  const url = id ? `/api/promotores/${id}/editar` : '/api/promotores';
  const method = id ? 'PATCH' : 'POST';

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
  document.getElementById('titulo-form-prom').textContent = 'Editar Promotor';
  document.getElementById('btn-cancelar-prom').classList.remove('oculto');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetFormPromotor() {
  document.getElementById('form-promotor').reset();
  desbloquearCamposINE(['prom-nombre', 'prom-seccion', 'prom-localidad']);
  document.getElementById('prom-id').value = '';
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
      Simpatizantes: totalReferidos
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