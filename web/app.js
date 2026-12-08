// Kyro Timbre — página del timbre.
// Habla con el timbre por /api/*. Con ?sim=1 habla con el simulador (postMessage) en vez de la red.
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const SIM = new URLSearchParams(location.search).has('sim');

const DIAS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const DIAS_LARGO = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const SUGERENCIAS = ['Entrada', 'Recreo', 'Fin de recreo', 'Almuerzo', 'Salida', 'Aviso'];
const p2 = (n) => String(n).padStart(2, '0');

let estado = null;
let horarios = [];
let ajustes = null;
let diaVista = 0; // 0 = lunes … 6 = domingo
let fallos = 0;

/* ---------- comunicación ---------- */
let rpcId = 0;
const rpcPend = new Map();
addEventListener('message', (e) => {
  const m = e.data;
  if (m && m.kind === 'res' && rpcPend.has(m.id)) { rpcPend.get(m.id)(m); rpcPend.delete(m.id); }
});

function respuesta(status, data) {
  if (status >= 200 && status < 300) return data;
  const err = new Error((data && data.error) || 'No se pudo completar');
  err.status = status; err.data = data;
  throw err;
}

// Sesión: el token que devuelve /api/login se guarda y viaja en el header X-Token en toda llamada (menos /info y /login).
// Si alguna llamada da 401 (cambiaron el PIN, por ejemplo), se borra el token y se vuelve a la pantalla de PIN.
const CLAVE_TOKEN = 'kyro-token';
let token = '';
try { token = localStorage.getItem(CLAVE_TOKEN) || ''; } catch (e) { /* sin almacenamiento */ }
function guardarToken(t) { token = t || ''; try { if (t) localStorage.setItem(CLAVE_TOKEN, t); else localStorage.removeItem(CLAVE_TOKEN); } catch (e) { /* nada */ } }
const esPublica = (ruta) => ruta === '/info' || ruta === '/login';
let alCaerSesion = () => {};

function llamar(metodo, ruta, cuerpo) {
  const publica = esPublica(ruta);
  const revisar = (r) => { if (r.status === 401 && !publica && !(ruta === '/pin' && r.data && r.data.error !== 'Falta el PIN')) { guardarToken(''); alCaerSesion(); const e = new Error('Falta el PIN'); e.status = 401; e.cancelado = true; throw e; } return respuesta(r.status, r.data); };
  if (SIM) {
    return new Promise((ok) => {
      const id = ++rpcId;
      rpcPend.set(id, ok);
      parent.postMessage({ kind: 'api', id, metodo, ruta, cuerpo, token: publica ? '' : token }, '*');
    }).then(revisar);
  }
  const headers = {};
  if (cuerpo) headers['Content-Type'] = 'application/json';
  if (!publica && token) headers['X-Token'] = token;
  return fetch('/api' + ruta, {
    method: metodo,
    headers,
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    credentials: 'same-origin',
  }).then(
    async (r) => revisar({ status: r.status, data: await r.json().catch(() => ({})) }),
    () => { const e = new Error('Sin conexión con el timbre. Revisá la Wi-Fi.'); e.sinConexion = true; throw e; },
  );
}

/* ---------- avisos ---------- */
function toast(texto, tipo) {
  const t = document.createElement('div');
  t.className = 'toast' + (tipo === 'error' ? ' error' : '');
  t.textContent = texto;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), tipo === 'error' ? 2500 : 1500);
}

async function hacer(fn, mensajeOk) {
  try { const r = await fn(); if (mensajeOk) toast(mensajeOk); return r; }
  catch (e) { if (!e.cancelado) toast(e.message || 'No se pudo completar', 'error'); return null; }
}

function confirmar(titulo, texto, botonOk) {
  return new Promise((ok) => {
    const d = $('#dlg-confirmar');
    $('#c-titulo').textContent = titulo; $('#c-texto').textContent = texto; $('#c-ok').textContent = botonOk || 'Sí';
    d.onclose = () => ok(d.returnValue === 'si');
    d.returnValue = 'no'; d.showModal();
  });
}

