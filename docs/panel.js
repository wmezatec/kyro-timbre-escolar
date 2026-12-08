'use strict';
/* Panel remoto de Kyro Timbre. Habla solo con tu aplicación web de Google (google/Codigo.gs).
   La contraseña nunca está en el repositorio: se guarda en el aparato solo si se marca "Recordarme en este dispositivo" (localStorage);
   si no, solo mientras la pestaña está abierta (sessionStorage). */
const $ = s => document.querySelector(s);
const esc = v => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = n => `<svg class="ic${['campana', 'alerta', 'lista', 'mail', 'calendario'].includes(n) ? ' col' : ''}" aria-hidden="true"><use href="#i-${n}"/></svg>`;      // los íconos con relleno amarillo llevan contorno negro, también sobre botones verdes o rojos
const DIAS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
let datos = null, clave = localStorage.getItem('kyroClave') || sessionStorage.getItem('kyroClave') || '', url = window.KYRO_URL || localStorage.getItem('kyroUrl') || '';
const borrador = {};
function guardarClave(recordar) { localStorage.removeItem('kyroClave'); sessionStorage.removeItem('kyroClave'); (recordar ? localStorage : sessionStorage).setItem('kyroClave', clave); }
function olvidarClave() { localStorage.removeItem('kyroClave'); sessionStorage.removeItem('kyroClave'); }                       // horarios en edición, por timbre

function avisar(txt, mal) { const a = $('#aviso'); a.textContent = txt; a.className = 'ver' + (mal ? ' mal' : ''); clearTimeout(avisar.t); avisar.t = setTimeout(() => { a.className = ''; }, 4500); }
async function llamar(cuerpo) {
  const r = await fetch(url, { method: 'POST', body: JSON.stringify(Object.assign({ clave: clave }, cuerpo)) });   // texto plano: sin preflight de CORS
  const j = await r.json(); return j;
}
function hace(ms) {
  if (!ms) return 'nunca'; const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'recién'; if (m < 60) return 'hace ' + m + ' min'; if (m < 2880) return 'hace ' + Math.round(m / 60) + ' h'; return 'hace ' + Math.round(m / 1440) + ' días';
}
function fechaHora(ms) { return ms ? new Date(ms).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''; }
function duracion(seg) { seg = Number(seg) || 0; const d = Math.floor(seg / 86400), h = Math.floor(seg % 86400 / 3600), m = Math.floor(seg % 3600 / 60); return (d ? d + ' d ' : '') + (h ? h + ' h ' : '') + m + ' min'; }
function luz(t) { const m = (Date.now() - t.ultimoMs) / 60000; return !t.ultimoMs ? 'rojo' : m < 40 ? 'verde' : m < 70 ? 'amar' : 'rojo'; }
function calidad(rssi) {                       // dBm -> {n: barras 0-4, txt, cls}
  if (!rssi) return { n: 0, txt: 'Sin dato', cls: '' };
  if (rssi >= -55) return { n: 4, txt: 'Excelente', cls: 'ok' };
  if (rssi >= -65) return { n: 3, txt: 'Buena', cls: 'ok' };
  if (rssi >= -75) return { n: 2, txt: 'Regular', cls: 'med' };
  if (rssi >= -85) return { n: 1, txt: 'Débil', cls: 'mal' };
  return { n: 1, txt: 'Muy débil', cls: 'mal' };
}
function barras(n) { return '<svg class="barras" viewBox="0 0 22 18" aria-hidden="true">' + [0, 1, 2, 3].map(i => `<rect x="${i * 6}" y="${15 - i * 4.5}" width="4" height="${3 + i * 4.5}" rx="1.5" class="${i < n ? 'on' : ''}"/>`).join('') + '</svg>'; }
function textoLuz(t) { const l = luz(t); return l === 'verde' ? 'Conectado' : l === 'amar' ? 'Tarda en reportar' : 'Sin conexión'; }

