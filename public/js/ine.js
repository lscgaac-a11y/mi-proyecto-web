// ==========================================
// ESCANEO RÁPIDO DE CREDENCIAL INE CON VALIDACIÓN DE VIGENCIA
// ==========================================
function iniciarEscaneoINE(destino) {
  destinoINEActual = destino;
  if (destino === 'estructura') {
    const idEl = document.getElementById('est-id');
    if (idEl && idEl.value) {
      resetFormEstructura();
    }
    snapshotEscaneoEstructura = null;
  }
  const input = document.getElementById('input-foto-ine');
  if (!input) return;
  input.value = '';
  input.click();
}

function configurarProteccionAutofillEstructura() {
  const camposProtegidos = [
    { id: 'est-apellido-paterno', clave: 'apellido_paterno' },
    { id: 'est-apellido-materno', clave: 'apellido_materno' },
    { id: 'est-nombres', clave: 'nombres' },
    { id: 'est-curp', clave: 'curp' },
    { id: 'est-clave-elector', clave: 'clave_elector' }
  ];

  camposProtegidos.forEach(({ id, clave }) => {
    const el = document.getElementById(id);
    if (!el) return;

    el.addEventListener('input', (e) => {
      if (!snapshotEscaneoEstructura) return;
      if (e.inputType) {
        snapshotEscaneoEstructura[clave] = el.value;
      } else if (snapshotEscaneoEstructura[clave]) {
        el.value = snapshotEscaneoEstructura[clave];
      }
    });
  });
}

function optimizarImagenINE(archivo, maxAncho = 800, calidad = 0.72) {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let ancho = img.width;
        let alto = img.height;
        if (ancho > maxAncho) {
          alto = Math.round((alto * maxAncho) / ancho);
          ancho = maxAncho;
        }
        const canvas = document.createElement('canvas');
        canvas.width = ancho;
        canvas.height = alto;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, ancho, alto);
        resolve(canvas.toDataURL('image/jpeg', calidad));
      };
      img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      img.src = e.target.result;
    };
    lector.onerror = () => reject(new Error('Error al abrir la imagen.'));
    lector.readAsDataURL(archivo);
  });
}

function asignarValor(id, valor, bloquearEnCapturista = false) {
  const el = document.getElementById(id);
  if (!el) return;
  el.value = valor || '';
  if (bloquearEnCapturista && esCapturista() && valor) {
    el.readOnly = true;
    el.classList.add('campo-bloqueado-ine');
    el.title = 'Dato extraído de la INE (bloqueado)';
  }
}

function desbloquearCamposINE(ids) {
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.readOnly = false;
    el.classList.remove('campo-bloqueado-ine');
    el.removeAttribute('title');
  });
}

function limpiarCamposINEPorDestino(destino) {
  if (destino === 'simpatizante') {
    const ids = ['simp-nombre', 'simp-curp', 'simp-clave-elector', 'simp-seccion', 'simp-localidad'];
    desbloquearCamposINE(ids);
    ids.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
  } else if (destino === 'promotor') {
    const ids = ['prom-nombre', 'prom-seccion', 'prom-localidad'];
    desbloquearCamposINE(ids);
    ids.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
  } else if (destino === 'estructura') {
    snapshotEscaneoEstructura = null;
    [
      'est-apellido-paterno',
      'est-apellido-materno',
      'est-nombres',
      'est-fecha-nacimiento',
      'est-telefono',
      'est-correo',
      'est-curp',
      'est-clave-elector',
      'est-localidad',
      'est-cp',
      'est-seccion-principal'
    ].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const mun = document.getElementById('est-municipio');
    if (mun) mun.value = 'CUNDUACAN';
  }
}