/* ---------- navegación ---------- */
function mostrar(vista, dir) {
  $$('.vista').forEach((v) => (v.hidden = v.id !== 'v-' + vista));
  if (dir && !matchMedia('(prefers-reduced-motion: reduce)').matches) $('#v-' + vista).animate([{ transform: `translateX(${dir * 36}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'ease-out' });   // entra desde el lado hacia donde se deslizó
  $$('.tab').forEach((t) => { if (t.dataset.vista === vista) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
  if (location.hash !== '#' + vista) history.replaceState(null, '', '#' + vista);
  if (vista === 'calendario') cargarCalendario();
  window.scrollTo(0, 0);
}
$$('.tab').forEach((t) => t.addEventListener('click', () => mostrar(t.dataset.vista)));

// Deslizar el dedo hacia la izquierda va a la pestaña siguiente (Inicio → Horarios → Calendario → Ajustes) y hacia la derecha a la anterior (celular).
// La página le dice al navegador que él solo se ocupa del scroll vertical (touch-action: pan-y en el CSS), así el gesto horizontal le llega
// siempre a la página. Se ignora si el gesto es más vertical que horizontal, si empieza sobre un campo, un deslizador o una lista que se
// desplaza de costado, o si hay una ventana abierta.
(function deslizarPestanas() {
  const orden = ['inicio', 'horarios', 'calendario', 'ajustes'];
  const celular = matchMedia('(max-width: 899px)');
  let g = null;
  const desplazaDeCostado = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const o = getComputedStyle(n).overflowX;
      if ((o === 'auto' || o === 'scroll') && n.scrollWidth > n.clientWidth + 2) return true;
    }
    return false;
  };
  addEventListener('pointerdown', (ev) => {
    g = null;
    if (ev.pointerType !== 'touch' || !ev.isPrimary || !celular.matches || document.querySelector('dialog[open]')) return;
    if (ev.target.closest('input, select, textarea') || desplazaDeCostado(ev.target)) return;
    g = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, t: performance.now() };
  }, { passive: true });
  addEventListener('pointerup', (ev) => {
    if (!g || ev.pointerId !== g.id) return;
    const dx = ev.clientX - g.x, dy = ev.clientY - g.y, dt = performance.now() - g.t;
    g = null;
    if (dt > 1000 || Math.abs(dx) < 50 || Math.abs(dx) < 1.2 * Math.abs(dy)) return;
    const tab = $('.tab[aria-current="page"]'), actual = orden.indexOf(tab ? tab.dataset.vista : 'inicio');
    const sig = actual + (dx < 0 ? 1 : -1);
    if (actual >= 0 && sig >= 0 && sig < orden.length) mostrar(orden[sig], dx < 0 ? 1 : -1);
  }, { passive: true });
  addEventListener('pointercancel', () => { g = null; }, { passive: true });
})();

/* ---------- formato ---------- */
function campos(ms, tz) {
  const d = new Date(ms + tz * 60000);
  return { anio: d.getUTCFullYear(), h: d.getUTCHours(), m: d.getUTCMinutes(), s: d.getUTCSeconds(), dow: (d.getUTCDay() + 6) % 7, dia: d.getUTCDate(), mes: d.getUTCMonth() };
}
function enTexto(seg) {
  if (seg < 60) return 'en menos de 1 minuto';
  const m = Math.round(seg / 60);
  if (m < 60) return `en ${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 24) return r ? `en ${h} h ${p2(r)} min` : `en ${h} h`;
  return '';
}
const mayus = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- INICIO ---------- */
// Símbolos del header: nivel 'ok' (verde), 'warn' (amarillo) o 'mal' (rojo).
function estadoSup(wifi, rtc, tituloWifi, tituloRtc) {
  [['wifi', wifi, tituloWifi], ['rtc', rtc, tituloRtc]].forEach(([id, nivel, t]) => {
    $$(`.st[data-st="${id}"]`).forEach((el) => {            // están en el header (celular) y en el menú lateral (escritorio)
      const tt = id === 'wifi' ? t + '. Tocá para cambiar la red' : t;
      el.title = tt; el.setAttribute('aria-label', tt);
      $('i', el).className = 'dot' + (nivel === 'ok' ? '' : ' ' + nivel);
    });
  });
}

function renderInicio() {
  const e = estado;
  if (!e) return;
  const ok = e.horaOk && e.ahoraMs != null;

  if (ok) {
    const c = campos(e.ahoraMs, e.tzMin);
    $('#reloj').innerHTML = `${p2(c.h)}:${p2(c.m)}<small>${p2(c.s)}</small>`;
    $('#fecha').textContent = `${mayus(DIAS_LARGO[c.dow])} ${c.dia} de ${MESES[c.mes]}`;
  } else {
    $('#reloj').textContent = '00:00';
    $('#fecha').textContent = 'Sin hora';
  }
  $('#aviso-hora').hidden = ok;

  estadoSup(
    e.wifi.modo === 'red' ? 'ok' : 'warn',
    e.rtc ? 'ok' : ok ? 'warn' : 'mal',
    e.wifi.modo === 'red' ? 'Wi-Fi: ' + e.wifi.ssid : 'Sin la red del colegio. Usando la red propia ' + e.wifi.ssid,
    e.rtc ? 'Reloj interno conectado' : ok ? 'Sin reloj interno: usa la hora de internet' : 'Sin hora',
  );

  // sonando
  const son = $('#sonando');
  const hayCartel = !!e.sonando && e.sonando.tipo === 'timbre';   // con Manual y Emergencia no hay cartel: el propio botón avisa
  son.hidden = !hayCartel;
  if (hayCartel) {
    const t = e.sonando.tipo;
    $('#son-tit').textContent = t === 'emergencia' ? 'Emergencia sonando' : t === 'manual' ? 'Timbre manual' : e.sonando.etiqueta || 'Sonando';
    $('#son-sub').textContent = t === 'manual' ? 'Suena mientras lo mantenés apretado' : `quedan ${Math.ceil(e.sonando.restanteMs / 1000)} s`;
  }

  // próximo
  const pc = $('#proximo');
  pc.className = 'prox-cont';
  if (!ok) { pc.classList.add('nada'); pc.textContent = 'Cuando tenga la hora, acá aparece el próximo.'; }
  else if (!e.proximo) { pc.classList.add('nada'); pc.textContent = 'No hay horarios activos. Cargá uno en Horarios.'; }
  else {
    const p = e.proximo;
    const cuando = p.dia === 0 ? enTexto(p.enSeg) : p.dia === 1 ? 'mañana' : DIAS_LARGO[p.dow - 1];
    pc.innerHTML = `<span class="prox-hora">${p.hora}</span><span class="prox-txt"><b></b><span></span></span>`;
    $('.prox-txt b', pc).textContent = p.etiqueta;
    $('.prox-txt span', pc).textContent = cuando;
  }

  // feriado
  const fer = $('#feriado');
  fer.setAttribute('aria-checked', String(e.silencio));
  fer.disabled = false;
  $('#fer-sub').textContent = e.silencio ? 'Hoy no suena' : e.suenaHoy ? 'Hoy suena igual (feriado anulado)' : 'Suena normal';

  // botones
  const ocupado = !!e.sonando || !!e.update;
  $('#btn-manual').disabled = !!e.update || !!(e.sonando && e.sonando.tipo !== 'manual' && e.sonando.tipo !== 'aviso');
  $('#btn-emerg').disabled = !!e.update;
  const emergSonando = !!(e.sonando && e.sonando.tipo === 'emergencia');
  $('.emerg span').textContent = emergSonando ? 'Sonando' : 'Emergencia';
  $('.emerg small').textContent = emergSonando ? 'Tocá para parar' : 'Mantené apretado 3 s';
  textoManual(!!(e.sonando && e.sonando.tipo === 'manual'));
}

// Sin conexión con el timbre: reloj en 00:00 y botones apagados, hasta que vuelva.
function mostrarSinConexion() {
  $('#reloj').textContent = '00:00';
  $('#fecha').textContent = 'Sin conexión con el timbre';
  estadoSup('mal', 'mal', 'Sin conexión con el timbre', 'Sin conexión con el timbre');
  $('#sonando').hidden = true;
  $('#aviso-hora').hidden = true;
  const pc = $('#proximo');
  pc.className = 'prox-cont nada';
  pc.textContent = 'Cuando se conecte, acá aparece el próximo.';
  $('#fer-sub').textContent = 'Sin conexión';
  ['#btn-manual', '#btn-emerg', '#feriado'].forEach((s) => { $(s).disabled = true; });
}

$('#feriado').addEventListener('click', () => hacer(() => llamar('POST', '/feriado', { activo: !estado.silencio }), null).then(sondearYa));
function textoManual(sonando) {
  $('#btn-manual span').textContent = sonando ? 'Sonando' : 'Manual';
  $('#btn-manual small').textContent = sonando ? 'Soltá para parar' : 'Suena mientras lo apretás';
}

/* Botones de apretar y mantener (Manual y Emergencia): al deslizar la página con el dedo (scroll) se pasa por encima de ellos, y eso no tiene que
   activarlos. En pantalla táctil se espera un momento y se cancela si el dedo se mueve o si el navegador empieza a desplazar la página.
   Con el mouse o el teclado actúa al instante. `alToqueCorto` es para un toque rápido que no llegó a ser "mantener". */
const ESPERA_TOQUE = 150, MARGEN_TOQUE = 10;
function apretarQuieto(btn, alApretar, alToqueCorto) {
  let timer = 0, pend = false, x0 = 0, y0 = 0;
  const cancelar = () => { clearTimeout(timer); pend = false; };
  btn.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (ev.pointerType !== 'touch' && ev.pointerType !== 'pen') return alApretar(ev);
    cancelar(); pend = true; x0 = ev.clientX; y0 = ev.clientY;
    timer = setTimeout(() => { if (pend) { pend = false; alApretar(ev); } }, ESPERA_TOQUE);
  });
  btn.addEventListener('pointermove', (ev) => { if (pend && Math.hypot(ev.clientX - x0, ev.clientY - y0) > MARGEN_TOQUE) cancelar(); });
  btn.addEventListener('pointerup', () => { if (pend) { cancelar(); if (alToqueCorto) alToqueCorto(); } });
  ['pointercancel', 'pointerleave'].forEach((n) => btn.addEventListener(n, cancelar));
}

// Manual: suena mientras se mantiene apretado. Cada segundo avisa que sigue apretado; si se corta el Wi-Fi, el timbre se calla solo.
(function manualApretado() {
  const btn = $('#btn-manual');
  let activo = false, latido = 0;
  const soltar = () => {
    if (!activo) return;
    activo = false; clearInterval(latido); textoManual(false);
    llamar('POST', '/manual', { accion: 'stop' }).catch(() => {}).then(sondearYa);
  };
  const apretar = async (ev) => {
    if (btn.disabled || activo) return;
    activo = true;
    try { btn.setPointerCapture(ev.pointerId); } catch (e) { /* teclado */ }
    try { await llamar('POST', '/manual', { accion: 'start' }); }
    catch (e) {
      activo = false;
      toast(e.message, 'error');
      return;
    }
    if (!activo) { llamar('POST', '/manual', { accion: 'stop' }).catch(() => {}); return; }   // lo soltó mientras arrancaba
    textoManual(true);
    latido = setInterval(() => llamar('POST', '/manual', { accion: 'mantener' }).catch(() => {}), 1000);
    sondearYa();
  };
  apretarQuieto(btn, apretar);
  ['pointerup', 'pointercancel', 'pointerleave', 'blur'].forEach((n) => btn.addEventListener(n, soltar));
  addEventListener('visibilitychange', () => { if (document.hidden) soltar(); });
  btn.addEventListener('keydown', (ev) => { if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat) { ev.preventDefault(); btn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 })); } });
  btn.addEventListener('keyup', (ev) => { if (ev.key === ' ' || ev.key === 'Enter') soltar(); });
  btn.addEventListener('contextmenu', (ev) => ev.preventDefault());
})();
$('#btn-parar').addEventListener('click', () => hacer(() => llamar('POST', '/parar'), 'Detenido').then(sondearYa));