/* ---------- entrada ---------- */
function mostrarEntrada(err) {
  $('#app').hidden = true; $('#entrada').hidden = false; $('#lblUrl').hidden = !!window.KYRO_URL; $('#errEntrada').textContent = err || '';
  $('#url').value = url; $('#clave').value = ''; $('#recordar').checked = !!localStorage.getItem('kyroRecordar'); $('#clave').focus();
}
$('#formEntrada').addEventListener('submit', async e => {
  e.preventDefault();
  if (!window.KYRO_URL) url = $('#url').value.trim(); clave = $('#clave').value;
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return ($('#errEntrada').textContent = 'La dirección debe ser la de la aplicación web de Google (termina en /exec)');
  $('#errEntrada').textContent = 'Entrando…';
  try {
    const j = await llamar({ accion: 'estado' });
    if (!j.ok) { clave = ''; return ($('#errEntrada').textContent = j.error || 'No se pudo entrar'); }
    const rec = $('#recordar').checked; guardarClave(rec); if (rec) localStorage.setItem('kyroRecordar', '1'); else localStorage.removeItem('kyroRecordar');
    if (!window.KYRO_URL) localStorage.setItem('kyroUrl', url);
    datos = j; datos._local = Date.now(); $('#entrada').hidden = true; $('#app').hidden = false; dibujar();
  } catch (x) { $('#errEntrada').textContent = 'No hay conexión con Google o la dirección no es correcta'; }
});
document.querySelectorAll('.btnSalir').forEach(b => b.onclick = () => { olvidarClave(); clave = ''; datos = null; mostrarEntrada(); });
document.querySelectorAll('.btnRefrescar').forEach(b => b.onclick = () => refrescar(true));
document.querySelectorAll('.tab').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => { if (x === b) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
  window.scrollTo(0, 0);
  ['timbres', 'eventos', 'ordenes', 'ajustes'].forEach(p => { $('#p-' + p).hidden = p !== b.dataset.p; });
});

async function refrescar(manual) {
  if (!clave || !url) return;
  if (!manual && editando()) return;                  // no pisar lo que se está escribiendo
  try {
    const j = await llamar({ accion: 'estado' });
    if (!j.ok) { if (j.bloqueado || /Contraseña/.test(j.error || '')) { olvidarClave(); clave = ''; return mostrarEntrada(j.error); } throw new Error(j.error); }
    datos = j; datos._local = Date.now(); dibujar(); if (manual) avisar('Actualizado');
  } catch (x) { avisoDatos('Sin conexión con Google'); if (manual) avisar('No se pudo actualizar', true); }
}
function editando() {
  const a = document.activeElement;
  return !!document.querySelector('#p-timbres details[open]') || (a && /INPUT|SELECT/.test(a.tagName) && !$('#app').hidden && a.closest('main'));
}
setInterval(() => refrescar(false), 60000);
setInterval(() => { if (datos && datos.ordenes && datos.ordenes.some(ordenViva)) refrescar(false); }, 10000);   // con órdenes en camino se mira más seguido
setInterval(() => tickCuentas(), 1000);

/* ---------- cuenta regresiva de las órdenes ---------- */
// El timbre mira órdenes cada 5 min, así que la próxima consulta cae unos 5 min después de su último contacto: eso da una cuenta aproximada.
const CICLO_MS = 5 * 60000;
// una orden "enviada" que no contestó en 3 min no se muestra como en camino (el script la da por perdida a los 15 min)
function ordenViva(o) { if (o.estado === 'pendiente') return true; if (o.estado !== 'enviada') return false; const ahora = datos.ahoraMs + (Date.now() - datos._local); return o.cerradaMs && ahora - Number(o.cerradaMs) < 3 * 60000; }
function enCamino(id) { return datos.ordenes.filter(o => o.timbre === id && ordenViva(o)); }
function textoCuenta(t) {
  const lista = enCamino(t.id); if (!lista.length) return '';
  if (lista.every(o => o.estado === 'enviada')) return 'El timbre ya la recibió: la está cumpliendo…';
  const ahora = datos.ahoraMs + (Date.now() - datos._local), resta = t.ultimoMs + CICLO_MS - ahora;
  if (ahora - t.ultimoMs > 12 * 60000) return 'El timbre no está conectado: la orden espera hasta que vuelva';
  if (resta > 0) { const m = Math.floor(resta / 60000), sg = Math.floor(resta % 60000 / 1000); return 'Llega al timbre en aprox. ' + m + ':' + String(sg).padStart(2, '0'); }
  return 'Debería llegar de un momento a otro…';
}
function tickCuentas() {
  if (!datos || !datos.timbres) return;
  document.querySelectorAll('[data-cuenta]').forEach(e => { const t = datos.timbres.find(x => x.id === e.dataset.cuenta); e.textContent = t ? textoCuenta(t) : ''; });
}

