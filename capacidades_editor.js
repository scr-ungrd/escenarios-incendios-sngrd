/* =====================================================================================
 *  capacidades_editor.js — Módulo de actualización de la Matriz Nacional de Capacidades
 *  (pestaña «Capacidades de respuesta» → botón «✎ Actualizar capacidades»).
 *
 *  - Ingreso con usuario (correo) y contraseña: Firebase Authentication.
 *  - Datos: Cloud Firestore (colecciones capacidades, usuarios, historial, meta).
 *  - Permisos: los aplican las REGLAS de Firestore (capacidades_firebase/firestore.rules);
 *    esta interfaz solo muestra u oculta lo que cada rol puede hacer.
 *      · editor: crea, edita y elimina capacidades de SU actor.
 *      · admin : todo lo anterior para cualquier actor + usuarios + bitácora + herramientas.
 *  - Usa la conexión compartida del portal: window.FB() (ver app_enso_scr.html).
 *  - Se carga bajo demanda (no pesa en el portal hasta que alguien pulsa el botón).
 * ===================================================================================== */
(() => {
  if (window.CAP_EDITOR) return;

  // ---------------------------------------------------------------- constantes
  const ACTORES = window.CAP_ACTORES || {
    COING: 'COING – Ejército Nacional de Colombia', BRIAD: 'BRIAD – Ejército Nacional de Colombia',
    ARC: 'Armada de la República de Colombia', FAC: 'Fuerza Aeroespacial Colombiana',
    AVIPO: 'AVIPO – Policía Nacional de Colombia', PONALSAR: 'PONALSAR – Policía Nacional de Colombia',
    DCC: 'Defensa Civil Colombiana', CRC: 'Cruz Roja Colombiana', DNBC: 'Dirección Nacional de Bomberos de Colombia',
    PNN: 'Parques Nacionales Naturales de Colombia', SMD: 'SMD – UNGRD', SDG: 'SDG – UNGRD' };
  const URLS = window.CAP_URLS || { registros: 'capacidades_app.json', catalogos: 'capacidades_catalogos.json' };

  // Actor responsable de los registros que ya existían (importación inicial); el admin puede reasignar.
  function actorDe(r) {
    const e = norm(r.ent), t = norm(r.tipoEnt);
    if (t.includes('DEFENSA CIVIL') || e.includes('DEFENSA CIVIL')) return 'DCC';
    if (t.includes('POLICIA') && (e.includes('AVIACION') || e.includes('AVIPO'))) return 'AVIPO';
    if (t.includes('POLICIA') || e.includes('POLICIA') || e.includes('MANEJO DE EMERGENCIAS')) return 'PONALSAR';
    if (e.startsWith('EJERCITO') || t.includes('EJERCITO') || /BIADE|BRIAD/.test(t + ' ' + e)) return 'BRIAD';
    if (t.includes('ARMADA') || e.includes('ARMADA')) return 'ARC';
    if (t.includes('AEROESPACIAL') || e.includes('AEROESPACIAL')) return 'FAC';
    if (t.includes('CRUZ ROJA') || e.includes('CRUZ ROJA')) return 'CRC';
    if (t.includes('BOMBEROS') || e.includes('BOMBEROS')) return 'DNBC';
    if (t.includes('PARQUES') || e.includes('PARQUES NACIONALES')) return 'PNN';
    return 'SMD';   // alcaldías, gobernaciones y demás beneficiarios del Programa RDAP
  }

  // Campos del formulario: [clave, etiqueta, tipo, catálogo, ayuda]
  const GRUPOS = [
    ['Identificación', [
      ['actor', 'Actor responsable', 'actor'],
      ['ent', 'Entidad que reporta', 'ent', null, 'Escriba o elija del directorio de entidades.'],
      ['tipoEnt', 'Tipo de entidad', 'sel', 'CAT_TIPO_ENTIDAD'],
      ['idEnt', 'ID entidad (directorio)', 'text', null, 'Se completa solo si la entidad está en el directorio.'],
      ['fecha', 'Fecha de reporte', 'date'],
    ]],
    ['Ubicación', [
      ['dep', 'Departamento', 'dep'],
      ['mun', 'Municipio', 'mun', null, 'Define el código DIVIPOLA con el que el registro aparece en el mapa.'],
      ['lat', 'Latitud (opcional)', 'num', null, 'Grados decimales, p. ej. 4.6097'],
      ['lon', 'Longitud (opcional)', 'num', null, 'Grados decimales, p. ej. -74.0817'],
    ]],
    ['Recurso', [
      ['cat', 'Categoría de capacidad', 'sel', 'CAT_CATEGORIA_CAPACIDAD'],
      ['tipo', 'Tipo de recurso', 'text', null, 'Ej.: Motobomba, Carrotanque, Brigada forestal'],
      ['desc', 'Descripción', 'area'],
      ['cant', 'Cantidad', 'num'],
      ['und', 'Unidad de medida', 'sel', 'CAT_UNIDAD'],
      ['capTec', 'Capacidad técnica', 'text', null, 'Ej.: 1.000 galones, 4x4, 20 personas'],
      ['esp', 'Capacidad especializada', 'sel', 'CAT_ESPECIALIDAD'],
      ['nivel', 'Nivel de capacidad', 'sel', 'CAT_NIVEL_CAPACIDAD'],
    ]],
    ['Operación', [
      ['estado', 'Estado', 'sel', 'CAT_ESTADO'],
      ['disp', 'Disponibilidad', 'sel', 'CAT_DISPONIBILIDAD'],
      ['d247', 'Disponibilidad 24/7', 'sel', 'CAT_DISP_247'],
      ['pers', 'Personal requerido', 'num'],
      ['auton', 'Autonomía', 'sel', 'CAT_AUTONOMIA'],
      ['alcance', 'Alcance operativo', 'sel', 'CAT_ALCANCE'],
      ['movil', 'Capacidad de movilización', 'sel', 'CAT_MOVILIZACION'],
      ['tAlist', 'Tiempo de alistamiento', 'sel', 'CAT_TIEMPO_ALIST'],
      ['tMov', 'Tiempo de movilización', 'sel', 'CAT_TIEMPO_MOV'],
      ['apoyo', 'Apoyo fuera de jurisdicción', 'sel', 'CAT_APOYO'],
    ]],
    ['Calidad y observaciones', [
      ['calidad', 'Calidad del dato', 'sel', 'CAT_CALIDAD_DATO'],
      ['obs', 'Observaciones', 'area'],
    ]],
    ['Programa RDAP (solo si aplica)', [
      ['fuente', 'Fuente de financiación', 'text'], ['evento', 'Evento de origen', 'text'],
      ['rdap', 'ID registro RDAP', 'text'], ['fDon', 'Fecha correo donación', 'date'],
      ['benef', 'Entidad beneficiaria original', 'text'], ['ayuda', 'Tipo de ayuda humanitaria', 'text'],
      ['lote', 'Descripción del lote RDAP', 'area'], ['usd', 'Presupuesto (US$)', 'num'],
      ['recep', 'Estado de recepción', 'text'], ['sala', 'Articulación sala de crisis', 'text'],
    ], 'rdap'],
  ];
  const NUMERICOS = new Set(['lat', 'lon', 'cant', 'pers', 'usd']);
  const CLAVES_DATOS = ['id', 'ent', 'tipoEnt', 'dep', 'mun', 'divipola', 'cat', 'tipo', 'desc', 'cant', 'und', 'estado', 'disp', 'nivel',
    'esp', 'alcance', 'lat', 'lon', 'fecha', 'idEnt', 'capTec', 'd247', 'pers', 'auton', 'movil', 'tAlist', 'tMov', 'apoyo', 'calidad', 'obs',
    'fuente', 'evento', 'rdap', 'fDon', 'benef', 'ayuda', 'lote', 'usd', 'recep', 'sala', 'o'];
  // Columnas de la matriz unificada (exportación CSV)
  const COLS_MATRIZ = [['ID_CAPACIDAD', 'id'], ['FECHA_REPORTE', 'fecha'], ['ID_ENTIDAD', 'idEnt'], ['ENTIDAD', 'ent'], ['TIPO_ENTIDAD', 'tipoEnt'],
    ['DEPARTAMENTO', 'dep'], ['MUNICIPIO', 'mun'], ['DIVIPOLA', 'divipola'], ['CATEGORIA_CAPACIDAD', 'cat'], ['TIPO_RECURSO', 'tipo'],
    ['DESCRIPCIÓN', 'desc'], ['CANTIDAD', 'cant'], ['UNIDAD_MEDIDA', 'und'], ['CAPACIDAD_TÉCNICA', 'capTec'], ['ESTADO', 'estado'],
    ['DISPONIBILIDAD', 'disp'], ['DISPONIBILIDAD_24_7', 'd247'], ['PERSONAL_REQUERIDO', 'pers'], ['AUTONOMÍA', 'auton'],
    ['ALCANCE_OPERATIVO', 'alcance'], ['CAPACIDAD_MOVILIZACIÓN', 'movil'], ['TIEMPO_ALISTAMIENTO', 'tAlist'], ['TIEMPO_MOVILIZACIÓN', 'tMov'],
    ['APOYO_FUERA_JURISDICCIÓN', 'apoyo'], ['CAPACIDAD_ESPECIALIZADA', 'esp'], ['NIVEL_CAPACIDAD', 'nivel'], ['LATITUD', 'lat'],
    ['LONGITUD', 'lon'], ['CALIDAD_DATO', 'calidad'], ['FUENTE_FINANCIACIÓN', 'fuente'], ['EVENTO_ORIGEN', 'evento'],
    ['ID_REGISTRO_RDAP', 'rdap'], ['FECHA_CORREO_DONACION', 'fDon'], ['ENTIDAD_BENEFICIARIO_ORIGINAL', 'benef'],
    ['TIPO_AYUDA_HUMANITARIA', 'ayuda'], ['DESCRIPCION_LOTE_RDAP', 'lote'], ['PRESUPUESTO_USD', 'usd'], ['ESTADO_RECEPCIÓN', 'recep'],
    ['ARTICULACIÓN_SALA_CRISIS', 'sala'], ['OBSERVACIONES', 'obs'], ['ACTOR_RESPONSABLE', 'actor'], ['ULTIMA_ACTUALIZACION', 'actualizado'],
    ['ACTUALIZADO_POR', 'actualizadoPor']];

  // ---------------------------------------------------------------- utilidades
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  function norm(s) { return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim(); }
  const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  const fechaTxt = v => { if (!v) return '—'; const d = v.toDate ? v.toDate() : new Date(v); return isNaN(d) ? '—' : d.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }); };
  const ms = v => (v && v.toMillis) ? v.toMillis() : (v ? new Date(v).getTime() || 0 : 0);
  const $ = (sel, r = raiz) => r.querySelector(sel);
  const $$ = (sel, r = raiz) => [...r.querySelectorAll(sel)];
  function claveTemporal() {
    const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', v = new Uint32Array(12); crypto.getRandomValues(v);
    return [...v].map(x => a[x % a.length]).join('') + '#7';
  }
  function descargar(nombre, texto, tipo) {
    const b = new Blob([texto], { type: tipo }), u = URL.createObjectURL(b), a = document.createElement('a');
    a.href = u; a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000);
  }
  const MSJ_AUTH = {
    'auth/invalid-credential': 'Correo o contraseña incorrectos.', 'auth/wrong-password': 'Correo o contraseña incorrectos.',
    'auth/user-not-found': 'Correo o contraseña incorrectos.', 'auth/invalid-email': 'El correo no es válido.',
    'auth/too-many-requests': 'Demasiados intentos. Espere unos minutos o restablezca la contraseña.',
    'auth/network-request-failed': 'Sin conexión con el servicio de autenticación.',
    'auth/email-already-in-use': 'Ese correo ya tiene una cuenta. Si es un usuario retirado, reactívelo en la lista.',
    'auth/weak-password': 'La contraseña debe tener al menos 6 caracteres.',
    'auth/operation-not-allowed': 'El inicio de sesión con correo no está activado en Firebase (Authentication → Sign-in method).',
    'permission-denied': 'No tiene permiso para esta acción.',
  };
  const textoError = e => MSJ_AUTH[e && e.code] || (e && e.message) || String(e);

  // ---------------------------------------------------------------- estado
  let raiz, fb, A, auth, usuario = null, perfil = null, regs = [], CATS = null, cambios = false, vista = 'caps';
  let filtro = { q: '', actor: '' }, usuariosLista = [];
  const esAdmin = () => perfil && perfil.rol === 'admin';

  // ---------------------------------------------------------------- estilos
  const CSS = `
  #cped{position:fixed;inset:0;z-index:6000;background:rgba(10,25,40,.55);display:flex;align-items:flex-start;justify-content:center;padding:2.5vh 12px;font-family:Inter,"Public Sans",system-ui,sans-serif;color:#1B2430}
  #cped[hidden]{display:none}
  #cped *{box-sizing:border-box}
  #cped .caja{background:#F4F7F6;width:min(1320px,100%);max-height:95vh;border-radius:14px;box-shadow:0 18px 60px rgba(0,0,0,.35);display:flex;flex-direction:column;overflow:hidden}
  #cped .cab{display:flex;align-items:center;gap:14px;padding:12px 18px;background:#0F4C3A;color:#fff}
  #cped .cab h2{margin:0;font:700 17px "Barlow Semi Condensed",Inter,sans-serif;letter-spacing:.2px;flex:1}
  #cped .cab .quien{font-size:12.5px;opacity:.92;text-align:right;line-height:1.3}
  #cped .cab button{background:rgba(255,255,255,.14);color:#fff;border:1px solid rgba(255,255,255,.3);border-radius:7px;padding:6px 10px;font:600 12.5px Inter,sans-serif;cursor:pointer}
  #cped .cab button:hover{background:rgba(255,255,255,.25)}
  #cped .cab .x{font-size:18px;line-height:1;padding:4px 10px}
  #cped .emu{background:#FFF4D6;color:#7A5A00;font-size:12.5px;padding:6px 18px;border-bottom:1px solid #EBD9A6}
  #cped .tabs{display:flex;gap:2px;padding:0 14px;background:#E3ECE8;border-bottom:1px solid #CBD9D3}
  #cped .tabs button{background:none;border:0;border-bottom:3px solid transparent;padding:10px 14px;font:600 13px Inter,sans-serif;color:#41524B;cursor:pointer}
  #cped .tabs button.on{border-bottom-color:#0F4C3A;color:#0F4C3A}
  #cped .cuerpo{overflow:auto;padding:16px 18px 22px;flex:1}
  #cped .tarjeta{background:#fff;border:1px solid #D8E2DE;border-radius:11px;padding:16px}
  #cped .login{max-width:400px;margin:5vh auto}
  #cped .login h3{margin:0 0 4px;font:700 18px "Barlow Semi Condensed",Inter,sans-serif;color:#0F4C3A}
  #cped .login p{margin:0 0 14px;font-size:13px;color:#5B6878}
  #cped label{display:block;font-size:11.5px;font-weight:600;color:#5B6878;text-transform:uppercase;letter-spacing:.4px;margin:10px 0 4px}
  #cped input,#cped select,#cped textarea{width:100%;font:13.5px Inter,sans-serif;color:#1B2430;border:1px solid #C9D5D0;border-radius:8px;padding:8px 10px;background:#fff}
  #cped textarea{min-height:64px;resize:vertical}
  #cped input:focus,#cped select:focus,#cped textarea:focus{outline:none;border-color:#2E7D63;box-shadow:0 0 0 3px rgba(46,125,99,.15)}
  #cped input[readonly]{background:#F1F4F3;color:#5B6878}
  #cped .btn{display:inline-flex;align-items:center;gap:6px;font:600 13px Inter,sans-serif;border-radius:8px;padding:8px 14px;cursor:pointer;border:1px solid #0F4C3A;background:#0F4C3A;color:#fff}
  #cped .btn:hover{background:#13654D}
  #cped .btn.sec{background:#fff;color:#0F4C3A}
  #cped .btn.sec:hover{background:#EEF5F2}
  #cped .btn.peligro{background:#fff;color:#B42318;border-color:#E3A9A3}
  #cped .btn.peligro:hover{background:#FDF0EE}
  #cped .btn:disabled{opacity:.55;cursor:wait}
  #cped .btn.mini{padding:4px 9px;font-size:12px}
  #cped .link{background:none;border:0;color:#1F5A94;font:13px Inter,sans-serif;cursor:pointer;text-decoration:underline;padding:0}
  #cped .msg{margin-top:10px;font-size:13px;border-radius:8px;padding:8px 10px}
  #cped .msg.err{background:#FDECEA;color:#8A1C12}
  #cped .msg.ok{background:#E7F5EE;color:#0B5A3C}
  #cped .msg.info{background:#EAF1FA;color:#1F4E80}
  #cped .msg:empty{display:none}
  #cped .barra{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:12px}
  #cped .barra input[type=search]{max-width:340px}
  #cped .barra select{max-width:300px}
  #cped .barra .cuenta{margin-left:auto;font-size:12.5px;color:#5B6878}
  #cped table{width:100%;border-collapse:collapse;font-size:12.8px;background:#fff}
  #cped th{position:sticky;top:0;background:#0F4C3A;color:#fff;text-align:left;font-weight:600;padding:8px 10px;white-space:nowrap;z-index:1}
  #cped td{padding:7px 10px;border-bottom:1px solid #E3EAE7;vertical-align:top}
  #cped tr:hover td{background:#F6FAF8}
  #cped #cpTbody td:first-child{white-space:nowrap}
  #cped #cpTbody td:nth-child(2){min-width:190px}
  #cped #cpTbody td:nth-child(3){min-width:150px}
  #cped .tabla{border:1px solid #D8E2DE;border-radius:10px;overflow:auto;max-height:58vh}
  #cped .sub{display:block;font-size:11.5px;color:#6B7A88}
  #cped .acc{white-space:nowrap;display:flex;gap:6px}
  #cped .chip{display:inline-block;font-size:11px;font-weight:600;padding:2px 8px;border-radius:20px;background:#E3ECE8;color:#0F4C3A;white-space:nowrap}
  #cped .chip.no{background:#F3E3E1;color:#8A1C12}
  #cped .vacio{padding:24px;text-align:center;color:#6B7A88}
  #cped .form-ov{position:fixed;inset:0;z-index:6100;background:rgba(10,25,40,.45);display:flex;justify-content:center;align-items:flex-start;padding:3vh 12px;overflow:auto}
  #cped .form{background:#fff;width:min(980px,100%);border-radius:12px;box-shadow:0 16px 50px rgba(0,0,0,.35);margin-bottom:3vh}
  #cped .form .fcab{padding:14px 18px;border-bottom:1px solid #E3EAE7;display:flex;align-items:center;gap:10px}
  #cped .form .fcab h3{margin:0;font:700 17px "Barlow Semi Condensed",Inter,sans-serif;color:#0F4C3A;flex:1}
  #cped .form .fcuerpo{padding:6px 18px 10px}
  #cped fieldset{border:1px solid #E0E8E4;border-radius:10px;padding:6px 14px 14px;margin:12px 0}
  #cped fieldset.rdap{border-color:#EBD9A6;background:#FFFCF3}
  #cped legend{font:700 13.5px "Barlow Semi Condensed",Inter,sans-serif;color:#0F4C3A;padding:0 6px}
  #cped .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:0 16px}
  #cped .grid .ancho{grid-column:1/-1}
  #cped .ayuda{font-size:11.5px;color:#6B7A88;margin-top:3px}
  #cped .req label::after{content:" *";color:#B42318}
  #cped .form .fpie{padding:12px 18px;border-top:1px solid #E3EAE7;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
  #cped .form .fpie .meta{font-size:12px;color:#6B7A88;flex:1}
  #cped .dos{display:grid;grid-template-columns:minmax(280px,380px) 1fr;gap:16px;align-items:start}
  #cped .prog{height:8px;background:#E3ECE8;border-radius:4px;overflow:hidden;margin-top:10px}
  #cped .prog i{display:block;height:100%;width:0;background:#2E7D63;transition:width .2s}
  #cped h4{margin:0 0 8px;font:700 15px "Barlow Semi Condensed",Inter,sans-serif;color:#0F4C3A}
  #cped .nota{font-size:12.5px;color:#5B6878;line-height:1.5}
  @media (max-width:760px){ #cped .dos{grid-template-columns:1fr} #cped .cab .quien{display:none} }`;

  // ---------------------------------------------------------------- montaje
  function montar() {
    const st = document.createElement('style'); st.id = 'cped-css'; st.textContent = CSS; document.head.appendChild(st);
    raiz = document.createElement('div'); raiz.id = 'cped'; raiz.hidden = true;
    raiz.setAttribute('role', 'dialog'); raiz.setAttribute('aria-modal', 'true'); raiz.setAttribute('aria-label', 'Actualizar capacidades');
    raiz.innerHTML = `<div class="caja">
      <div class="cab"><h2>Actualización de la Matriz Nacional de Capacidades · SNGRD</h2>
        <div class="quien" id="cpQuien"></div>
        <button type="button" id="cpSalir" hidden>Cerrar sesión</button>
        <button type="button" class="x" id="cpX" aria-label="Cerrar">✕</button></div>
      <div class="emu" id="cpEmu" hidden>Modo de prueba local: conectado al <b>emulador de Firebase</b>. Nada de lo que haga aquí afecta la base real.</div>
      <nav class="tabs" id="cpTabs" hidden></nav>
      <div class="cuerpo" id="cpCuerpo"></div></div>`;
    document.body.appendChild(raiz);
    $('#cpX').onclick = cerrar;
    $('#cpSalir').onclick = async () => { await A.signOut(auth); };
    raiz.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('.form-ov')) cerrar(); });
  }

  async function iniciarFirebase() {
    if (fb) return;
    if (!window.FB || !window.FB_INFO || !window.FB_INFO.disponible) throw new Error('Firebase no está configurado en este portal (config.js).');
    fb = await window.FB();
    if (!fb) throw new Error('No se pudo conectar con Firebase.');
    A = await import(fb.URL_FB + 'firebase-auth.js');
    auth = A.getAuth(fb.app);
    if (fb.emulador) A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    await A.setPersistence(auth, A.browserSessionPersistence);   // la sesión termina al cerrar el navegador
    $('#cpEmu').hidden = !fb.emulador;
    A.onAuthStateChanged(auth, alCambiarSesion);
  }

  async function abrir() {
    if (!raiz) montar();
    raiz.hidden = false; document.body.style.overflow = 'hidden';
    try { await iniciarFirebase(); if (!usuario) pantallaLogin(); }
    catch (e) { $('#cpCuerpo').innerHTML = `<div class="tarjeta login"><h3>No disponible</h3><div class="msg err">${esc(textoError(e))}</div></div>`; }
  }
  function cerrar() {
    if (!raiz) return;
    raiz.hidden = true; document.body.style.overflow = '';
    if (cambios) {   // el tablero vuelve a leer la base para mostrar los cambios
      cambios = false; window.CAP_RECARGAR && window.CAP_RECARGAR();
      const av = document.createElement('div');
      av.textContent = 'Actualizando el tablero con los cambios…';
      av.style.cssText = 'position:fixed;left:50%;top:20px;transform:translateX(-50%);background:#0F4C3A;color:#fff;padding:10px 16px;border-radius:8px;z-index:7000;font:600 14px Inter,sans-serif';
      document.body.appendChild(av); setTimeout(() => location.reload(), 400);
    }
  }

  // ---------------------------------------------------------------- sesión
  async function alCambiarSesion(u) {
    usuario = u; perfil = null; filtro = { q: '', actor: '' };   // cada sesión empieza sin filtros
    $('#cpSalir').hidden = !u; $('#cpTabs').hidden = true; $('#cpQuien').textContent = '';
    if (!u) { if (!raiz.hidden) pantallaLogin(); return; }
    $('#cpCuerpo').innerHTML = '<div class="vacio">Verificando permisos…</div>';
    try {
      const s = await fb.fs.getDoc(fb.fs.doc(fb.db, 'usuarios', u.uid));
      if (!s.exists() || s.data().activo !== true) {
        const uid = u.uid, correo = u.email;
        await A.signOut(auth);
        if (s.exists()) pantallaLogin('Su usuario está desactivado. Contacte al administrador del módulo.');
        else pantallaLogin('Esta cuenta no tiene permisos en el módulo. El administrador debe darla de alta.', { uid, correo });
        return;
      }
      perfil = s.data();
      $('#cpQuien').innerHTML = `${esc(perfil.nombre || u.email)}<br><span style="opacity:.8">${esc(perfil.rol === 'admin' ? 'Administrador' : (ACTORES[perfil.actor] || perfil.actor))}</span>`;
      await cargarCatalogos();
      await cargarRegistros();
      vista = 'caps'; pintarTabs(); pintar();
    } catch (e) { $('#cpCuerpo').innerHTML = `<div class="tarjeta"><div class="msg err">${esc(textoError(e))}</div></div>`; }
  }

  function pantallaLogin(aviso = '', sinPerfil = null) {
    $('#cpTabs').hidden = true;
    $('#cpCuerpo').innerHTML = `<form class="tarjeta login" id="cpLogin" autocomplete="on">
      <h3>Ingreso para actualizar capacidades</h3>
      <p>Acceso para las entidades designadas por el administrador del módulo (UNGRD).</p>
      <label for="cpCorreo">Usuario (correo)</label><input id="cpCorreo" type="email" autocomplete="username" required>
      <label for="cpClave">Contraseña</label><input id="cpClave" type="password" autocomplete="current-password" required>
      <div style="display:flex;gap:10px;align-items:center;margin-top:14px">
        <button class="btn" type="submit" id="cpEntrar">Ingresar</button>
        <button class="link" type="button" id="cpOlvido">¿Olvidó su contraseña?</button></div>
      <div class="msg ${aviso ? 'err' : ''}" id="cpLoginMsg">${esc(aviso)}</div>
      ${sinPerfil ? `<div class="msg info" style="font-size:12.5px;line-height:1.5">Datos para el administrador (alta del primer administrador en la consola de Firebase):<br>
        Cuenta: <b>${esc(sinPerfil.correo)}</b><br>
        Firestore Database → base <b>(default)</b> → colección <b>usuarios</b> → documento con ID exactamente igual a:<br>
        <code style="user-select:all;background:#fff;padding:2px 6px;border-radius:4px;display:inline-block;margin:4px 0">${esc(sinPerfil.uid)}</code>
        <button class="link" type="button" id="cpCopiarUid">Copiar</button><br>
        con los campos <code>rol</code> = admin (texto) y <code>activo</code> = true (booleano).</div>` : ''}</form>`;
    const f = $('#cpLogin'), m = $('#cpLoginMsg');
    f.onsubmit = async e => {
      e.preventDefault(); const b = $('#cpEntrar'); b.disabled = true; m.className = 'msg'; m.textContent = '';
      try { await A.signInWithEmailAndPassword(auth, $('#cpCorreo').value.trim(), $('#cpClave').value); }
      catch (er) { m.className = 'msg err'; m.textContent = textoError(er); }
      finally { b.disabled = false; }
    };
    $('#cpOlvido').onclick = async () => {
      const c = $('#cpCorreo').value.trim();
      if (!c) { m.className = 'msg err'; m.textContent = 'Escriba su correo y vuelva a pulsar «¿Olvidó su contraseña?».'; return; }
      try { await A.sendPasswordResetEmail(auth, c); m.className = 'msg ok'; m.textContent = 'Si el correo está registrado, recibirá un enlace para crear una nueva contraseña.'; }
      catch (er) { m.className = 'msg err'; m.textContent = textoError(er); }
    };
    const bc = $('#cpCopiarUid'); if (bc) bc.onclick = () => navigator.clipboard?.writeText(sinPerfil.uid).then(() => { bc.textContent = 'Copiado'; });
    setTimeout(() => $('#cpCorreo')?.focus(), 30);
  }

  // ---------------------------------------------------------------- datos
  async function cargarCatalogos() {
    if (CATS) return;
    try { const r = await fetch(URLS.catalogos, { cache: 'no-cache' }); CATS = r.ok ? await r.json() : null; } catch (e) { CATS = null; }
    CATS ||= { catalogos: {}, divipola: [], entidades: [] };
    CATS.deps = [...new Map(CATS.divipola.map(([c, d]) => [c.slice(0, 2), d])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }
  async function cargarRegistros() {
    const s = await fb.fs.getDocs(fb.fs.collection(fb.db, 'capacidades'));
    regs = s.docs.map(d => ({ ...d.data(), _ver: ms(d.data().actualizado) }))
      .sort((a, b) => String(a.id).localeCompare(String(b.id), 'es', { numeric: true }));
  }
  const misRegs = () => esAdmin() ? regs : regs.filter(r => r.actor === perfil.actor);

  // ---------------------------------------------------------------- pestañas
  function pintarTabs() {
    const t = [['caps', esAdmin() ? 'Capacidades' : 'Mis capacidades']];
    if (esAdmin()) t.push(['usuarios', 'Usuarios'], ['bitacora', 'Bitácora'], ['herr', 'Herramientas']);
    t.push(['cuenta', 'Mi cuenta']);
    const n = $('#cpTabs'); n.hidden = false;
    n.innerHTML = t.map(([k, l]) => `<button type="button" data-v="${k}" class="${k === vista ? 'on' : ''}">${l}</button>`).join('');
    n.onclick = e => { const b = e.target.closest('button'); if (!b) return; vista = b.dataset.v; pintarTabs(); pintar(); };
  }
  function pintar() {
    if (vista === 'caps') vistaCapacidades();
    else if (vista === 'usuarios') vistaUsuarios();
    else if (vista === 'bitacora') vistaBitacora();
    else if (vista === 'herr') vistaHerramientas();
    else vistaCuenta();
  }

  // ---------------------------------------------------------------- vista: capacidades
  function vistaCapacidades() {
    const c = $('#cpCuerpo');
    const opcActores = esAdmin() ? `<select id="cpFActor"><option value="">Todos los actores</option>${Object.entries(ACTORES).map(([k, v]) =>
      `<option value="${k}" ${filtro.actor === k ? 'selected' : ''}>${esc(v)} (${regs.filter(r => r.actor === k).length})</option>`).join('')}</select>` : '';
    c.innerHTML = `<div class="barra">
        <button class="btn" type="button" id="cpNuevo">＋ Nueva capacidad</button>
        <input type="search" id="cpBuscar" placeholder="Buscar por ID, entidad, municipio, recurso…" value="${esc(filtro.q)}">
        ${opcActores}<span class="cuenta" id="cpCuenta"></span></div>
      ${esAdmin() ? '' : `<p class="nota" style="margin:0 0 10px">Usted ve y administra las capacidades de <b>${esc(ACTORES[perfil.actor] || perfil.actor)}</b>. Cada cambio queda con la fecha de actualización y su usuario.</p>`}
      <div class="msg" id="cpCapMsg"></div>
      <div class="tabla"><table><thead><tr><th>ID</th><th>Entidad</th><th>Municipio</th><th>Categoría / recurso</th><th>Cant.</th><th>Estado</th>${esAdmin() ? '<th>Actor</th>' : ''}<th>Última actualización</th><th></th></tr></thead>
      <tbody id="cpTbody"></tbody></table></div>`;
    $('#cpNuevo').onclick = () => abrirFormulario(null);
    $('#cpBuscar').oninput = e => { filtro.q = e.target.value; pintarFilas(); };
    if (esAdmin()) $('#cpFActor').onchange = e => { filtro.actor = e.target.value; pintarFilas(); };
    $('#cpTbody').onclick = e => {
      const b = e.target.closest('button[data-acc]'); if (!b) return;
      const r = regs.find(x => x.id === b.dataset.id); if (!r) return;
      if (b.dataset.acc === 'editar') abrirFormulario(r); else eliminar(r);
    };
    pintarFilas();
  }
  function pintarFilas() {
    const q = norm(filtro.q);
    const lista = misRegs().filter(r => (!filtro.actor || r.actor === filtro.actor) &&
      (!q || norm([r.id, r.ent, r.mun, r.dep, r.cat, r.tipo, r.desc, r.divipola].join(' ')).includes(q)));
    $('#cpCuenta').textContent = `${lista.length.toLocaleString('es-CO')} de ${misRegs().length.toLocaleString('es-CO')} registros`;
    const MAX = 400;
    $('#cpTbody').innerHTML = lista.length ? lista.slice(0, MAX).map(r => `<tr>
      <td><b>${esc(r.id)}</b>${r.o === 'U' ? ' <span class="chip">RDAP</span>' : ''}</td>
      <td>${esc(r.ent)}<span class="sub">${esc(r.tipoEnt || '')}</span></td>
      <td>${esc(r.mun || '—')}<span class="sub">${esc(r.dep || '')}${r.divipola ? ' · ' + esc(r.divipola) : ' · <i>sin DIVIPOLA</i>'}</span></td>
      <td>${esc(r.cat)}<span class="sub">${esc(r.tipo || '')}</span></td>
      <td>${esc(r.cant ?? '')} <span class="sub">${esc(r.und || '')}</span></td>
      <td>${esc(r.estado || '—')}</td>
      ${esAdmin() ? `<td><span class="chip">${esc(r.actor || '—')}</span></td>` : ''}
      <td>${fechaTxt(r.actualizado)}<span class="sub">${esc(r.actualizadoPor || '')}</span></td>
      <td class="acc"><button class="btn sec mini" type="button" data-acc="editar" data-id="${esc(r.id)}">Editar</button>
        <button class="btn peligro mini" type="button" data-acc="eliminar" data-id="${esc(r.id)}">Eliminar</button></td></tr>`).join('')
      + (lista.length > MAX ? `<tr><td colspan="9" class="vacio">Se muestran ${MAX} de ${lista.length}. Use la búsqueda para encontrar un registro.</td></tr>` : '')
      : `<tr><td colspan="9" class="vacio">${regs.length ? 'No hay registros con ese filtro.' : 'La base aún no tiene registros. ' + (esAdmin() ? 'Use Herramientas → Importar matriz inicial.' : 'Use «＋ Nueva capacidad».')}</td></tr>`;
  }

  // ---------------------------------------------------------------- formulario
  function opciones(lista, valor, vacio = '— Seleccione —') {
    const l = [...(lista || [])];
    if (valor && !l.some(x => norm(x) === norm(valor))) l.unshift(valor);      // conserva valores fuera de catálogo
    return `<option value="">${vacio}</option>` + l.map(x => `<option ${norm(x) === norm(valor) ? 'selected' : ''}>${esc(x)}</option>`).join('');
  }
  function campoHTML([k, etq, tipo, cat, ayuda], r) {
    const v = r[k] ?? '', id = 'cf_' + k;
    const req = ['ent', 'cat', 'mun', 'actor'].includes(k) ? ' req' : '';
    let ctl;
    if (tipo === 'sel') ctl = `<select id="${id}" name="${k}">${opciones(CATS.catalogos[cat], v)}</select>`;
    else if (tipo === 'area') ctl = `<textarea id="${id}" name="${k}" maxlength="2000">${esc(v)}</textarea>`;
    else if (tipo === 'num') ctl = `<input id="${id}" name="${k}" type="text" inputmode="decimal" value="${esc(v)}">`;
    else if (tipo === 'date') ctl = `<input id="${id}" name="${k}" type="date" value="${esc(/^\d{4}-\d{2}-\d{2}/.test(v) ? String(v).slice(0, 10) : '')}">`;
    else if (tipo === 'ent') ctl = `<input id="${id}" name="${k}" list="cpEntLista" value="${esc(v)}" maxlength="200" autocomplete="off">`;
    else if (tipo === 'actor') ctl = esAdmin()
      ? `<select id="${id}" name="${k}">${Object.entries(ACTORES).map(([a, n]) => `<option value="${a}" ${a === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`
      : `<input id="${id}" value="${esc(ACTORES[perfil.actor] || perfil.actor)}" readonly><input type="hidden" name="${k}" value="${esc(perfil.actor)}">`;
    else if (tipo === 'dep') ctl = `<select id="${id}" name="${k}"><option value="">— Seleccione —</option>${CATS.deps.map(([c, d]) => `<option value="${c}">${esc(d)}</option>`).join('')}</select>`;
    else if (tipo === 'mun') ctl = `<select id="${id}" name="${k}"><option value="">— Seleccione el departamento —</option></select><div class="ayuda" id="cpDivi"></div>`;
    else ctl = `<input id="${id}" name="${k}" type="text" value="${esc(v)}" maxlength="300">`;
    const ancho = (tipo === 'area') ? ' ancho' : '';
    return `<div class="campo${req}${ancho}"><label for="${id}">${esc(etq)}</label>${ctl}${ayuda && tipo !== 'mun' ? `<div class="ayuda">${esc(ayuda)}</div>` : ''}${ayuda && tipo === 'mun' ? '' : ''}</div>`;
  }

  function abrirFormulario(orig) {
    const r = orig ? { ...orig } : { actor: esAdmin() ? (filtro.actor || 'SMD') : perfil.actor, fecha: hoy(), calidad: 'Reportada por entidad' };
    const ov = document.createElement('div'); ov.className = 'form-ov';
    const ents = [...new Set([...CATS.entidades.map(e => e.nombre), ...regs.map(x => x.ent)].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    ov.innerHTML = `<form class="form" id="cpForm" novalidate>
      <div class="fcab"><h3>${orig ? 'Editar capacidad ' + esc(orig.id) : 'Nueva capacidad'}</h3>
        <button class="btn sec mini" type="button" id="cpFCerrar">Cancelar</button></div>
      <div class="fcuerpo">
        ${GRUPOS.map(([tit, campos, cls]) => `<fieldset class="${cls || ''}"><legend>${tit}</legend><div class="grid">${campos.map(f => campoHTML(f, r)).join('')}</div></fieldset>`).join('')}
        <datalist id="cpEntLista">${ents.map(e => `<option value="${esc(e)}">`).join('')}</datalist>
      </div>
      <div class="fpie"><span class="meta">${orig ? `Última actualización: ${fechaTxt(orig.actualizado)} · ${esc(orig.actualizadoPor || '—')}` : 'La fecha de actualización y su usuario se registran automáticamente al guardar.'}</span>
        <div class="msg" id="cpFMsg" style="flex-basis:100%;order:3"></div>
        <button class="btn" type="submit" id="cpGuardar">Guardar</button></div></form>`;
    raiz.appendChild(ov);
    const F = $('#cpForm', ov), selDep = $('#cf_dep', ov), selMun = $('#cf_mun', ov), divi = $('#cpDivi', ov);
    // Departamento / municipio → DIVIPOLA
    const llenarMun = (dc, sel) => {
      const lista = CATS.divipola.filter(([c]) => c.startsWith(dc)).sort((a, b) => a[2].localeCompare(b[2], 'es'));
      selMun.innerHTML = `<option value="">${dc ? '— Seleccione —' : '— Seleccione el departamento —'}</option>` +
        lista.map(([c, , m]) => `<option value="${c}" ${c === sel ? 'selected' : ''}>${esc(m)}</option>`).join('');
      mostrarDivi();
    };
    const mostrarDivi = () => { divi.textContent = selMun.value ? 'DIVIPOLA: ' + selMun.value : (orig && !orig.divipola ? 'Este registro no tenía DIVIPOLA: elija el municipio para ubicarlo en el mapa.' : ''); };
    let dc = r.divipola ? String(r.divipola).slice(0, 2) : '';
    if (!dc && r.dep) { const d = CATS.deps.find(([, n]) => norm(n) === norm(r.dep)); if (d) dc = d[0]; }
    let mc = r.divipola || '';
    if (!mc && dc && r.mun) { const m = CATS.divipola.find(([c, , n]) => c.startsWith(dc) && norm(n) === norm(r.mun)); if (m) mc = m[0]; }
    selDep.value = dc; llenarMun(dc, mc);
    selDep.onchange = () => llenarMun(selDep.value, '');
    selMun.onchange = mostrarDivi;
    // Entidad del directorio → ID y tipo de entidad
    const inpEnt = $('#cf_ent', ov);
    inpEnt.onchange = () => {
      const e = CATS.entidades.find(x => norm(x.nombre) === norm(inpEnt.value));
      if (e) { $('#cf_idEnt', ov).value = e.id; if (!$('#cf_tipoEnt', ov).value && e.tipo) $('#cf_tipoEnt', ov).innerHTML = opciones(CATS.catalogos.CAT_TIPO_ENTIDAD, e.tipo); }
    };
    const cerrarF = () => ov.remove();
    $('#cpFCerrar', ov).onclick = cerrarF;
    ov.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); cerrarF(); } });
    F.onsubmit = async e => {
      e.preventDefault();
      const m = $('#cpFMsg', ov), b = $('#cpGuardar', ov);
      const { datos, errores } = leerFormulario(F, orig);
      if (errores.length) { m.className = 'msg err'; m.innerHTML = 'Revise: ' + errores.map(esc).join(' · '); return; }
      b.disabled = true; m.className = 'msg info'; m.textContent = 'Guardando…';
      try { const id = await guardar(datos, orig); cerrarF(); avisar(`Capacidad ${id} ${orig ? 'actualizada' : 'creada'}.`); }
      catch (er) { m.className = 'msg err'; m.textContent = er.message === 'CONFLICTO'
        ? 'Otra persona modificó este registro mientras usted lo editaba. Cierre el formulario y vuelva a abrirlo para ver la versión actual.'
        : textoError(er); }
      finally { b.disabled = false; }
    };
    setTimeout(() => (esAdmin() ? $('#cf_actor', ov) : inpEnt).focus(), 30);
  }

  function leerFormulario(F, orig) {
    const fd = new FormData(F), datos = {}, errores = [];
    for (const [, campos] of GRUPOS) for (const [k, etq, tipo] of campos) {
      if (tipo === 'dep' || tipo === 'mun') continue;
      let v = (fd.get(k) ?? '').toString().trim();
      if (NUMERICOS.has(k)) {
        if (v === '') continue;
        const n = Number(v.replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
        if (!isFinite(n)) { errores.push(`${etq}: debe ser un número`); continue; }
        v = n;
      }
      if (v !== '') datos[k] = v;
    }
    const mc = (fd.get('mun') || '').toString();
    if (mc) { const m = CATS.divipola.find(([c]) => c === mc); datos.divipola = mc; datos.dep = m[1]; datos.mun = m[2]; }
    else if (orig && !orig.divipola) { datos.divipola = ''; if (orig.dep) datos.dep = orig.dep; if (orig.mun) datos.mun = orig.mun; }
    else errores.push('Municipio: elija departamento y municipio');
    if (!datos.ent) errores.push('Entidad que reporta: obligatoria');
    if (!datos.cat) errores.push('Categoría de capacidad: obligatoria');
    if (!datos.actor || !ACTORES[datos.actor]) errores.push('Actor responsable: no válido');
    if (datos.lat != null && (datos.lat < -5 || datos.lat > 14)) errores.push('Latitud fuera de Colombia (−5 a 14)');
    if (datos.lon != null && (datos.lon < -82 || datos.lon > -66)) errores.push('Longitud fuera de Colombia (−82 a −66)');
    if ((datos.lat == null) !== (datos.lon == null)) errores.push('Latitud y longitud van juntas (o ambas vacías)');
    if (datos.cant != null && datos.cant < 0) errores.push('Cantidad: no puede ser negativa');
    if (orig && orig.o) datos.o = orig.o;   // conserva el origen (matriz unificada RDAP)
    return { datos, errores };
  }

  function siguienteId(extra = 0) {
    let max = 0;
    for (const r of regs) { const m = /^CAP-(\d+)$/.exec(r.id || ''); if (m) max = Math.max(max, +m[1]); }
    return 'CAP-' + String(max + 1 + extra).padStart(4, '0');
  }
  function diferencias(a, b) {
    const k = new Set([...Object.keys(a || {}), ...Object.keys(b || {})].filter(x => CLAVES_DATOS.includes(x) || x === 'actor'));
    const out = [];
    for (const x of k) if (String(a?.[x] ?? '') !== String(b?.[x] ?? '')) out.push(`${x}: ${String(a?.[x] ?? '∅').slice(0, 40)} → ${String(b?.[x] ?? '∅').slice(0, 40)}`);
    return out.join('; ').slice(0, 900);
  }

  async function guardar(datos, orig) {
    const { doc, collection, runTransaction, serverTimestamp } = fb.fs;
    const email = usuario.email;
    for (let intento = 0; intento < 6; intento++) {
      const id = orig ? orig.id : siguienteId(intento);
      const ref = doc(fb.db, 'capacidades', id);
      try {
        await runTransaction(fb.db, async tx => {
          const s = await tx.get(ref);
          if (!orig && s.exists()) throw Object.assign(new Error('ID_OCUPADO'), { ocupado: true });
          if (orig) {
            if (!s.exists()) throw new Error('El registro ya no existe: otra persona lo eliminó.');
            if (ms(s.data().actualizado) !== orig._ver) throw new Error('CONFLICTO');
          }
          const previo = s.exists() ? s.data() : {};
          const reg = { ...datos, id, actualizado: serverTimestamp(), actualizadoPor: email };
          if (!('divipola' in reg)) reg.divipola = '';
          if (orig) { if (previo.creado) reg.creado = previo.creado; if (previo.creadoPor) reg.creadoPor = previo.creadoPor; }
          else { reg.creado = serverTimestamp(); reg.creadoPor = email; }
          tx.set(ref, reg);
          tx.set(doc(fb.db, 'meta', 'capacidades'), { actualizado: serverTimestamp(), por: email });
          tx.set(doc(collection(fb.db, 'historial')), { accion: orig ? 'editar' : 'crear', capId: id, actor: reg.actor, ent: reg.ent,
            por: email, fecha: serverTimestamp(), detalle: orig ? diferencias(previo, reg) : `${reg.cat} · ${reg.mun || ''} ${reg.dep || ''}`.trim() });
        });
        cambios = true;
        await cargarRegistros(); pintarFilas();
        return id;
      } catch (e) { if (e.ocupado) continue; throw e; }
    }
    throw new Error('No se pudo asignar un ID nuevo. Intente de nuevo.');
  }

  async function eliminar(r) {
    if (!confirm(`¿Eliminar la capacidad ${r.id}?\n\n${r.ent} · ${r.cat}${r.tipo ? ' · ' + r.tipo : ''}\n${r.mun || ''} ${r.dep || ''}\n\nEsta acción no se puede deshacer (queda registrada en la bitácora).`)) return;
    const { doc, collection, runTransaction, serverTimestamp } = fb.fs, email = usuario.email;
    try {
      await runTransaction(fb.db, async tx => {
        const ref = doc(fb.db, 'capacidades', r.id), s = await tx.get(ref);
        if (!s.exists()) return;
        tx.delete(ref);
        tx.set(doc(fb.db, 'meta', 'capacidades'), { actualizado: serverTimestamp(), por: email });
        tx.set(doc(collection(fb.db, 'historial')), { accion: 'eliminar', capId: r.id, actor: r.actor || '', ent: r.ent || '', por: email,
          fecha: serverTimestamp(), detalle: `${r.cat} · ${r.tipo || ''} · ${r.mun || ''} ${r.dep || ''} · cant. ${r.cant ?? ''}`.slice(0, 900) });
      });
      cambios = true; await cargarRegistros(); pintarFilas(); avisar(`Capacidad ${r.id} eliminada.`);
    } catch (e) { avisar(textoError(e), true); }
  }
  function avisar(t, error = false) {
    const m = $('#cpCapMsg') || $('#cpUMsg') || $('#cpHMsg'); if (!m) return;
    m.className = 'msg ' + (error ? 'err' : 'ok'); m.textContent = t;
    clearTimeout(avisar._t); avisar._t = setTimeout(() => { if (m.isConnected) { m.className = 'msg'; m.textContent = ''; } }, 6000);
  }

  // ---------------------------------------------------------------- vista: usuarios (admin)
  async function vistaUsuarios() {
    const c = $('#cpCuerpo');
    c.innerHTML = `<div class="dos">
      <form class="tarjeta" id="cpUForm" autocomplete="off"><h4>Nuevo usuario</h4>
        <label for="cuCorreo">Correo (usuario)</label><input id="cuCorreo" type="email" required>
        <label for="cuNombre">Nombre de la persona</label><input id="cuNombre" required maxlength="120">
        <label for="cuRol">Rol</label><select id="cuRol"><option value="editor">Editor (carga las capacidades de su actor)</option><option value="admin">Administrador</option></select>
        <label for="cuActor">Actor</label><select id="cuActor">${Object.entries(ACTORES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
        <label for="cuClave">Contraseña temporal</label>
        <div style="display:flex;gap:6px"><input id="cuClave" type="text" required minlength="8"><button class="btn sec mini" type="button" id="cuGen">Generar</button></div>
        <div class="ayuda">Entréguela a la persona por un canal seguro; puede cambiarla con «Mi cuenta → Cambiar contraseña».</div>
        <div style="margin-top:14px"><button class="btn" type="submit" id="cuCrear">Crear usuario</button></div>
        <div class="msg" id="cpUMsg"></div></form>
      <div><h4>Usuarios del módulo</h4><div class="tabla"><table><thead><tr><th>Usuario</th><th>Actor</th><th>Rol</th><th>Estado</th><th>Alta</th><th></th></tr></thead>
        <tbody id="cpUTb"><tr><td colspan="6" class="vacio">Cargando…</td></tr></tbody></table></div>
        <p class="nota">«Desactivar» retira el acceso de inmediato (la cuenta se conserva y puede reactivarse). Para borrar definitivamente la cuenta de acceso use la consola de Firebase → Authentication.</p></div></div>`;
    $('#cuGen').onclick = () => { $('#cuClave').value = claveTemporal(); };
    $('#cuRol').onchange = () => { $('#cuActor').disabled = $('#cuRol').value === 'admin'; };
    $('#cpUForm').onsubmit = crearUsuario;
    $('#cpUTb').onclick = accionUsuario;
    await listarUsuarios();
  }
  async function listarUsuarios() {
    const s = await fb.fs.getDocs(fb.fs.collection(fb.db, 'usuarios'));
    usuariosLista = s.docs.map(d => ({ uid: d.id, ...d.data() })).sort((a, b) => String(a.correo).localeCompare(String(b.correo)));
    $('#cpUTb').innerHTML = usuariosLista.map(u => `<tr>
      <td><b>${esc(u.nombre || '')}</b><span class="sub">${esc(u.correo || '')}</span></td>
      <td><select data-uid="${u.uid}" data-k="actor" ${u.rol === 'admin' ? 'disabled' : ''}>${Object.entries(ACTORES).map(([k, v]) => `<option value="${k}" ${k === u.actor ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></td>
      <td><select data-uid="${u.uid}" data-k="rol" ${u.uid === usuario.uid ? 'disabled' : ''}><option value="editor" ${u.rol === 'editor' ? 'selected' : ''}>Editor</option><option value="admin" ${u.rol === 'admin' ? 'selected' : ''}>Admin</option></select></td>
      <td><span class="chip ${u.activo ? '' : 'no'}">${u.activo ? 'Activo' : 'Desactivado'}</span></td>
      <td>${fechaTxt(u.creado)}</td>
      <td class="acc">${u.uid === usuario.uid ? '<span class="sub">(usted)</span>' : `
        <button class="btn sec mini" type="button" data-acc="activo" data-uid="${u.uid}">${u.activo ? 'Desactivar' : 'Activar'}</button>
        <button class="btn sec mini" type="button" data-acc="clave" data-uid="${u.uid}" title="Envía al correo un enlace para crear una nueva contraseña">Restablecer contraseña</button>`}</td></tr>`).join('')
      || '<tr><td colspan="6" class="vacio">Sin usuarios.</td></tr>';
    $('#cpUTb').onchange = async e => {
      const s2 = e.target.closest('select[data-uid]'); if (!s2) return;
      const u = usuariosLista.find(x => x.uid === s2.dataset.uid);
      await actualizarUsuario(u, { [s2.dataset.k]: s2.value });
    };
  }
  async function crearUsuario(e) {
    e.preventDefault();
    const m = $('#cpUMsg'), b = $('#cuCrear');
    const correo = $('#cuCorreo').value.trim().toLowerCase(), nombre = $('#cuNombre').value.trim(), rol = $('#cuRol').value;
    const actor = rol === 'admin' ? '' : $('#cuActor').value, clave = $('#cuClave').value;
    if (!correo || !nombre || clave.length < 8) { m.className = 'msg err'; m.textContent = 'Complete correo, nombre y una contraseña de al menos 8 caracteres.'; return; }
    b.disabled = true; m.className = 'msg info'; m.textContent = 'Creando…';
    // Se crea la cuenta en una instancia secundaria para no cerrar la sesión del administrador.
    const sec = fb.appMod.initializeApp(fb.cfg, 'alta-' + Date.now());
    try {
      const sAuth = A.getAuth(sec);
      if (fb.emulador) A.connectAuthEmulator(sAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
      const cred = await A.createUserWithEmailAndPassword(sAuth, correo, clave);
      await A.signOut(sAuth);
      const { doc, setDoc, addDoc, collection, serverTimestamp } = fb.fs;
      await setDoc(doc(fb.db, 'usuarios', cred.user.uid), { correo, nombre, rol, actor, activo: true, creado: serverTimestamp(), creadoPor: usuario.email });
      await addDoc(collection(fb.db, 'historial'), { accion: 'usuario', capId: '', actor, ent: nombre, por: usuario.email, fecha: serverTimestamp(), detalle: `Alta de ${correo} (${rol}${actor ? ' · ' + actor : ''})` });
      m.className = 'msg ok'; m.textContent = `Usuario ${correo} creado. Entréguele su contraseña temporal.`;
      $('#cpUForm').reset(); $('#cuActor').disabled = false; await listarUsuarios();
    } catch (er) { m.className = 'msg err'; m.textContent = textoError(er); }
    finally { b.disabled = false; try { await fb.appMod.deleteApp(sec); } catch (x) {} }
  }
  async function actualizarUsuario(u, cambio) {
    const { doc, updateDoc, addDoc, collection, serverTimestamp } = fb.fs, m = $('#cpUMsg');
    try {
      const c = { ...cambio, actualizado: serverTimestamp() };
      if (cambio.rol === 'editor' && !u.actor) c.actor = 'SMD';
      await updateDoc(doc(fb.db, 'usuarios', u.uid), c);
      await addDoc(collection(fb.db, 'historial'), { accion: 'usuario', capId: '', actor: cambio.actor || u.actor || '', ent: u.nombre || '', por: usuario.email,
        fecha: serverTimestamp(), detalle: `${u.correo}: ${Object.entries(cambio).map(([k, v]) => k + ' = ' + v).join(', ')}` });
      m.className = 'msg ok'; m.textContent = `Usuario ${u.correo} actualizado.`;
    } catch (er) { m.className = 'msg err'; m.textContent = textoError(er); }
    await listarUsuarios();
  }
  async function accionUsuario(e) {
    const b = e.target.closest('button[data-acc]'); if (!b) return;
    const u = usuariosLista.find(x => x.uid === b.dataset.uid), m = $('#cpUMsg');
    if (b.dataset.acc === 'activo') {
      if (u.activo && !confirm(`¿Desactivar a ${u.correo}? Perderá el acceso de inmediato.`)) return;
      await actualizarUsuario(u, { activo: !u.activo });
    } else if (b.dataset.acc === 'clave') {
      try { await A.sendPasswordResetEmail(auth, u.correo); m.className = 'msg ok'; m.textContent = `Se envió a ${u.correo} un enlace para crear una nueva contraseña.`; }
      catch (er) { m.className = 'msg err'; m.textContent = textoError(er); }
    }
  }

  // ---------------------------------------------------------------- vista: bitácora (admin)
  async function vistaBitacora() {
    const c = $('#cpCuerpo');
    c.innerHTML = `<div class="barra"><h4 style="margin:0">Últimos cambios</h4><span class="cuenta" id="cpBCuenta"></span></div>
      <div class="tabla"><table><thead><tr><th>Fecha</th><th>Acción</th><th>Registro</th><th>Actor</th><th>Usuario</th><th>Detalle</th></tr></thead>
      <tbody id="cpBTb"><tr><td colspan="6" class="vacio">Cargando…</td></tr></tbody></table></div>`;
    try {
      const { collection, query, orderBy, limit, getDocs } = fb.fs;
      const s = await getDocs(query(collection(fb.db, 'historial'), orderBy('fecha', 'desc'), limit(300)));
      const ACC = { crear: 'Creó', editar: 'Editó', eliminar: 'Eliminó', importar: 'Importó', usuario: 'Usuarios' };
      $('#cpBCuenta').textContent = `${s.size} más recientes`;
      $('#cpBTb').innerHTML = s.docs.map(d => { const h = d.data(); return `<tr><td>${fechaTxt(h.fecha)}</td><td><span class="chip">${ACC[h.accion] || esc(h.accion)}</span></td>
        <td>${esc(h.capId || '')}<span class="sub">${esc(h.ent || '')}</span></td><td>${esc(h.actor || '')}</td><td>${esc(h.por || '')}</td>
        <td style="max-width:420px"><span class="sub" style="color:#33414E">${esc(h.detalle || '')}</span></td></tr>`; }).join('')
        || '<tr><td colspan="6" class="vacio">Todavía no hay cambios registrados.</td></tr>';
    } catch (er) { $('#cpBTb').innerHTML = `<tr><td colspan="6"><div class="msg err">${esc(textoError(er))}</div></td></tr>`; }
  }

  // ---------------------------------------------------------------- vista: herramientas (admin)
  function vistaHerramientas() {
    const c = $('#cpCuerpo');
    const porActor = Object.keys(ACTORES).map(k => [k, regs.filter(r => r.actor === k).length]).filter(x => x[1]);
    c.innerHTML = `<div class="dos">
      <div class="tarjeta"><h4>Importar matriz inicial</h4>
        <p class="nota">Carga en la base en línea los registros del archivo publicado <code>${esc(URLS.registros)}</code> que todavía no estén en ella
        (mismo ID). A cada registro se le asigna el actor responsable según su entidad (Defensa Civil → DCC, Ejército → BRIAD,
        Policía → PONALSAR, Cruz Roja → CRC, bomberos → DNBC, alcaldías y gobernaciones RDAP → SMD); luego puede reasignarse al editarlo.</p>
        <button class="btn" type="button" id="cpImp">Revisar e importar</button>
        <div class="prog" id="cpProg" hidden><i></i></div><div class="msg" id="cpHMsg"></div></div>
      <div class="tarjeta"><h4>Exportar</h4>
        <p class="nota">La base en línea tiene <b>${regs.length.toLocaleString('es-CO')}</b> registros.
        ${porActor.length ? 'Por actor: ' + porActor.map(([k, n]) => `${k} ${n}`).join(' · ') + '.' : ''}</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn sec" type="button" id="cpExpJson">Descargar JSON (formato del portal)</button>
          <button class="btn sec" type="button" id="cpExpCsv">Descargar CSV (columnas de la matriz)</button></div>
        <p class="nota" style="margin-top:12px">El JSON descargado puede reemplazar <code>capacidades_app.json</code> en desarrollo: es la copia de
        respaldo que usa el portal si la base en línea no responde.</p></div></div>`;
    $('#cpImp').onclick = importar;
    $('#cpExpJson').onclick = () => {
      const datos = regs.map(r => { const o = {}; for (const k of [...CLAVES_DATOS, 'actor', 'actualizadoPor']) if (r[k] !== undefined) o[k] = r[k];
        if (r.actualizado) o.actualizado = (r.actualizado.toDate ? r.actualizado.toDate() : new Date(r.actualizado)).toISOString(); return o; });
      descargar('capacidades_app.json', JSON.stringify(datos), 'application/json');
    };
    $('#cpExpCsv').onclick = () => {
      const celda = v => { if (v == null) return ''; if (v.toDate) v = v.toDate().toISOString(); v = String(v); return /[",;\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
      const txt = '\ufeff' + COLS_MATRIZ.map(c2 => c2[0]).join(';') + '\n' + regs.map(r => COLS_MATRIZ.map(([, k]) => celda(r[k])).join(';')).join('\n');
      descargar(`MATRIZ_CAPACIDADES_EN_LINEA_${hoy()}.csv`, txt, 'text/csv;charset=utf-8');
    };
  }
  async function importar() {
    const m = $('#cpHMsg'), b = $('#cpImp'), prog = $('#cpProg'), barra = prog.querySelector('i');
    b.disabled = true; m.className = 'msg info'; m.textContent = 'Leyendo el archivo publicado…';
    try {
      const r = await fetch(URLS.registros, { cache: 'no-cache' }); if (!r.ok) throw new Error(URLS.registros + ' (' + r.status + ')');
      const archivo = await r.json(), existentes = new Set(regs.map(x => x.id));
      const nuevos = archivo.filter(x => x && x.id && !existentes.has(x.id));
      if (!nuevos.length) { m.className = 'msg ok'; m.textContent = `Nada que importar: los ${archivo.length} registros del archivo ya están en la base.`; return; }
      const cuenta = {}; nuevos.forEach(x => { const a = actorDe(x); cuenta[a] = (cuenta[a] || 0) + 1; });
      if (!confirm(`Se importarán ${nuevos.length} registros (${archivo.length - nuevos.length} ya estaban).\n\nPor actor: ${Object.entries(cuenta).map(([k, n]) => k + ' ' + n).join(', ')}\n\n¿Continuar?`)) { m.className = 'msg'; m.textContent = ''; return; }
      const { doc, collection, writeBatch, serverTimestamp } = fb.fs, email = usuario.email;
      prog.hidden = false; let hechos = 0;
      for (let i = 0; i < nuevos.length; i += 100) {
        const lote = writeBatch(fb.db);
        for (const x of nuevos.slice(i, i + 100)) {
          const reg = {};
          for (const k of CLAVES_DATOS) if (x[k] !== undefined && x[k] !== '') reg[k] = x[k];
          reg.divipola = /^\d{5}$/.test(String(x.divipola || '')) ? String(x.divipola) : '';
          reg.actor = actorDe(x); reg.actualizado = serverTimestamp(); reg.actualizadoPor = email; reg.creado = serverTimestamp(); reg.creadoPor = email;
          lote.set(doc(fb.db, 'capacidades', x.id), reg);
        }
        await lote.commit(); hechos = Math.min(nuevos.length, i + 100);
        barra.style.width = (100 * hechos / nuevos.length) + '%'; m.textContent = `Importando… ${hechos} de ${nuevos.length}`;
      }
      const fin = writeBatch(fb.db);
      fin.set(doc(fb.db, 'meta', 'capacidades'), { actualizado: serverTimestamp(), por: email });
      fin.set(doc(collection(fb.db, 'historial')), { accion: 'importar', capId: '', actor: '', ent: '', por: email, fecha: serverTimestamp(),
        detalle: `${nuevos.length} registros desde ${URLS.registros} · ${Object.entries(cuenta).map(([k, n]) => k + ' ' + n).join(', ')}` });
      await fin.commit();
      cambios = true; await cargarRegistros();
      m.className = 'msg ok'; m.textContent = `Listo: ${nuevos.length} registros importados. Al cerrar esta ventana el tablero mostrará los datos en línea.`;
    } catch (er) { m.className = 'msg err'; m.textContent = textoError(er); }
    finally { b.disabled = false; }
  }

  // ---------------------------------------------------------------- vista: mi cuenta
  function vistaCuenta() {
    $('#cpCuerpo').innerHTML = `<div class="tarjeta" style="max-width:560px"><h4>Mi cuenta</h4>
      <p class="nota"><b>${esc(perfil.nombre || '')}</b><br>${esc(usuario.email)}<br>
      Rol: ${perfil.rol === 'admin' ? 'Administrador' : 'Editor'}${perfil.actor ? ' · ' + esc(ACTORES[perfil.actor] || perfil.actor) : ''}<br>
      Registros a su cargo: ${misRegs().length.toLocaleString('es-CO')}</p>
      <button class="btn sec" type="button" id="cpMiClave">Cambiar contraseña</button>
      <div class="msg" id="cpCMsg"></div>
      <p class="nota" style="margin-top:12px">Recibirá en su correo un enlace para crear una nueva contraseña. La sesión se cierra al cerrar el navegador.</p></div>`;
    $('#cpMiClave').onclick = async () => {
      const m = $('#cpCMsg');
      try { await A.sendPasswordResetEmail(auth, usuario.email); m.className = 'msg ok'; m.textContent = 'Revise su correo: le enviamos el enlace para cambiar la contraseña.'; }
      catch (er) { m.className = 'msg err'; m.textContent = textoError(er); }
    };
  }

  window.CAP_EDITOR = { abrir, cerrar, version: '1.0' };
})();