// Emergencia: mantener apretado 3 s. El timbre hace 3 pulsos cortos mientras tanto (al apretar, al 1 y al 2) y a los 3 s suena continuo.
// Con la emergencia sonando, un toque la para. Si se suelta antes de los 3 s, se cancela.
function botonEmergencia(btn) {
  let t0 = 0, raf = 0, activo = false, contando = false;
  const pararEmergencia = () => hacer(() => llamar('POST', '/emergencia', { accion: 'stop' }), 'Detenido').then(sondearYa);
  const dibujar = (p) => btn.style.setProperty('--p', p);
  const fin = (cancelar) => {
    if (!activo) return;
    activo = false; cancelAnimationFrame(raf); dibujar(0); btn.classList.remove('manteniendo');
    if (contando) {
      contando = false;
      if (cancelar) llamar('POST', '/emergencia', { accion: 'soltar' }).catch(() => {});
    }
  };
  const paso = () => {
    if (!activo) return;
    const p = Math.min(1, (performance.now() - t0) / 3000);
    dibujar(p);
    if (p >= 1) { contando = false; setTimeout(sondearYa, 300); return; }          // a los 3 s el timbre ya arrancó solo
    raf = requestAnimationFrame(paso);
  };
  const ini = (ev) => {
    if (btn.disabled || activo) return;
    activo = true;
    if (ev && ev.pointerId !== undefined) { try { btn.setPointerCapture(ev.pointerId); } catch (e) { /* teclado */ } }
    if (estado && estado.sonando && estado.sonando.tipo === 'emergencia') {        // un toque la para
      pararEmergencia();
      return;
    }
    contando = true; t0 = performance.now(); btn.classList.add('manteniendo');
    llamar('POST', '/emergencia', { accion: 'bajar' }).catch((e) => { toast(e.message, 'error'); fin(false); });
    raf = requestAnimationFrame(paso);
  };
  apretarQuieto(btn, ini, () => { if (!btn.disabled && estado && estado.sonando && estado.sonando.tipo === 'emergencia') pararEmergencia(); });   // un toque rápido con la emergencia sonando la para
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => btn.addEventListener(n, () => fin(true)));
  btn.addEventListener('keydown', (ev) => { if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat) { ev.preventDefault(); ini(); } });
  btn.addEventListener('keyup', (ev) => { if (ev.key === ' ' || ev.key === 'Enter') fin(true); });
  btn.addEventListener('contextmenu', (ev) => ev.preventDefault());
}
botonEmergencia($('#btn-emerg'));

$('#btn-hora-aviso').addEventListener('click', ponerHora);
$('#btn-hora').addEventListener('click', ponerHora);
function ponerHora() { hacer(() => llamar('POST', '/hora', { ahoraMs: Date.now() }), 'Hora actualizada').then(sondearYa); }

/* ---------- HORARIOS ---------- */
function renderDiasVista() {
  const cont = $('#dias-vista');
  cont.replaceChildren(...DIAS_LARGO.map((n, i) => {
    const b = document.createElement('button');
    b.textContent = n.slice(0, 3).replace(/^./, (c) => c.toUpperCase());
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(i === diaVista));
    b.addEventListener('click', () => { diaVista = i; renderDiasVista(); renderHorarios(); });
    return b;
  }));
}

function miniDias(dias) {
  return `<span class="mini-dias" aria-label="Días">${DIAS.map((d, i) => `<i class="${dias.includes(i + 1) ? 'on' : ''}">${d}</i>`).join('')}</span>`;
}
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function renderHorarios() {
  const ul = $('#lista-horarios');
  const del = horarios.filter((h) => h.dias.includes(diaVista + 1)).sort((a, b) => a.hora.localeCompare(b.hora));
  if (!del.length) {
    ul.innerHTML = `<li class="vacio">No hay timbres para el ${DIAS_LARGO[diaVista]}.<br>Tocá Agregar o cargá una plantilla.</li>`;
    return;
  }
  ul.replaceChildren(...del.map((h) => {
    const li = document.createElement('li');
    li.innerHTML = `<div class="fila ${h.activo ? '' : 'apagado'}" role="button" tabindex="0">
      <span class="hora">${h.hora}</span>
      <span><span class="nombre">${esc(h.etiqueta)}</span><span class="sub">${miniDias(h.dias)}</span></span>
      <label class="interruptor" title="Activo"><input type="checkbox" ${h.activo ? 'checked' : ''} aria-label="Activo"><span></span></label></div>`;
    const fila = $('.fila', li);
    const abrir = () => editarHorario(h);
    fila.addEventListener('click', abrir);
    fila.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrir(); } });
    const sw = $('.interruptor', li);
    sw.addEventListener('click', (ev) => ev.stopPropagation());
    $('input', sw).addEventListener('change', async (ev) => {
      h.activo = ev.target.checked;
      await guardarHorarios('Guardado');
    });
    return li;
  }));
}

async function cargarHorarios() { horarios = await llamar('GET', '/horarios'); renderHorarios(); }
async function guardarHorarios(msg) {
  const r = await hacer(() => llamar('PUT', '/horarios', horarios), msg);
  await cargarHorarios();
  return r;
}