/* ---------- pantallas ---------- */
function avisoDatos(t) { document.querySelectorAll('.actualizado').forEach(e => { e.textContent = t; }); }
function dibujar() {
  avisoDatos('Datos de ' + new Date(datos.ahoraMs).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }));
  dibujarTimbres(); dibujarEventos(); dibujarOrdenes(); dibujarAjustes();
}
let vistaTimbre = null, colapsado = false;           // qué timbre se está mirando (null = la lista de tarjetas) y si su encabezado está recogido
function grillaTimbres(excluir) {
  return '<div class="grilla-timbres">' + datos.timbres.filter(t => t.id !== excluir).map(t => {
    const e = (t.datos && t.datos.estado) || {};
    return `<button type="button" class="mini" data-abrir="${esc(t.id)}"><span class="mini-cab"><span class="luz ${luz(t)}"></span><b>${esc(t.nombre)}</b></span>
      <span class="mini-info">${enCamino(t.id).length ? `<span class="mini-pie mini-cuenta" data-cuenta="${esc(t.id)}"></span>` : ''}<span class="mini-pie">${textoLuz(t)} · ${hace(t.ultimoMs)}</span><span class="mini-pie">${e.proximo ? 'Próximo ' + esc(e.proximo.hora) + ' · ' + esc(e.proximo.etiqueta) : 'v' + esc(t.version || '—')}</span></span></button>`;
  }).join('') + '</div>';
}
function dibujarTimbres() {
  const p = $('#p-timbres');
  if (!datos.timbres.length) { p.innerHTML = `<div class="tarjeta vacia">${ic('campana')}<h2>Todavía no hay timbres</h2><p>Cuando un timbre tenga cargada la conexión remota (Ajustes del timbre) aparece acá solo, a los pocos minutos.</p></div>`; irAjustes(p); return; }
  const abiertos = {}; p.querySelectorAll('article').forEach(a => { abiertos[a.dataset.id] = [...a.querySelectorAll('details')].map(d => d.open); });
  if (vistaTimbre && !datos.timbres.some(x => x.id === vistaTimbre)) vistaTimbre = null;
  p.innerHTML = (vistaTimbre ? '<button type="button" class="btn chico volver" data-volver>← Volver a los timbres</button>' : '') + datos.timbres.filter(t => t.id === vistaTimbre).map(t => {
    const e = (t.datos && t.datos.estado) || {}, d = e.diag || {}, w = e.wifi || {}, pend = enCamino(t.id).length;
    const prox = e.proximo ? e.proximo.hora + ' · ' + esc(e.proximo.etiqueta) : '—';
    return `<article class="tarjeta timbre ${colapsado ? 'colapsada' : ''}" data-id="${esc(t.id)}">
      <div class="cab" data-colapsar title="Tocá para recoger o abrir"><span class="luz ${luz(t)}" title="${textoLuz(t)}"></span><h2>${esc(t.nombre)}</h2><span class="etq">${textoLuz(t)}</span>
        ${t.silenciado ? '<span class="etq aviso">Sin avisos por mail</span>' : ''}${pend ? `<span class="etq aviso">${pend} orden${pend > 1 ? 'es' : ''} en camino</span>` : ''}</div>
      ${enCamino(t.id).length ? `<div class="cuenta-barra"><b data-cuenta="${esc(t.id)}"></b></div>` : ''}
      <p class="suave">Último contacto ${hace(t.ultimoMs)} (${fechaHora(t.ultimoMs)}) · reporta cada 30 min y mira órdenes cada 5</p>
      <div class="controles">
        <label class="seg">Hacer sonar (segundos)<input type="number" min="1" max="10" value="3" data-f="seg"></label>
        <div class="botones">
          <button class="btn verde" data-a="tocar" type="button">${ic('campana')}Hacer sonar</button>
          <button class="btn rojo" data-a="parar" type="button">${ic('stop')}Parar</button>
          <button class="btn" data-a="feriado1" type="button">${ic('calendario')}Hoy no suena</button>
          <button class="btn" data-a="feriado0" type="button">${ic('campana')}Hoy suena normal</button>
          <button class="btn rojo" data-a="emergencia" type="button">${ic('alerta')}Emergencia</button>
          <button class="btn" data-a="emergenciaStop" type="button">${ic('stop')}Detener emergencia</button>
        </div>
      </div>
      <div class="dato">
        <div><small>${ic('chip')}Versión</small><b>${esc(t.version || e.version || '—')}</b></div>
        <div><small>${ic('reloj')}Próximo timbre</small><b>${prox}</b></div>
        <div><small>${ic('wifi')}Red Wi-Fi${luz(t) === 'rojo' ? ' (última conocida)' : ''}</small><b>${esc(w.ssid || '—')}</b>
          <span class="sub">${!w.modo ? '' : w.modo === 'red' ? '<i class="punto ok"></i>Conectado a internet' : '<i class="punto mal"></i>Sin Wi-Fi: usa su red propia'}${w.ip ? ' · ' + esc(w.ip) : ''}</span></div>
        <div class="senal ${calidad(w.modo === 'red' ? d.rssi : 0).cls}"><small>${ic('wifi')}Señal${luz(t) === 'rojo' ? ' (última conocida)' : ''}</small>
          <b>${w.modo === 'red' && d.rssi ? barras(calidad(d.rssi).n) + calidad(d.rssi).txt : '—'}</b><span class="sub">${w.modo === 'red' && d.rssi ? d.rssi + ' dBm' : ''}</span></div>
        <div><small>${ic('power')}Encendido hace</small><b>${d.uptimeSeg !== undefined ? duracion(d.uptimeSeg) : '—'}</b></div>
        <div><small>${ic('reinicio')}Reinicios · último motivo</small><b>${d.reinicios !== undefined ? d.reinicios + ' · ' + esc(d.ultimoReinicio) : '—'}</b></div>
        <div><small>${ic('reloj')}Reloj (DS3231) · hora</small><b>${e.rtc === undefined ? '—' : (e.rtc ? 'Sí' : 'NO responde') + ' · ' + (e.horaOk ? 'ok' : 'SIN HORA')}</b></div>
        <div><small>${ic('memoria')}Memoria: bloque libre / mínimo</small><b>${d.heapBloque ? Math.round(d.heapBloque / 1024) + ' KB / ' + Math.round(d.heapMinimo / 1024) + ' KB' : '—'}</b></div>
        <div><small>${ic('calendario')}Hoy</small><b>${e.feriadoHoy ? esc(e.feriadoHoy.motivo) + (e.feriadoHoy.silencio ? ' (silencio)' : '') : e.silencio ? 'Silencio' : 'Día normal'}</b></div>
        <div><small>${ic('llave')}PIN del timbre</small><b><span class="pin" data-pin="${esc(t.pin)}">${t.pin ? '••••' : '—'}</span> ${t.pin ? '<button class="btn chico" data-a="verpin" type="button">ver</button>' : ''}</b></div>
      </div>
      <details><summary>Horarios de los timbres</summary><div data-z="horarios"></div></details>
      <details><summary>Calendario y feriados</summary><div data-z="calendario">${Cal.html(t)}</div></details>
      <details><summary>Duración y ajustes</summary>${formAjustes(t)}</details>
      <details><summary>Mantenimiento: PIN, Wi-Fi, firmware, hora</summary>
        <h3>Cambiar el PIN del timbre</h3>
        <div class="fila"><label>PIN nuevo (4 números)<input data-f="pinNuevo" inputmode="numeric" maxlength="4" pattern="\\d{4}" autocomplete="off"></label><button class="btn" data-a="pin" type="button">Cambiar PIN</button></div>
        <h3>Cambiar la Wi-Fi</h3>
        <p class="linea"><b>Ahora:</b> ${esc(w.ssid || '—')}</p>
        <p class="suave">Escribí el nombre exacto de la red (desde acá no se puede buscar la lista). Ojo: si los datos están mal, el timbre queda sin internet y habrá que ir hasta él.</p>
        <div class="fila"><label>Nombre de la red<input data-f="ssid" maxlength="32" autocomplete="off"></label>
          <label>Contraseña<span class="clave-caja"><input data-f="wclave" type="password" maxlength="63" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" class="ojo" data-a="ojo" aria-label="Mostrar contraseña">${ic('ojo-no')}</button></span></label>
          <button class="btn" data-a="wifi" type="button">Cambiar Wi-Fi</button></div>
        <h3>Firmware</h3>
        <p class="linea">Versión instalada: <b>${esc(t.version || e.version || '—')}</b></p>
        <div class="fila"><button class="btn" data-a="buscar" type="button">${ic('refresh')}Buscar actualización</button></div>
        <div class="fila"><label>Instalar la versión (vacío = la última publicada)<input data-f="ver" placeholder="0.3.0" autocomplete="off"></label><button class="btn amar" data-a="firmware" type="button">Instalar</button></div>
        <p class="suave">"Buscar actualización" deja el resultado en la pestaña Órdenes. Subir un archivo .bin a mano solo se puede desde la página del timbre.</p>
        <h3>Otros</h3>
        <div class="fila"><button class="btn" data-a="hora" type="button">Poner la hora de este aparato</button><button class="btn" data-a="reiniciar" type="button">${ic('reinicio')}Reiniciar el timbre</button></div>
      </details>
      <details><summary>Nombre y avisos de este timbre</summary>
        <div class="fila"><label>Nombre<input data-f="nombre" value="${esc(t.nombre)}" maxlength="24"></label><button class="btn" data-a="nombre" type="button">Cambiar nombre</button></div>
        <div class="fila"><label class="casilla"><input type="checkbox" data-f="silenciado" ${t.silenciado ? 'checked' : ''}> No mandar mails de este timbre</label><button class="btn" data-a="silencio" type="button">Guardar</button>
        <button class="btn rojo" data-a="borrar" type="button">Quitar del panel</button></div>
      </details>
    </article>`;
  }).join('') + (vistaTimbre ? (colapsado ? grillaTimbres(vistaTimbre) : '') : grillaTimbres());
  p.querySelectorAll('[data-abrir]').forEach(b => b.onclick = () => { vistaTimbre = b.dataset.abrir; colapsado = false; dibujarTimbres(); window.scrollTo(0, 0); });
  const vb = p.querySelector('[data-volver]'); if (vb) vb.onclick = () => { vistaTimbre = null; colapsado = false; dibujarTimbres(); window.scrollTo(0, 0); };
  const cb = p.querySelector('[data-colapsar]'); if (cb) cb.onclick = () => { colapsado = !colapsado; dibujarTimbres(); };
  p.querySelectorAll('details').forEach(det => det.addEventListener('toggle', () => {
    if (!det.open) return; const art = det.closest('article');
    if (det.querySelector('[data-z=horarios]')) abrirHorarios(art);
    if (det.querySelector('[data-z=calendario]')) Cal.iniciar(art, datos.timbres.find(x => x.id === art.dataset.id));
  }));
  p.querySelectorAll('button[data-a]').forEach(b => b.onclick = () => accion(b));
  p.querySelectorAll('article').forEach(a => { const o = abiertos[a.dataset.id]; if (o) a.querySelectorAll('details').forEach((d, i) => { if (o[i]) d.open = true; }); });
  tickCuentas();
}
function irAjustes(p) { const b = p.querySelector('[data-ir]'); if (b) b.onclick = () => document.querySelector('.pestanas [data-p=ajustes]').click(); }
const DURACIONES = [3, 5, 8, 10, 15, 20, 30], EMERGENCIAS = [180, 300, 600, 900, 1200, 1500, 1800, 2100];
function opciones(lista, actual, txt) { const l = lista.includes(actual) ? lista : lista.concat(actual).sort((a, b) => a - b); return l.map(v => `<option value="${v}" ${v === actual ? 'selected' : ''}>${txt(v)}</option>`).join(''); }
function formAjustes(t) {
  const a = (t.datos && t.datos.ajustes) || null;
  if (!a) return '<p class="suave">Todavía no llegó el primer reporte completo de este timbre.</p>';
  return `<div class="fila"><label>El timbre suena durante<select data-f="dur">${opciones(DURACIONES, a.duracionSeg, v => v + ' segundos')}</select></label>
    <label>La emergencia suena durante<select data-f="eme">${opciones(EMERGENCIAS, a.emergenciaSeg, v => (v / 60) + ' minutos')}</select></label></div>
    <div class="fila"><label class="casilla"><input type="checkbox" data-f="auto" ${a.autoActualizar ? 'checked' : ''}> Actualizar solo de madrugada</label>
    <button class="btn verde" data-a="ajustes" type="button">${ic('guardar')}Guardar en el timbre</button></div>`;
}