function configurarListenerCamaraINE() {
  const input = document.getElementById('input-foto-ine');
  if (!input) return;

  input.addEventListener('change', async (e) => {
    const archivo = e.target.files && e.target.files[0];
    if (!archivo || !destinoINEActual) return;

    const destino = destinoINEActual;
    const inicio = performance.now();

    try {
      mostrarEstadoINE(destino, 'Leyendo credencial INE y verificando vigencia...', 'info');
      const imagenBase64 = await optimizarImagenINE(archivo);

      const res = await fetch('/api/ine/escanear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imagenBase64, mimeType: 'image/jpeg' })
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        limpiarCamposINEPorDestino(destino);
        mostrarEstadoINE(destino, data.error || 'No se pudo leer la credencial.', 'error');
        return;
      }

      const {
        nombres,
        apellido_paterno,
        apellido_materno,
        apellidos,
        fecha_nacimiento,
        curp,
        clave_elector,
        seccion,
        vigencia,
        localidad,
        municipio,
        codigo_postal,
        es_seccion_cunduacan
      } = data.datos;

      const nombreCompleto = quitarAcentosPreservandoEnie(`${apellidos || ''} ${nombres || ''}`).trim();

      if (destino === 'simpatizante') {
        desbloquearCamposINE(['simp-nombre', 'simp-curp', 'simp-clave-elector', 'simp-seccion', 'simp-localidad']);
        asignarValor('simp-nombre', nombreCompleto, true);
        asignarValor('simp-curp', curp, true);
        asignarValor('simp-clave-elector', clave_elector, true);
        asignarValor('simp-seccion', seccion, true);
        asignarValor('simp-localidad', localidad, true);
      } else if (destino === 'promotor') {
        desbloquearCamposINE(['prom-nombre', 'prom-seccion', 'prom-localidad']);
        asignarValor('prom-nombre', nombreCompleto, true);
        asignarValor('prom-seccion', seccion, true);
        asignarValor('prom-localidad', localidad, true);
      } else if (destino === 'estructura') {
        let pat = quitarAcentosPreservandoEnie(apellido_paterno || '');
        let mat = quitarAcentosPreservandoEnie(apellido_materno || '');
        const nomSinAcento = quitarAcentosPreservandoEnie(nombres || '');
        if (!pat && apellidos) {
          const partes = quitarAcentosPreservandoEnie(apellidos).split(/\s+/);
          pat = partes[0] || '';
          mat = partes.slice(1).join(' ');
        }

        document.getElementById('est-id').value = '';
        document.getElementById('titulo-form-est').textContent = 'Registrar Integrante en Estructura Principal';
        document.getElementById('btn-cancelar-est').classList.add('oculto');
        document.getElementById('est-telefono').value = '';
        document.getElementById('est-correo').value = '';
        actualizarPreviewFolioEstructura();

        asignarValor('est-apellido-paterno', pat);
        asignarValor('est-apellido-materno', mat);
        asignarValor('est-nombres', nomSinAcento);
        asignarValor('est-fecha-nacimiento', fecha_nacimiento);
        asignarValor('est-curp', curp);
        asignarValor('est-clave-elector', clave_elector);
        asignarValor('est-localidad', localidad);
        asignarValor('est-municipio', municipio || 'CUNDUACAN');
        asignarValor('est-cp', codigo_postal);
        asignarValor('est-seccion-principal', seccion);

        snapshotEscaneoEstructura = {
          apellido_paterno: pat,
          apellido_materno: mat,
          nombres: nomSinAcento,
          curp: curp || '',
          clave_elector: clave_elector || ''
        };

        if (seccion && SECCIONES_CUNDUACAN.includes(seccion)) {
          autocompletarZonaYRutaDesdeSeccion(seccion);
        }
      }

      const segundos = ((performance.now() - inicio) / 1000).toFixed(1);

      if (seccion && !es_seccion_cunduacan) {
        mostrarEstadoINE(
          destino,
          `Credencial vigente (${vigencia}) leída en ${segundos}s, pero la sección ${seccion} no pertenece a las 60 secciones de Cunduacán.`,
          'alerta'
        );
      } else if (esCapturista()) {
        mostrarEstadoINE(
          destino,
          `Credencial vigente (${vigencia}) leída en ${segundos}s. Datos de INE bloqueados; captura manualmente los campos restantes y guarda.`,
          'ok'
        );
      } else {
        mostrarEstadoINE(destino, `Credencial vigente (${vigencia}) leída en ${segundos}s. Verifica los datos y guarda.`, 'ok');
      }
    } catch (error) {
      console.error('Error escaneo INE:', error);
      limpiarCamposINEPorDestino(destino);
      mostrarEstadoINE(destino, 'Error de conexión al procesar la credencial.', 'error');
    }
  });
}