let editando = null;
function editarHorario(h) {
  editando = h || null;
  const d = $('#dlg-horario');
  $('#h-titulo').textContent = h ? 'Editar horario' : 'Nuevo horario';
  $('#h-hora').value = h ? h.hora : '08:00';
  $('#h-etiqueta').value = h ? h.etiqueta : '';
  $('#h-activo').checked = h ? h.activo : true;
  $('#h-borrar').hidden = !h;
  $('#h-error').textContent = '';
  const dias = h ? h.dias : [1, 2, 3, 4, 5];
  $('#h-dias').replaceChildren(...DIAS.map((l, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = l; b.title = DIAS_LARGO[i]; b.setAttribute('aria-label', DIAS_LARGO[i]);
    b.setAttribute('aria-pressed', String(dias.includes(i + 1)));
    b.addEventListener('click', () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')));
    return b;
  }));
  $('#h-sug').replaceChildren(...SUGERENCIAS.map((s) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = s;
    b.addEventListener('click', () => { $('#h-etiqueta').value = s; });
    return b;
  }));
  d.showModal();
}
$('#dlg-horario form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const dias = $$('#h-dias button').map((b, i) => (b.getAttribute('aria-pressed') === 'true' ? i + 1 : 0)).filter(Boolean);
  if (!dias.length) { $('#h-error').textContent = 'Elegí al menos un día.'; return; }
  const dato = { hora: $('#h-hora').value, dias, etiqueta: $('#h-etiqueta').value.trim(), activo: $('#h-activo').checked };
  if (!dato.etiqueta) { $('#h-error').textContent = 'Poné un nombre.'; return; }
  if (editando) Object.assign(editando, dato); else horarios.push({ id: PLANTILLAS.uid(), ...dato });
  $('#dlg-horario').close();
  await guardarHorarios('Guardado');
});
$('#h-borrar').addEventListener('click', async () => {
  if (!editando) return;
  $('#dlg-horario').close();
  if (!(await confirmar('¿Borrar este horario?', `${editando.hora} ${editando.etiqueta}`, 'Borrar'))) return;
  horarios = horarios.filter((h) => h !== editando);
  await guardarHorarios('Borrado');
});
$('#btn-agregar').addEventListener('click', () => editarHorario(null));
$$('dialog .cancelar').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

$('#btn-plantillas').addEventListener('click', () => {
  const cont = $('#lista-plantillas');
  cont.replaceChildren(...PLANTILLAS.lista.map((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `<b>${esc(t.nombre)}</b><span>${esc(t.detalle)}</span>`;
    b.addEventListener('click', async () => {
      $('#dlg-plantillas').close();
      if (horarios.length && !(await confirmar('¿Reemplazar los horarios?', `Se borran los ${horarios.length} horarios actuales y se cargan los de “${t.nombre}”.`, 'Reemplazar'))) return;
      horarios = PLANTILLAS.armar(t.id);
      await guardarHorarios('Plantilla cargada');
    });
    return b;
  }));
  $('#dlg-plantillas').showModal();
});

/* ---------- AJUSTES ---------- */
let tAjustes = 0;
function renderAjustes() {
  if (!ajustes) return;
  $('#aj-dur').value = String(ajustes.duracionSeg);
  $('#aj-emerg').value = String(ajustes.emergenciaSeg);
  $('#aj-auto').checked = ajustes.autoActualizar !== false;
  if (document.activeElement !== $('#aj-nombre')) $('#aj-nombre').value = ajustes.nombre || '';
}
async function guardarNombre() {
  const nombre = $('#aj-nombre').value.trim();
  if (nombre === (ajustes.nombre || '')) return;                       // sin cambios: no hace falta guardar
  const r = await hacer(() => llamar('PUT', '/nombre', { nombre }), 'Nombre guardado');
  if (r !== null) { ajustes.nombre = nombre; sondearYa(); }
}
$('#btn-nombre').addEventListener('click', guardarNombre);
$('#aj-nombre').addEventListener('change', guardarNombre);                // también al salir del campo o con Enter
/* conexión remota */
async function cargarRemoto() {
  try {
    const r = await llamar('GET', '/remoto');
    $('#rem-on').checked = !!r.activo; $('#rem-sub').textContent = r.activo ? 'Encendida' : 'Apagada';
    if (document.activeElement !== $('#rem-url')) $('#rem-url').value = r.url || '';
    $('#rem-clave').placeholder = r.claveCargada ? 'Ya está cargada: dejala vacía para no cambiarla' : 'Pegá la clave de los timbres';
    $('#rem-id').textContent = r.id || '—';
  } catch (e) { /* se reintenta al volver a entrar */ }
}
$('#btn-remoto').addEventListener('click', async () => {
  const cuerpo = { url: $('#rem-url').value.trim(), activo: $('#rem-on').checked };
  if ($('#rem-clave').value.trim()) cuerpo.clave = $('#rem-clave').value.trim();
  const r = await hacer(() => llamar('PUT', '/remoto', cuerpo), 'Conexión guardada');
  $('#rem-clave').value = '';
  await cargarRemoto();
});
$('#aj-dur').addEventListener('change', (ev) => { ajustes.duracionSeg = Number(ev.target.value); guardarAjustes(); });
$('#aj-emerg').addEventListener('change', (ev) => { ajustes.emergenciaSeg = Number(ev.target.value); guardarAjustes(); });
$('#aj-auto').addEventListener('change', (ev) => { ajustes.autoActualizar = ev.target.checked; guardarAjustes(); });

function guardarAjustes() {
  clearTimeout(tAjustes);
  tAjustes = setTimeout(async () => {
    const r = await hacer(() => llamar('PUT', '/ajustes', ajustes), 'Guardado');
    if (r === null) await cargarAjustes();
  }, 400);
}
async function cargarAjustes() { ajustes = await llamar('GET', '/ajustes'); renderAjustes(); }

function renderAjustesEstado() {
  const e = estado;
  if (!e) return;
  $('#upd-version').textContent = e.version;
  $('#aj-wifi').textContent = e.wifi.modo === 'red' ? `Conectado a ${e.wifi.ssid} (${e.wifi.ip})` : `Sin la red del colegio. Usando Kyro-Timbre (${e.wifi.ip})`;
  if (e.horaOk && e.ahoraMs != null) { const c = campos(e.ahoraMs, e.tzMin); $('#aj-hora').textContent = `${p2(c.h)}:${p2(c.m)}:${p2(c.s)}`; }
  else $('#aj-hora').textContent = 'Sin hora';
  const u = e.update;
  $('#upd-prog').hidden = !u;
  if (u) {
    $('#upd-barra').style.width = u.pct + '%';
    $('#upd-fase').textContent = { descargando: 'Descargando…', subiendo: 'Subiendo…', instalando: 'Instalando…', reiniciando: 'Reiniciando el timbre…' }[u.fase] || u.fase;
  }
  $('#btn-buscar').disabled = !!u;
  $('#btn-instalar').disabled = !!u;
}