/* ---------- editor de horarios ---------- */
function abrirHorarios(art) {
  const id = art.dataset.id, t = datos.timbres.find(x => x.id === id), z = art.querySelector('[data-z=horarios]');
  if (!borrador[id]) borrador[id] = JSON.parse(JSON.stringify((t.datos && t.datos.horarios) || null));
  dibujarHorarios(art, z, id);
}
function dibujarHorarios(art, z, id) {
  const h = borrador[id];
  if (!h) { z.innerHTML = '<p class="suave">Todavía no llegó el primer reporte completo de este timbre.</p>'; return; }
  z.innerHTML = `<div class="fila"><span class="suave">Plantillas (reemplazan todos los horarios):</span></div><div class="sugerencias">${PLANTILLAS.lista.map(pl => `<button type="button" class="pil" data-plantilla="${pl.id}" title="${esc(pl.detalle)}">${esc(pl.nombre)}</button>`).join('')}</div>
    <datalist id="sug-et">${['Entrada', 'Recreo', 'Fin de recreo', 'Almuerzo', 'Salida', 'Aviso'].map(x => `<option value="${x}">`).join('')}</datalist>` + h.map((x, i) => `<div class="hor" data-i="${i}">
      <input type="time" value="${esc(x.hora)}" data-h="hora" required><input value="${esc(x.etiqueta)}" maxlength="24" data-h="etiqueta" list="sug-et" placeholder="Nombre">
      <label class="casilla"><input type="checkbox" data-h="activo" ${x.activo ? 'checked' : ''}> activo</label>
      <div class="dias">${DIAS.map((l, k) => `<button type="button" data-dia="${k + 1}" class="${x.dias.includes(k + 1) ? 'on' : ''}" aria-pressed="${x.dias.includes(k + 1)}">${l}</button>`).join('')}
      <button type="button" class="btn chico rojo" data-quitar style="width:auto;margin-left:auto;color:#fff">Borrar</button></div></div>`).join('') +
    `<div class="fila"><button class="btn" data-nuevo type="button">${ic('mas')}Agregar horario</button><button class="btn verde" data-guardarh type="button">${ic('guardar')}Guardar en el timbre</button></div>` +
    '<p class="suave">Los cambios llegan al timbre en 5 minutos como máximo.</p>';
  z.querySelectorAll('.hor').forEach(f => {
    const i = Number(f.dataset.i);
    f.querySelectorAll('[data-h]').forEach(inp => inp.onchange = inp.oninput = () => { h[i][inp.dataset.h] = inp.type === 'checkbox' ? inp.checked : inp.value; });
    f.querySelectorAll('[data-dia]').forEach(b => b.onclick = () => { const d = Number(b.dataset.dia), k = h[i].dias.indexOf(d); if (k >= 0) h[i].dias.splice(k, 1); else h[i].dias.push(d); h[i].dias.sort(); b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on')); });
    f.querySelector('[data-quitar]').onclick = () => { h.splice(i, 1); dibujarHorarios(art, z, id); };
  });
  z.querySelectorAll('[data-plantilla]').forEach(b => b.onclick = () => { if (confirm('¿Reemplazar todos los horarios por la plantilla "' + b.textContent + '"? Después se pueden ajustar uno por uno.')) { borrador[id] = PLANTILLAS.armar(b.dataset.plantilla); dibujarHorarios(art, z, id); } });
  z.querySelector('[data-nuevo]').onclick = () => { h.push({ id: '', hora: '08:00', etiqueta: 'Timbre', activo: true, dias: [1, 2, 3, 4, 5] }); dibujarHorarios(art, z, id); };
  z.querySelector('[data-guardarh]').onclick = async () => {
    for (const x of h) { if (!/^\d\d:\d\d$/.test(x.hora)) return avisar('Hay una hora vacía o inválida', true); if (!x.etiqueta.trim()) return avisar('Todos los horarios necesitan un nombre', true); if (!x.dias.length) return avisar('Elegí al menos un día en cada horario', true); }
    if (await orden(id, 'PUT', '/horarios', h.map(x => ({ id: x.id, hora: x.hora, etiqueta: x.etiqueta.trim(), activo: !!x.activo, dias: x.dias })))) delete borrador[id];
  };
}

/* ---------- acciones ---------- */
async function orden(timbre, metodo, ruta, cuerpo) {
  try {
    const j = await llamar({ accion: 'orden', timbre: timbre, metodo: metodo, ruta: ruta, cuerpo: cuerpo });
    if (!j.ok) { avisar(j.error || 'No se pudo cargar la orden', true); return false; }
    avisar('Orden cargada: el timbre la recibe en 5 min como máximo'); refrescar(true); return true;
  } catch (x) { avisar('No hay conexión con Google', true); return false; }
}
async function accion(b) {
  const art = b.closest('article'), id = art.dataset.id, f = n => art.querySelector('[data-f=' + n + ']'), a = b.dataset.a;
  const nombre = (datos.timbres.find(x => x.id === id) || {}).nombre;
  switch (a) {
    case 'verpin': { const s = b.previousElementSibling || art.querySelector('.pin'); const sp = art.querySelector('.pin'); sp.textContent = sp.textContent === '••••' ? sp.dataset.pin : '••••'; b.textContent = sp.textContent === '••••' ? 'ver' : 'ocultar'; return; }
    case 'tocar': { const s = Number(f('seg').value); if (!(s >= 1 && s <= 10)) return avisar('Entre 1 y 10 segundos', true); if (!confirm('¿Hacer sonar el buzzer de "' + nombre + '" durante ' + s + ' s? (es una prueba: el timbre de la pared no suena)')) return; return orden(id, 'POST', '/tocar', { seg: s }); }
    case 'parar': return orden(id, 'POST', '/parar', {});
    case 'emergencia': if (!confirm('¿Activar la EMERGENCIA en "' + nombre + '"?\n\nOjo: la orden tarda hasta 5 minutos en llegar. Para una emergencia real, usá el botón del aparato.')) return; return orden(id, 'POST', '/emergencia', { accion: 'start' });
    case 'emergenciaStop': return orden(id, 'POST', '/emergencia', { accion: 'stop' });
    case 'buscar': return orden(id, 'POST', '/actualizacion/buscar', {});
    case 'ojo': { const i = b.parentElement.querySelector('input'), ver = i.type === 'password'; i.type = ver ? 'text' : 'password'; b.innerHTML = ic(ver ? 'ojo' : 'ojo-no'); b.setAttribute('aria-label', ver ? 'Ocultar contraseña' : 'Mostrar contraseña'); return; }
    case 'ajustes': { const d = Number(f('dur').value), e = Number(f('eme').value); if (!(d >= 1 && d <= 60) || !(e >= 180 && e <= 2100)) return avisar('Valores fuera de rango', true); return orden(id, 'PUT', '/ajustes', { duracionSeg: d, emergenciaSeg: e, autoActualizar: f('auto').checked }); }
    case 'pin': { const n = f('pinNuevo').value; if (!/^\d{4}$/.test(n)) return avisar('El PIN son 4 números', true); if (!confirm('¿Cambiar el PIN de "' + nombre + '"? El anterior deja de servir.')) return; return orden(id, 'POST', '/pin', { nuevo: n }); }
    case 'wifi': { const s = f('ssid').value.trim(); if (!s) return avisar('Falta el nombre de la red', true); if (!confirm('¿Cambiar la Wi-Fi de "' + nombre + '" a "' + s + '"? Si está mal, el timbre queda sin internet.')) return; return orden(id, 'POST', '/wifi', { ssid: s, clave: f('wclave').value }); }
    case 'firmware': { const v = f('ver').value.trim().replace(/^v/i, ''); if (v && !/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(v)) return avisar('La versión se escribe así: 0.3.0', true); if (!confirm('¿Instalar ' + (v ? 'la versión ' + v : 'la última versión') + ' en "' + nombre + '"?')) return; return orden(id, 'POST', '/actualizacion/instalar', v ? { version: v } : {}); }
    case 'hora': return orden(id, 'POST', '/hora', { ahoraMs: Date.now() });
    case 'reiniciar': if (!confirm('¿Reiniciar "' + nombre + '"?')) return; return orden(id, 'POST', '/reiniciar', {});
    case 'feriado1': if (!confirm('¿Que hoy NO suene el timbre de "' + nombre + '"?')) return; return orden(id, 'POST', '/feriado', { activo: true });
    case 'feriado0': return orden(id, 'POST', '/feriado', { activo: false });
    case 'nombre': { const n = f('nombre').value.trim(); if ([...n].length > 24) return avisar('El nombre va hasta 24 letras', true); return orden(id, 'PUT', '/nombre', { nombre: n }); }
    case 'silencio': return guardar({ accion: 'timbre', id: id, silenciado: f('silenciado').checked }, 'Guardado');
    case 'borrar': if (!confirm('¿Quitar "' + nombre + '" del panel? Si sigue reportando, vuelve a aparecer.')) return; return guardar({ accion: 'timbre', id: id, borrar: true }, 'Quitado');
  }
}
async function guardar(cuerpo, ok) {
  try { const j = await llamar(cuerpo); if (!j.ok) return avisar(j.error || 'No se pudo guardar', true); avisar(ok); refrescar(true); } catch (x) { avisar('No hay conexión con Google', true); }
}

function dibujarEventos() {
  const nom = id => (datos.timbres.find(t => t.id === id) || {}).nombre || id || '—';
  $('#p-eventos').innerHTML = `<div class="tarjeta"><h2>${ic('alerta')}Errores y eventos</h2>` + (datos.eventos.length ? '<table><tr><th>Cuándo</th><th>Timbre</th><th></th><th>Qué pasó</th></tr>' +
    datos.eventos.map(e => `<tr><td>${fechaHora(e.fechaMs)}</td><td>${esc(nom(e.timbre))}</td><td><span class="etq ${esc(e.nivel)}">${esc(e.nivel)}</span></td><td>${esc(e.texto)}</td></tr>`).join('') + '</table>' : '<p>Sin eventos todavía.</p>') + '</div>';
}
function dibujarOrdenes() {
  const nom = id => (datos.timbres.find(t => t.id === id) || {}).nombre || id;
  const estado = { pendiente: 'Esperando al timbre', enviada: 'Entregada, falta el resultado', hecha: 'Hecha', error: 'Falló', cancelada: 'Cancelada', perdida: 'Sin respuesta' };
  $('#p-ordenes').innerHTML = `<div class="tarjeta"><h2>${ic('lista')}Órdenes enviadas</h2>` + (datos.ordenes.length ? '<table><tr><th>Cuándo</th><th>Timbre</th><th>Orden</th><th>Estado</th><th></th></tr>' +
    datos.ordenes.map(o => `<tr><td>${fechaHora(o.creadaMs)}</td><td>${esc(nom(o.timbre))}</td><td>${esc(o.metodo)} ${esc(o.ruta)}</td><td><span class="etq ${o.estado === 'hecha' ? 'hecha' : o.estado === 'error' || o.estado === 'perdida' ? 'error' : ''}">${esc(estado[o.estado] || o.estado)}</span> <span class="suave">${esc(o.resultado)}</span></td>
      <td>${o.estado === 'pendiente' ? `<button class="btn chico" data-cancelar="${esc(o.id)}" type="button">Cancelar</button>` : ''}</td></tr>`).join('') + '</table>' : '<p>Todavía no mandaste órdenes.</p>') + '</div>';
  document.querySelectorAll('[data-cancelar]').forEach(b => b.onclick = () => guardar({ accion: 'cancelar', id: b.dataset.cancelar }, 'Orden cancelada'));
}
function dibujarAjustes() {
  const c = datos.config, p = $('#p-ajustes');
  p.innerHTML = `<div class="tarjeta"><h2>${ic('mail')}Avisos por mail</h2>
    <p class="suave">Te llega un mail cuando un timbre deja de reportar, vuelve, o informa un error.</p>
    <div class="fila"><label class="casilla"><input type="checkbox" id="chReportes" ${c.reportes ? 'checked' : ''}> Avisos activados</label></div>
    ${c.mails.map(m => `<div class="mail"><span class="persona"><span class="inicial">${esc(m[0].toUpperCase())}</span>${esc(m)}</span><button class="btn chico" data-quitarmail="${esc(m)}" type="button">Quitar</button></div>`).join('') || '<p class="suave">No hay ningún mail cargado: no se manda nada.</p>'}
    <form id="formMail" class="fila"><label>Agregar un mail<input type="email" id="mailNuevo" required autocomplete="off"></label><button class="btn verde" type="submit">Agregar</button></form></div>
  <div class="tarjeta"><h2>${ic('llave')}Contraseña del panel</h2><form id="formClave" class="fila"><label>Contraseña nueva (8 o más)<input type="password" id="claveNueva" minlength="8" required autocomplete="new-password"></label><button class="btn" type="submit">Cambiar</button></form></div>
  <div class="tarjeta"><h2>${ic('wifi')}Conectar un timbre nuevo</h2><p>En la página del timbre, Ajustes, <b>Conexión remota</b>, cargá estos dos datos (son los mismos para todos los timbres):</p>
    <label>Dirección del script de Google<span class="copia"><input id="cpUrl" readonly value="${esc(url)}"><button class="btn chico" data-copiar="cpUrl" type="button">${ic('copiar')}Copiar</button></span></label>
    <label>Clave de los timbres<span class="copia"><input id="cpClave" type="password" readonly value="${esc(c.claveTimbres)}"><button class="btn chico" id="verClaveT" type="button">Ver</button><button class="btn chico" data-copiar="cpClave" type="button">${ic('copiar')}Copiar</button></span></label></div>`;
  $('#chReportes').onchange = e => guardar({ accion: 'config', reportes: e.target.checked }, e.target.checked ? 'Avisos activados' : 'Avisos desactivados');
  p.querySelectorAll('[data-quitarmail]').forEach(b => b.onclick = () => guardar({ accion: 'config', mails: c.mails.filter(m => m !== b.dataset.quitarmail) }, 'Mail quitado'));
  $('#formMail').onsubmit = e => { e.preventDefault(); guardar({ accion: 'config', mails: c.mails.concat($('#mailNuevo').value) }, 'Mail agregado'); };
  $('#formClave').onsubmit = async e => {
    e.preventDefault(); const n = $('#claveNueva').value;
    const j = await llamar({ accion: 'clave', nueva: n }); if (!j.ok) return avisar(j.error, true);
    clave = n; guardarClave(!!localStorage.getItem('kyroRecordar')); avisar('Contraseña cambiada'); $('#claveNueva').value = '';
  };
  $('#verClaveT').onclick = () => { const i = $('#cpClave'), ver = i.type === 'password'; i.type = ver ? 'text' : 'password'; $('#verClaveT').textContent = ver ? 'Ocultar' : 'Ver'; };
  p.querySelectorAll('[data-copiar]').forEach(b => b.onclick = async () => {
    const i = $('#' + b.dataset.copiar); try { await navigator.clipboard.writeText(i.value); avisar('Copiado'); } catch (x) { i.type = 'text'; i.select(); avisar('Seleccionado: copialo con Ctrl+C'); }
  });
}

if (clave && url) refrescar(true).then(() => { if (!datos) mostrarEntrada(); else { $('#entrada').hidden = true; $('#app').hidden = false; } }); else mostrarEntrada();