/* ---- Wi-Fi: buscar redes, elegir una y poner la contraseña (con ojito para verla) ---- */
let redesTimer = null;
const nivelSenal = (rssi) => (rssi >= -60 ? 'Señal fuerte' : rssi >= -75 ? 'Señal media' : 'Señal débil');
function pintarRedes(lista) {
  const ul = $('#w-redes'); ul.textContent = '';
  if (!lista.length) { const li = document.createElement('li'); li.className = 'vacio'; li.textContent = 'No se encontró ninguna red. Tocá "Buscar de nuevo" o escribí el nombre.'; ul.appendChild(li); return; }
  lista.forEach((r) => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.className = 'red'; b.setAttribute('aria-pressed', String($('#w-ssid').value === r.ssid));
    b.innerHTML = '<svg class="ico" aria-hidden="true"><use href="#i-wifi"/></svg><span class="nombre"></span><span class="meta"></span>';
    b.querySelector('.nombre').textContent = r.ssid;
    b.querySelector('.meta').textContent = nivelSenal(r.rssi) + (r.segura ? ' · con clave' : ' · abierta');
    b.addEventListener('click', () => {
      $('#w-ssid').value = r.ssid; $('#w-clave').value = '';
      $$('#w-redes .red').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      $('#w-clave').focus();
    });
    li.appendChild(b); ul.appendChild(li);
  });
}
function mensajeRedes(t) { const ul = $('#w-redes'); ul.textContent = ''; const li = document.createElement('li'); li.className = 'vacio'; li.textContent = t; ul.appendChild(li); }
async function buscarRedes() {
  clearTimeout(redesTimer); mensajeRedes('Buscando redes…'); $('#w-buscar').disabled = true;
  try { await llamar('POST', '/wifi/buscar', {}); } catch (e) {
    if (!e.sinConexion) { mensajeRedes('No se pudo buscar redes. Escribí el nombre a mano.'); $('#w-buscar').disabled = false; return; }   // si solo se perdió la respuesta, la búsqueda igual empezó
  }
  let intentos = 0;
  const sondear = async () => {
    if (!$('#dlg-wifi').open) return;
    try {
      const r = await llamar('GET', '/wifi/redes');
      if (r.buscando && intentos++ < 12) { redesTimer = setTimeout(sondear, 1500); return; }
      pintarRedes(r.redes || []); $('#w-buscar').disabled = false;
    } catch (e) {                                   // al buscar, el timbre puede cortar la conexión un instante: se reintenta
      if (intentos++ < 12) redesTimer = setTimeout(sondear, 1500);
      else { mensajeRedes('No se pudo leer la lista. Escribí el nombre a mano.'); $('#w-buscar').disabled = false; }
    }
  };
  redesTimer = setTimeout(sondear, 1500);
}
function ojo(ver) {                                 // ojo cerrado = contraseña oculta; ojo abierto = se ve
  $('#w-clave').type = ver ? 'text' : 'password';
  const b = $('#w-ojo'); b.setAttribute('aria-pressed', String(ver));
  b.setAttribute('aria-label', ver ? 'Ocultar contraseña' : 'Mostrar contraseña'); b.title = ver ? 'Ocultar contraseña' : 'Mostrar contraseña';
  b.querySelector('use').setAttribute('href', ver ? '#i-ojo' : '#i-ojo-no');
}
$('#w-ojo').addEventListener('click', () => ojo($('#w-clave').type === 'password'));
$('#w-buscar').addEventListener('click', buscarRedes);
$('#dlg-wifi').addEventListener('close', () => { clearTimeout(redesTimer); ojo(false); });
function abrirWifi() {
  if ($('#dlg-wifi').open) return;
  $('#w-ssid').value = ''; $('#w-clave').value = ''; ojo(false); $('#dlg-wifi').showModal(); $('#w-ssid').focus(); buscarRedes();
}
$('#btn-wifi').addEventListener('click', abrirWifi);
$$('.st[data-st="wifi"]').forEach((b) => b.addEventListener('click', abrirWifi));         // el ícono de Wi-Fi de arriba abre lo mismo
$('#dlg-wifi form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const cuerpo = { ssid: $('#w-ssid').value.trim(), clave: $('#w-clave').value };
  $('#dlg-wifi').close();
  await hacer(() => llamar('POST', '/wifi', cuerpo), 'Guardado. El timbre se está reconectando');
});

/* actualizaciones */
let hayNueva = null;
$('#btn-buscar').addEventListener('click', async () => {
  $('#upd-msg').textContent = 'Buscando…';
  const r = await hacer(() => llamar('POST', '/actualizacion/buscar'), null);
  if (!r) { $('#upd-msg').textContent = ''; return; }
  hayNueva = r.hayNueva ? r : null;
  $('#upd-msg').textContent = r.hayNueva ? `Hay una versión nueva: ${r.ultima}. Tenés la ${r.actual}.` : `Ya tenés la última versión (${r.actual}).`;
  $('#btn-instalar').hidden = !r.hayNueva;
});
$('#btn-instalar').addEventListener('click', async () => {
  if (!(await confirmar('¿Instalar la versión ' + (hayNueva ? hayNueva.ultima : '') + '?', 'El timbre se reinicia y durante un minuto no suena.', 'Instalar'))) return;
  $('#btn-instalar').hidden = true;
  await hacer(() => llamar('POST', '/actualizacion/instalar'), 'Descargando la actualización').then(sondearYa);
});
$('#upd-archivo').addEventListener('change', async (ev) => {
  const f = ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  if (!/\.bin$/i.test(f.name)) { toast('Elegí un archivo .bin', 'error'); return; }
  if (!(await confirmar('¿Instalar ' + f.name + '?', 'El timbre se reinicia y durante un minuto no suena. Usá solo archivos .bin oficiales de Kyro Timbre.', 'Instalar'))) return;
  $('#upd-msg').textContent = '';
  if (SIM) { await hacer(() => llamar('POST', '/actualizacion/archivo', { nombre: f.name, bytes: f.size }), 'Subiendo el archivo').then(sondearYa); return; }
  try { await subirBin(f); toast('Subido. El timbre se reinicia'); }
  catch (e) { if (!e.cancelado) toast(e.message || 'No se pudo subir', 'error'); }
});
function subirBin(f) {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/actualizacion/archivo');
    x.withCredentials = true;
    x.setRequestHeader('X-Token', token);
    x.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      $('#upd-prog').hidden = false; $('#upd-barra').style.width = Math.round((e.loaded / e.total) * 100) + '%'; $('#upd-fase').textContent = 'Subiendo…';
    };
    x.onload = () => {
      let d = {}; try { d = JSON.parse(x.responseText); } catch (_) { /* sin cuerpo */ }
      if (x.status === 401) { guardarToken(''); alCaerSesion(); }
      if (x.status >= 200 && x.status < 300) ok(); else { const e = new Error(d.error || 'No se pudo subir'); e.status = x.status; no(e); }
    };
    x.onerror = () => no(new Error('Se cortó la conexión mientras subía'));
    const fd = new FormData();
    fd.append('firmware', f, f.name);        // el timbre recibe el archivo como un formulario
    x.send(fd);
  });
}

/* ---------- CALENDARIO ---------- */
const clave = (y, m0, d) => `${y}-${p2(m0 + 1)}-${p2(d)}`;
const hoyClave = () => { if (!estado || estado.ahoraMs == null) return null; const c = campos(estado.ahoraMs, estado.tzMin); return clave(c.anio, c.mes, c.dia); };
let calMes = null, calAnios = {}, calManual = [], calMeta = {}, rangoDesde = null, modoRango = false, rangoSel = null, diaSel = null;

function fechaLinda(f) {
  const [y, m, d] = f.split('-').map(Number);
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return `${mayus(DIAS_LARGO[dow].slice(0, 3))} ${d} ${MESES[m - 1].slice(0, 3)}`;
}
const dif = (a, b) => (Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5;
// junta días seguidos con el mismo nombre en un solo renglón (por ejemplo, las vacaciones de invierno)
function agrupar(items) {
  const r = [];
  items.slice().sort((a, b) => a.fecha.localeCompare(b.fecha)).forEach((x) => {
    const u = r[r.length - 1];
    if (u && u.motivo === x.motivo && u.origen === x.origen && u.modo === x.modo && dif(u.hasta, x.fecha) === 1) u.hasta = x.fecha;
    else r.push({ desde: x.fecha, hasta: x.fecha, motivo: x.motivo, origen: x.origen, modo: x.modo });
  });
  return r;
}
const rangoTexto = (g) => (g.desde === g.hasta ? fechaLinda(g.desde) : `${fechaLinda(g.desde)} – ${fechaLinda(g.hasta)}`);

async function cargarCalendario() {
  const hoy = hoyClave() || new Date().toISOString().slice(0, 10);
  const [hy, hm] = hoy.split('-').map(Number);
  if (!calMes) calMes = { y: hy, m: hm - 1 };
  const anios = [...new Set([calMes.y, hy, hy + 1])];
  try {
    const datos = await Promise.all(anios.map((a) => llamar('GET', '/calendario?anio=' + a)));
    anios.forEach((a, i) => { calAnios[a] = datos[i]; });
    calManual = datos[0].manual; calMeta = datos[0];
    renderCalendario();
  } catch (e) { if (!e.cancelado) toast(e.message, 'error'); }
}

function renderCalendario() {
  const d0 = calAnios[calMes.y];
  if (!d0) return;
  $('#cal-nac').checked = d0.config.nac;
  const est = $('#cal-estado');
  if (d0.actualizado) { const c = campos(d0.actualizado, estado ? estado.tzMin : -180); est.textContent = `Se actualizan solos desde internet. Última vez: ${c.dia}/${c.mes + 1} ${p2(c.h)}:${p2(c.m)}`; }
  else est.textContent = d0.error ? 'Todavía no pudo bajarlos. Reintenta solo.' : 'Se actualizan solos desde internet.';
  const aviso = $('#cal-aviso');
  aviso.hidden = d0.hayDatos || !d0.config.nac;
  aviso.textContent = `Todavía no hay feriados de ${calMes.y}. Cuando el timbre tenga internet los baja solo.`;
  $('#cal-rango').hidden = !modoRango;

  // grilla del mes
  $('#mes-tit').textContent = `${mayus(MESES[calMes.m])} ${calMes.y}`;
  const mapa = new Map(d0.dias.map((d) => [d.fecha, d]));
  const primero = (new Date(Date.UTC(calMes.y, calMes.m, 1)).getUTCDay() + 6) % 7;
  const dim = new Date(Date.UTC(calMes.y, calMes.m + 1, 0)).getUTCDate();
  const hoy = hoyClave();
  const celdas = DIAS.map((l) => { const s = document.createElement('span'); s.className = 'cal-cab'; s.textContent = l; return s; });
  for (let i = 0; i < primero; i++) celdas.push(document.createElement('span'));
  for (let d = 1; d <= dim; d++) {
    const f = clave(calMes.y, calMes.m, d), info = mapa.get(f);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'cal-dia'; b.textContent = d;
    if ((primero + d - 1) % 7 >= 5) b.classList.add('finde');
    if (info && !info.apagado) b.classList.add(info.origen === 'manual' ? (info.silencio ? 'man-no' : 'man-si') : 'fer');
    if (f === hoy) b.classList.add('hoy');
    if (modoRango && rangoDesde === f) b.classList.add('sel');
    const txt = fechaLinda(f) + (info && !info.apagado ? ': ' + info.motivo : '');
    b.title = txt; b.setAttribute('aria-label', txt);
    b.addEventListener('click', () => tocarDia(f, info));
    celdas.push(b);
  }
  $('#cal-grid').replaceChildren(...celdas);

  // próximos días sin timbre
  const hy = Number((hoy || new Date().toISOString()).slice(0, 4));
  const futuros = [];
  [hy, hy + 1].forEach((a) => (calAnios[a] ? calAnios[a].dias : []).forEach((d) => { if (d.silencio && (!hoy || d.fecha >= hoy)) futuros.push(d); }));
  const fila = (g, extra) => {
    const li = document.createElement('li');
    li.innerHTML = '<span class="f"></span><span class="m"></span>';
    $('.f', li).textContent = rangoTexto(g); $('.m', li).textContent = g.motivo;
    if (extra) li.append(extra);
    return li;
  };
  const tag = (t) => { const s = document.createElement('span'); s.className = 'tag'; s.textContent = t; return s; };
  const prox = agrupar(futuros.map((d) => ({ fecha: d.fecha, motivo: d.motivo, origen: d.origen, modo: d.modo }))).slice(0, 6);
  $('#prox-fer').replaceChildren(...(prox.length ? prox.map((g) => fila(g, tag(g.origen === 'manual' ? 'A mano' : 'Nacional'))) : [Object.assign(document.createElement('li'), { className: 'vacio', textContent: d0.hayDatos ? 'No hay días sin timbre cargados más adelante.' : 'Todavía no hay feriados bajados.' })]));

  // cargados a mano
  const man = agrupar(calManual.map((m) => ({ fecha: m.fecha, motivo: m.motivo || 'Día cargado a mano', origen: 'manual', modo: m.modo })));
  $('#man-fer').replaceChildren(...(man.length ? man.map((g) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn chico'; b.textContent = 'Borrar';
    b.addEventListener('click', async () => {
      if (!(await confirmar('¿Borrar estos días?', `${g.motivo}: ${rangoTexto(g)}`, 'Borrar'))) return;
      await hacer(() => llamar('POST', '/calendario/borrar', { desde: g.desde, hasta: g.hasta }), 'Borrado');
      cargarCalendario();
    });
    const li = fila(g, tag(g.modo === 'suena' ? 'Suena igual' : 'No suena'));
    li.append(b);
    return li;
  }) : [Object.assign(document.createElement('li'), { className: 'vacio', textContent: 'No cargaste ningún día.' })]));
}

function tocarDia(f, info) {
  if (modoRango) {
    if (!rangoDesde) { rangoDesde = f; renderCalendario(); return; }
    const [desde, hasta] = f < rangoDesde ? [f, rangoDesde] : [rangoDesde, f];
    rangoSel = { desde, hasta };
    $('#r-rango').textContent = desde === hasta ? fechaLinda(desde) : `${fechaLinda(desde)} al ${fechaLinda(hasta)} (${dif(desde, hasta) + 1} días)`;
    $('#r-motivo').value = ''; $('#r-error').textContent = '';
    $('#dlg-rango').showModal(); $('#r-motivo').focus();
    return;
  }
  diaSel = { f, info, modo: info && info.origen === 'manual' ? info.modo : 'auto' };
  $('#d-titulo').textContent = fechaLinda(f);
  $('#d-motivo').textContent = info && !info.apagado ? info.motivo : info ? info.motivo + ' (feriados nacionales apagados)' : 'Día común.';
  const ops = [['auto', info && info.auto ? 'Automático (feriado)' : 'Automático'], ['silencio', 'No suena'], ['suena', 'Suena igual']];
  $('#d-ops').replaceChildren(...ops.map(([m, t]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = t; b.setAttribute('role', 'radio'); b.setAttribute('aria-pressed', String(diaSel.modo === m));
    b.addEventListener('click', () => { diaSel.modo = m; $$('#d-ops button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
    return b;
  }));
  $('#dlg-dia').showModal();
}
$('#dlg-dia form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('#dlg-dia').close();
  await hacer(() => llamar('POST', '/calendario/dia', { fecha: diaSel.f, modo: diaSel.modo, motivo: diaSel.info && diaSel.info.motivo && diaSel.info.origen !== 'manual' ? diaSel.info.motivo : (diaSel.info && diaSel.info.motivo) || '' }), 'Guardado');
  cargarCalendario();
});
$('#dlg-rango form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const motivo = $('#r-motivo').value.trim();
  if (!motivo) { $('#r-error').textContent = 'Poné un nombre.'; return; }
  $('#dlg-rango').close();
  modoRango = false; rangoDesde = null;
  await hacer(() => llamar('POST', '/calendario/rango', { ...rangoSel, motivo }), 'Guardado');
  cargarCalendario();
});
$('#r-sug').replaceChildren(...['Vacaciones de invierno', 'Feriado provincial', 'Jornada institucional', 'Día no laborable'].map((s) => {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = s;
  b.addEventListener('click', () => { $('#r-motivo').value = s; });
  return b;
}));
$('#btn-rango').addEventListener('click', () => { modoRango = true; rangoDesde = null; renderCalendario(); $('#cal-grid').scrollIntoView({ block: 'center' }); });
$('#cal-rango-cancelar').addEventListener('click', () => { modoRango = false; rangoDesde = null; renderCalendario(); });
$('#dlg-rango').addEventListener('close', () => { if (modoRango) { rangoDesde = null; renderCalendario(); } });
const irMes = (n) => { const d = new Date(Date.UTC(calMes.y, calMes.m + n, 1)); calMes = { y: d.getUTCFullYear(), m: d.getUTCMonth() }; if (calAnios[calMes.y]) renderCalendario(); else cargarCalendario(); };
$('#mes-ant').addEventListener('click', () => irMes(-1));
$('#mes-sig').addEventListener('click', () => irMes(1));
$('#cal-nac').addEventListener('change', async (ev) => {
  await hacer(() => llamar('PUT', '/calendario', { nac: ev.target.checked }), ev.target.checked ? 'Feriados nacionales activados' : 'Feriados nacionales apagados');
  cargarCalendario();
});
$('#cal-actualizar').addEventListener('click', async () => {
  $('#cal-estado').textContent = 'Consultando internet…';
  await hacer(() => llamar('POST', '/calendario/actualizar'), 'Feriados actualizados');
  cargarCalendario();
});

/* ---------- desplegables con la marca Neo (la lista nativa de Chrome o Android no se puede estilizar) ---------- */
function neoSelect(sel) {
  sel.hidden = true;
  const caja = document.createElement('div'); caja.className = 'neo-sel';
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'neo-sel-btn';
  btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
  const lista = document.createElement('ul'); lista.className = 'neo-sel-lista'; lista.setAttribute('role', 'listbox'); lista.hidden = true;
  caja.append(btn, lista);
  sel.after(caja);
  let activo = -1;
  const items = () => [...lista.children];
  const pintar = () => {
    lista.replaceChildren(...[...sel.options].map((o, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option'); li.textContent = o.textContent; li.dataset.i = i; li.setAttribute('aria-selected', String(o.selected));
      return li;
    }));
    const o = sel.options[sel.selectedIndex];
    btn.textContent = o ? o.textContent : '';
  };
  const marcar = (i) => {
    activo = i;
    items().forEach((li, k) => li.classList.toggle('activo', k === i));
    const li = items()[i]; if (li) li.scrollIntoView({ block: 'nearest' });
  };
  const abrir = () => {
    pintar(); lista.hidden = false; btn.setAttribute('aria-expanded', 'true'); lista.classList.remove('arriba');
    const r = btn.getBoundingClientRect();
    if (r.bottom + lista.offsetHeight + 12 > innerHeight && r.top > lista.offsetHeight) lista.classList.add('arriba');
    marcar(sel.selectedIndex);
  };
  const cerrar = () => { lista.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  const elegir = (i) => {
    if (i < 0 || i >= sel.options.length) return;
    if (sel.selectedIndex !== i) { sel.selectedIndex = i; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    pintar(); cerrar(); btn.focus();
  };
  btn.addEventListener('click', () => (lista.hidden ? abrir() : cerrar()));
  lista.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) elegir(Number(li.dataset.i)); });
  lista.addEventListener('pointermove', (e) => { const li = e.target.closest('li'); if (li) marcar(Number(li.dataset.i)); });
  btn.addEventListener('keydown', (e) => {
    const n = sel.options.length;
    if (lista.hidden) { if (['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); abrir(); } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); marcar(Math.min(n - 1, activo + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); marcar(Math.max(0, activo - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); marcar(0); }
    else if (e.key === 'End') { e.preventDefault(); marcar(n - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); elegir(activo); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(); }
    else if (e.key === 'Tab') cerrar();
  });
  document.addEventListener('pointerdown', (e) => { if (!caja.contains(e.target)) cerrar(); });
  // se mantiene al día cuando el programa cambia el valor o las opciones
  const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(sel, 'value', { get() { return d.get.call(sel); }, set(v) { d.set.call(sel, v); pintar(); } });
  new MutationObserver(pintar).observe(sel, { childList: true });
  pintar();
}

/* ---------- ciclo ---------- */
const sondearYa = () => sondear();
// Al abrir la página (por ejemplo con el QR de la pantalla), si el timbre no tiene hora, o la tiene corrida y no la sacó de internet, toma la hora del celular sola.
let horaAuto = -1e9;
function autoHora(e) {
  if (!e || performance.now() - horaAuto < 60000) return;
  const corrida = e.horaOk && e.ahoraMs != null && !e.horaInternet && Math.abs(Date.now() - e.ahoraMs) > 60000;
  if (e.horaOk && !corrida) return;
  horaAuto = performance.now();
  llamar('POST', '/hora', { ahoraMs: Date.now() }).then(() => { toast('Hora puesta con la de este celular'); sondearYa(); }).catch(() => {});
}
let timer = 0;
async function sondear() {
  clearTimeout(timer);
  try {
    estado = await llamar('GET', '/estado');
    fallos = 0;
    $('#offline').hidden = true;
    renderInicio(); renderAjustesEstado(); renderDiag(); autoHora(estado);
  } catch (e) {
    if (!token) return;
    if (++fallos >= 3) { $('#offline').hidden = false; mostrarSinConexion(); }
  }
  timer = setTimeout(sondear, SIM ? 400 : 1000);
}

/* ---------- AJUSTES: seguridad, bitácora y diagnóstico ---------- */
const dosCifras = (n) => p2(n);
function tiempoLargo(seg) {
  if (seg < 60) return seg + ' s';
  const m = Math.floor(seg / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ${dosCifras(m % 60)} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}
function renderDiag() {
  const e = estado, d = e && e.diag;
  if (!e) return;
  $('#dg-version').textContent = e.version;
  if (!d) return;
  $('#dg-uptime').textContent = tiempoLargo(d.uptimeSeg);
  $('#dg-reinicios').textContent = d.reinicios;
  $('#dg-ultimo').textContent = d.ultimoReinicio;
  $('#dg-mem').textContent = Math.round(d.heapLibre / 1024) + ' KB';
  $('#dg-senal').textContent = e.wifi.modo === 'red' && d.rssi ? `${nivelSenal(d.rssi).replace('Señal ', '')} (${d.rssi} dBm)` : 'Sin red';
}

$('#btn-salir').addEventListener('click', () => { guardarToken(''); alCaerSesion(); });

$('#btn-pin').addEventListener('click', () => {
  $('#pn-actual').value = ''; $('#pn-nuevo').value = ''; $('#pn-error').textContent = '';
  $('#dlg-pin').showModal(); $('#pn-actual').focus();
});
$$('#dlg-pin input').forEach((i) => i.addEventListener('input', () => { i.value = i.value.replace(/\D/g, '').slice(0, 4); }));
$('#dlg-pin form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const actual = $('#pn-actual').value, nuevo = $('#pn-nuevo').value;
  if (!/^\d{4}$/.test(actual) || !/^\d{4}$/.test(nuevo)) { $('#pn-error').textContent = 'El PIN son 4 números.'; return; }
  try {
    const r = await llamar('POST', '/pin', { actual, nuevo });
    guardarToken(r.token);
    $('#dlg-pin').close(); toast('PIN cambiado');
  } catch (e) { if (!e.cancelado) $('#pn-error').textContent = e.message; }
});

async function cargarEventos() {
  const ul = $('#dg-eventos');
  try {
    const r = await llamar('GET', '/eventos');
    if (!r.eventos.length) { ul.innerHTML = '<li class="vacio">Todavía no hay nada para mostrar.</li>'; return; }
    ul.replaceChildren(...r.eventos.map((e) => {
      const li = document.createElement('li'); li.className = e.n;
      const cuando = e.ms ? new Date(e.ms).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'hace ' + tiempoLargo(e.haceSeg);
      const hora = document.createElement('span'); hora.className = 'cuando'; hora.textContent = cuando;
      const tx = document.createElement('span'); tx.textContent = e.t;
      const et = document.createElement('b'); et.className = 'nivel'; et.textContent = e.n === 'error' ? 'Error' : e.n === 'aviso' ? 'Aviso' : 'Info';
      li.append(et, hora, tx); return li;
    }));
  } catch (e) { ul.innerHTML = '<li class="vacio">No se pudieron leer los eventos.</li>'; }
}
$('#btn-diag').addEventListener('click', () => { renderDiag(); $('#dg-eventos').innerHTML = '<li class="vacio">Cargando…</li>'; cargarEventos(); $('#dlg-diag').showModal(); });

/* ---------- pantalla de PIN ---------- */
let pinTxt = '', pinOcupado = false, pinTimer = 0, pinHasta = 0;
const pinMsg = (t) => { $('#pin-msg').textContent = t; };
function pintarPin() {
  $$('#pin-puntos i').forEach((p, i) => p.classList.toggle('lleno', i < pinTxt.length));
  $('#pin-puntos').setAttribute('aria-label', `${pinTxt.length} de 4 dígitos`);
}
function bloquearPin(seg) {
  clearInterval(pinTimer);
  pinHasta = performance.now() + seg * 1000;
  $$('#pin-teclado button').forEach((b) => { b.disabled = true; });
  const tic = () => {
    const f = Math.ceil((pinHasta - performance.now()) / 1000);
    if (f <= 0) { clearInterval(pinTimer); pinTimer = 0; $$('#pin-teclado button').forEach((b) => { b.disabled = false; }); pinMsg(''); return; }
    pinMsg(`Demasiados intentos. Esperá ${f} s`);
  };
  tic(); if (performance.now() < pinHasta) pinTimer = setInterval(tic, 250);
}
async function pinTecla(k) {
  if (pinOcupado || pinTimer) return;
  if (k === 'borrar') { pinTxt = pinTxt.slice(0, -1); pintarPin(); return; }
  if (pinTxt.length >= 4) return;
  pinTxt += k; pintarPin(); pinMsg('');
  if (pinTxt.length < 4) return;
  pinOcupado = true;
  try {
    const r = await llamar('POST', '/login', { pin: pinTxt });
    guardarToken(r.token); pinTxt = ''; pintarPin(); $('#pin').hidden = true; entrar();
  } catch (e) {
    const caja = $('.pin-caja'); pinTxt = ''; pintarPin();
    if (e.status === 401 || e.status === 429) {
      const d = e.data || {};
      if (e.status === 429) bloquearPin(d.esperaSeg || 30);
      else if (d.restantes > 0) pinMsg(`PIN incorrecto. Te quedan ${d.restantes} intento${d.restantes === 1 ? '' : 's'}`);
      else { pinMsg('PIN incorrecto'); infoPin(); }
      caja.classList.remove('sacude'); void caja.offsetWidth; caja.classList.add('sacude');
      if (navigator.vibrate) navigator.vibrate(120);
    } else pinMsg(e.message || 'No se pudo comprobar el PIN');
  }
  pinOcupado = false;
}
$('#pin-teclado').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) pinTecla(b.dataset.k); });
addEventListener('keydown', (ev) => {
  if ($('#pin').hidden || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (/^\d$/.test(ev.key)) { ev.preventDefault(); pinTecla(ev.key); } else if (ev.key === 'Backspace') { ev.preventDefault(); pinTecla('borrar'); }
});
// consulta /info (pública) para saber si el login está bloqueado
async function infoPin() {
  try { const i = await llamar('GET', '/info'); if (i.bloqueadoSeg > 0) bloquearPin(i.bloqueadoSeg); } catch (e) { pinMsg('Sin conexión con el timbre. Revisá la Wi-Fi.'); }
}
function pedirPin() {
  clearTimeout(timer); timer = 0; estado = null;
  $$('dialog[open]').forEach((d) => d.close());
  $('#app').hidden = true; $('#pin').hidden = false;
  pinTxt = ''; pintarPin(); pinMsg(''); fallos = 0;
  infoPin();
  const b = $('#pin-teclado button[data-k="5"]'); if (b && !b.disabled) b.focus({ preventScroll: true });
}
alCaerSesion = pedirPin;

async function entrar() {
  $('#app').hidden = false;
  try { await Promise.all([cargarAjustes(), cargarHorarios(), cargarRemoto()]); } catch (e) { /* se reintenta con el sondeo */ }
  if (token) sondear();
}

(function iniciar() {
  $$('select').forEach(neoSelect);
  renderDiasVista();
  const hoy = (new Date().getDay() + 6) % 7;
  diaVista = hoy;
  mostrar(['inicio', 'horarios', 'calendario', 'ajustes'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'inicio');
  if (token) entrar(); else pedirPin();
})();
