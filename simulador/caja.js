// Caja virtual: dibuja lo que hace el núcleo (relé, luces, campana) y manda los botones físicos al núcleo.
// La página del timbre (iframe) habla con el núcleo por postMessage, igual que hablaría por red con el ESP32.
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const N = window.Nucleo;
const p2 = (n) => String(n).padStart(2, '0');
const DIAS_CORTO = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];

/* ---------- pines de la NodeMCU ESP-32S de 38 pines (nombres como en la serigrafía, USB abajo, vista de frente) ---------- */
(function pines() {
  const NS = 'http://www.w3.org/2000/svg', g = $('#pines');
  const IZQ = ['3V3', 'EN', 'VP', 'VN', 'D34', 'D35', 'D32', 'D33', 'D25', 'D26', 'D27', 'D14', 'D12', 'GND', 'D13', 'SD2', 'SD3', 'CMD', '5V'];
  const DER = ['GND', 'D23', 'D22', 'TX', 'RX', 'D21', 'GND', 'D19', 'D18', 'D5', 'D17', 'D16', 'D4', 'D0', 'D2', 'D15', 'SD1', 'SD0', 'CLK'];
  const USADOS = new Set(['D32', 'D33', 'D25', 'D26', 'D27', 'D23', 'D19', 'D18', 'D21', 'D22', 'GND', '5V', '3V3']);
  const CUIDADO = new Set(['D0', 'D2', 'D5', 'D12', 'D15', 'SD0', 'SD1', 'SD2', 'SD3', 'CMD', 'CLK']);   // pines de arranque o de la memoria flash: no se usan
  const poner = (nombre, x, y, lado) => {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', 6);
    if (!['GND', '5V', '3V3', 'EN', 'VP', 'VN'].includes(nombre)) c.id = 'pin-' + nombre;
    if (USADOS.has(nombre)) c.classList.add('usado');
    if (CUIDADO.has(nombre)) c.classList.add('cuidado');
    const t = document.createElementNS(NS, 'text');
    t.setAttribute('x', lado === 'izq' ? x + 12 : x - 12); t.setAttribute('y', y + 3.5);
    t.setAttribute('text-anchor', lado === 'izq' ? 'start' : 'end');
    if (USADOS.has(nombre)) t.classList.add('usado');
    t.textContent = nombre;
    g.append(c, t);
  };
  IZQ.forEach((n, i) => poner(n, 90, 150 + i * 20.2, 'izq'));
  DER.forEach((n, i) => poner(n, 340, 150 + i * 20.2, 'der'));
})();

/* ---------- sonido: campana eléctrica ---------- */
let ctx = null, zumbido = null;
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
// Un martillito golpea el metal unas 22 veces por segundo (trrrrring). Para cambiar el tono, cambiar las frecuencias de abajo.
function construirCampana(c, salida) {
  const g = c.createGain(); g.gain.value = 0; g.connect(salida);
  const mix = c.createGain(); mix.gain.value = 0.85;
  const env = c.createGain(); env.gain.value = 0.5;
  const lfo = c.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 22;
  const lg = c.createGain(); lg.gain.value = -0.5; lfo.connect(lg); lg.connect(env.gain);   // ataque seco y caída
  const nodos = [lfo];
  [[830, 1], [1370, 0.7], [2150, 0.5], [3100, 0.35], [4300, 0.2]].forEach(([f, v]) => {
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f;
    const m = c.createGain(); m.gain.value = v; o.connect(m); m.connect(mix); nodos.push(o);
  });
  mix.connect(env); env.connect(g);
  // buzzer interno: pitido agudo y parejo (≈ 2,7 kHz) a la vez que la campana
  const pit = c.createOscillator(); pit.type = 'square'; pit.frequency.value = 2700;
  const pg = c.createGain(); pg.gain.value = 0.1; pit.connect(pg); pg.connect(g); nodos.push(pit);
  return { g, nodos, pg };
}
const NIVEL = 0.45;
function zumbidoOn() {
  if (zumbido || !N.hw.sonido) return;
  const c = audio();
  zumbido = construirCampana(c, c.destination);
  zumbido.t0 = performance.now();
  zumbido.nodos.forEach((o) => o.start());
  zumbido.g.gain.setTargetAtTime(NIVEL, c.currentTime, 0.005);
}
function zumbidoOff() {
  if (!zumbido) return;
  const z = zumbido; zumbido = null;
  z.g.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
  setTimeout(() => z.nodos.forEach((o) => { try { o.stop(); } catch (e) { /* ya parado */ } }), 80);
}
function clic() {
  if (!N.hw.sonido) return;
  const c = audio(), b = c.createBuffer(1, 800, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / 120);
  const s = c.createBufferSource(); s.buffer = b;
  const g = c.createGain(); g.gain.value = 0.2;
  s.connect(g); g.connect(c.destination); s.start();
}
// El navegador solo deja sonar después del primer toque del usuario en la página.
['pointerdown', 'keydown'].forEach((n) => addEventListener(n, () => audio(), { capture: true }));

/* ---------- botones físicos de la tapa ---------- */
const pMan = $('#p-manual'), pEm = $('#p-emerg'), pFer = $('#p-fer');
let manualApretado = false, emergApretado = false, ferApretado = false, comboFer = false, comboT = 0, qrPin = false, qrHasta = 0, ferT0 = 0, ferLargo = false, pinFijo = false, pinHasta = 0, parpHasta = 0;

// Manual: suena mientras se mantiene apretado
const bajaManual = () => {
  if (manualApretado) return; manualApretado = true; pMan.classList.add('apretado');
  if (ferApretado) return;                             // Manual + Feriado juntos: no suena (muestra el QR)
  qrPin = false; pinFijo = false; N.fisico.manualBajar();
};
const sueltaManual = () => { if (!manualApretado) return; manualApretado = false; pMan.classList.remove('apretado'); N.fisico.manualSoltar(); };
pMan.addEventListener('pointerdown', (e) => { e.preventDefault(); bajaManual(); });
['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => pMan.addEventListener(n, sueltaManual));
pMan.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); bajaManual(); } });
pMan.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') sueltaManual(); });

(function mantenerEmergencia() {
  // Para activarla: mantener apretado 3 s (el timbre hace un pulso corto cada segundo). Para pararla: un solo toque.
  let t0 = 0, raf = 0, activo = false;
  const fin = () => {
    if (!activo) return;
    activo = false; emergApretado = false; cancelAnimationFrame(raf);
    pEm.style.setProperty('--p', 0); pEm.classList.remove('apretado');
    N.fisico.emergenciaSoltar();
  };
  const paso = () => {
    if (!activo) return;
    pEm.style.setProperty('--p', Math.min(1, (performance.now() - t0) / 3000));
    raf = requestAnimationFrame(paso);
  };
  const ini = () => {
    if (activo) return;
    activo = true; emergApretado = true; pEm.classList.add('apretado');
    const sonaba = !!(N.estado().sonando && N.estado().sonando.tipo === 'emergencia');
    qrPin = false; pinFijo = false;                   // tocar otro botón saca el QR fijo
    N.fisico.emergenciaBajar();                       // si ya estaba sonando, este toque la para
    if (!sonaba) { t0 = performance.now(); raf = requestAnimationFrame(paso); }
  };
  pEm.addEventListener('pointerdown', (e) => { e.preventDefault(); ini(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => pEm.addEventListener(n, fin));
  pEm.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); ini(); } });
  pEm.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') fin(); });
})();

// Manual y Feriado apretados juntos: la pantalla muestra el QR y queda fijo 60 s aunque los suelte (se saca antes si toca otro botón)
// Feriado mantenido 3 s: la pantalla muestra el QR y el PIN 10 s; el LED destella cada segundo y parpadea 3 s al llegar; no suena ni cambia el Feriado
pFer.addEventListener('click', () => { if (comboFer || ferLargo) { comboFer = false; ferLargo = false; return; } N.fisico.feriado(); });
pFer.addEventListener('pointerdown', () => {
  ferApretado = true; pFer.classList.add('apretado'); comboFer = false; ferLargo = false; ferT0 = performance.now(); parpHasta = 0;
  if (manualApretado) N.fisico.manualSoltar(); else qrPin = false;          // si el Manual ya estaba sonando, se corta
});
['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => pFer.addEventListener(n, () => { ferApretado = false; pFer.classList.remove('apretado'); }));

/* ---------- dibujo ---------- */
const el = {
  linea: $('#linea'),
  releLed: $('#rele-led'), palanca: $('#palanca-rele'), releTxt: $('#rele-txt-vis'), ondas: $('#ondas'), timbre: $('#g-timbre'),
  wCom: $('#w-com'), wNa: $('#w-na'), wIn: $('#w-in'), wMan: $('#w-man'), wEme: $('#w-eme'), wFer: $('#w-fer'), rtc: $('#g-rtc'), dsHora: $('#ds-hora'),
  pinRele: $('#pin-D26'), pinBuz: $('#pin-D27'), ondasInt: $('#ondas-int'), pinFer: $('#pin-D25'), pinMan: $('#pin-D32'), pinEmerg: $('#pin-D33'), pinSda: $('#pin-D21'), pinScl: $('#pin-D22'),
  sda: $('#w-sda'), scl: $('#w-scl'), horaSim: $('#hora-sim'),
};
let releAntes = false;

function dibujar() {
  const e = N.estado();
  const rele = e.rele;

  if (rele !== releAntes) { releAntes = rele; clic(); if (rele) zumbidoOn(); else zumbidoOff(); }
  if (rele && N.hw.sonido && !zumbido) zumbidoOn();
  if (zumbido && zumbido.pg && ctx) {            // emergencia: el pitido hace la señal de evacuación T3 (ISO 8201): 3 pitidos de 0,5 s, pausa de 1,5 s
    const s = N.estado().sonando, t = (performance.now() - zumbido.t0) % 4000;
    const suena = !(s && s.tipo === 'emergencia') || t < 500 || (t >= 1000 && t < 1500) || (t >= 2000 && t < 2500);
    zumbido.pg.gain.setTargetAtTime(suena ? 0.1 : 0, ctx.currentTime, 0.003);
  }

  el.releLed.classList.toggle('on', rele);
  el.palanca.classList.toggle('cerrada', rele);
  el.releTxt.textContent = rele ? 'cerrado' : 'abierto';
  el.ondas.classList.toggle('on', rele);
  el.timbre.classList.toggle('vibra', rele);
  [el.wCom, el.wNa].forEach((w) => w.classList.toggle('vivo', rele));
  el.wIn.classList.toggle('on', rele);
  el.wMan.classList.toggle('on', manualApretado);
  el.wEme.classList.toggle('on', emergApretado);
  el.pinRele.classList.toggle('alto', rele);
  el.pinBuz.classList.toggle('alto', rele);            // el buzzer de adentro suena a la vez que el timbre
  el.ondasInt.classList.toggle('on', rele);
  el.pinMan.classList.toggle('alto', manualApretado);
  el.wFer.classList.toggle('on', ferApretado);
  el.pinFer.classList.toggle('alto', ferApretado);
  const ahoraT = performance.now(), ambos = manualApretado && ferApretado;
  if (ambos) { comboFer = true; qrPin = true; qrHasta = ahoraT + 60000; }
  if (qrPin && ahoraT > qrHasta) qrPin = false;
  if (ferApretado && !ferLargo && !manualApretado && !ambos && ahoraT - ferT0 >= 3000) { ferLargo = true; pinFijo = true; pinHasta = ahoraT + 10000; parpHasta = ahoraT + 3000; }
  if (pinFijo && ahoraT > pinHasta) pinFijo = false;
  window.QRFIJO = ambos || qrPin; window.PINFIJO = pinFijo; window.PINRESTA = pinFijo ? Math.max(0, Math.round((pinHasta - ahoraT) / 1000)) : 0;
  el.pinEmerg.classList.toggle('alto', emergApretado);
  const hablando = N.hw.rtc;
  const fase = Math.floor(performance.now() / 250) % 2;
  el.pinSda.classList.toggle('alto', hablando && fase === 0);
  el.pinScl.classList.toggle('alto', hablando && fase === 1);
  el.sda.classList.toggle('on', hablando && fase === 0);
  el.scl.classList.toggle('on', hablando && fase === 1);
  el.rtc.classList.toggle('apagado', !N.hw.rtc);

  // LED de cada botón (cada uno sale de un pin del ESP32 por un transistor)
  const t = performance.now(), cuenta = N.emergenciaContando;
  const mant = ferApretado && !ferLargo && !manualApretado;
  const ledFer = mant ? (t - ferT0) % 1000 < 150 : (parpHasta && t < parpHasta) ? Math.floor(t / 250) % 2 === 0 : e.suenaHoy ? t % 2000 < 150 : !!e.silencio;   // feriado anulado: un destello cada 2 s · fijo: hoy no suena · destello al mantener · parpadea 3 s al aparecer el PIN
  const ledEm = (e.sonando && e.sonando.tipo === 'emergencia') ? Math.floor(t / 250) % 2 === 0   // parpadea sonando
              : (cuenta !== null && cuenta % 1000 < 150);                           // un destello por segundo al mantener
  const ledMan = !!(e.sonando && (e.sonando.tipo === 'timbre' || e.sonando.tipo === 'manual'));                // fijo mientras suena el timbre
  pFer.classList.toggle('led', ledFer); pEm.classList.toggle('led', ledEm); pMan.classList.toggle('led', ledMan);
  [['D23', 'w-lfer', ledFer], ['D19', 'w-lman', ledMan], ['D18', 'w-lem', ledEm]].forEach(([pin, w, on]) => {
    $('#pin-' + pin).classList.toggle('alto', on); $('#' + w).classList.toggle('on', on);
  });

  // pantalla del DS3231
  if (!N.hw.rtc) el.dsHora.textContent = 'sin conexión';
  else {
    const c = N.campos(N.simAhora());
    el.dsHora.textContent = `${p2(c.h)}:${p2(c.mi)}:${p2(c.s)}`;
  }

  // línea de estado de la tapa
  let txt, suena = false;
  if (e.update) txt = 'Actualizando… (no suena solo)';
  else if (e.sonando) { suena = true; txt = `${e.sonando.tipo === 'emergencia' ? 'EMERGENCIA' : e.sonando.etiqueta} · quedan ${Math.ceil(e.sonando.restanteMs / 1000)} s`; }
  else if (!e.horaOk) txt = 'Sin hora: no suena solo';
  else if (e.silencio) txt = 'Feriado: no suena';
  else if (e.suenaHoy) txt = 'Feriado anulado: hoy suena igual';
  else if (e.proximo) txt = `En espera · próximo ${e.proximo.hora} ${e.proximo.etiqueta}`;
  else txt = 'En espera · sin horarios activos';
  if (el.linea.textContent !== txt) el.linea.textContent = txt;
  el.linea.classList.toggle('suena', suena);

  // hora simulada
  const c = N.campos(N.simAhora());
  const th = `${DIAS_CORTO[c.dow - 1]} ${p2(c.d)}/${p2(c.mo)} ${p2(c.h)}:${p2(c.mi)}:${p2(c.s)}`;
  if (el.horaSim.textContent !== th) el.horaSim.textContent = th;
}
N.alCambiar(dibujar);
dibujar();

/* ---------- bitácora ---------- */
let bitLen = -1, bitUlt = '';
setInterval(() => {
  const b = N.bitacora, ult = b.length ? b[b.length - 1].t + b[b.length - 1].texto : '';
  if (b.length === bitLen && ult === bitUlt) return;
  bitLen = b.length; bitUlt = ult;
  const ol = $('#bitacora');
  if (!b.length) { ol.innerHTML = '<li class="vacio">Todavía nada.</li>'; return; }
  ol.replaceChildren(...b.slice().reverse().map((x) => {
    const li = document.createElement('li');
    const t = document.createElement('time'); t.textContent = x.t;
    li.append(t, document.createTextNode(x.texto));
    return li;
  }));
}, 250);

/* ---------- controles de la simulación ---------- */
$('#b-antes').addEventListener('click', () => {
  const e = N.estado();
  if (!e.proximo) { N.log('No hay un próximo timbre al que saltar'); return; }
  N.setReloj(N.simAhora() + Math.max(0, e.proximo.enSeg - 5) * 1000);
  N.log('Salté a 5 segundos antes de ' + e.proximo.hora);
});
$('#b-ir').addEventListener('click', () => {
  const v = $('#t-sim').value;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(v);
  if (!m) return;
  N.setReloj(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - N.TZMIN * 60000);
  N.log(`Fui a ${m[3]}/${m[2]} ${m[4]}:${m[5]}`);
});
(function valorInicial() {
  const c = N.campos(N.simAhora());
  $('#t-sim').value = `${c.y}-${p2(c.mo)}-${p2(c.d)}T${p2(c.h)}:${p2(c.mi)}:${p2(c.s)}`;
})();
$$('[data-vel]').forEach((b) => b.addEventListener('click', () => {
  N.setVel(Number(b.dataset.vel));
  $$('[data-vel]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
}));
$('#c-wifi').addEventListener('change', (e) => { N.hw.wifiOn = e.target.checked; if (e.target.checked) N.actualizarFeriados(); N.log(e.target.checked ? 'Volvió el Wi-Fi del colegio' : 'Se cayó el Wi-Fi del colegio: el timbre crea su red Kyro-Timbre'); });
$('#c-rtc').addEventListener('change', (e) => { N.hw.rtc = e.target.checked; N.log(e.target.checked ? 'Se conectó el DS3231' : 'Se desconectó el DS3231'); });
$('#b-luz').addEventListener('click', () => N.fisico.cortarLuz());
$('#b-reset').addEventListener('click', () => { N.reiniciarTodo(); location.reload(); });

/* ---------- celular / escritorio ---------- */
function modo(esc) {
  document.body.classList.toggle('modo-esc', esc);
  document.body.classList.toggle('modo-celu', !esc);
  $('#m-celu').setAttribute('aria-pressed', String(!esc));
  $('#m-esc').setAttribute('aria-pressed', String(esc));
}
$('#m-celu').addEventListener('click', () => modo(false));
$('#m-esc').addEventListener('click', () => modo(true));

/* ---------- la página habla con el núcleo ---------- */
const frame = $('#frame');
// Saltear la pantalla de PIN en pruebas: abrir el simulador con ?pin=1234 (el PIN inicial) precarga el token en la página (mismo origen).
// Sin ese parámetro, la página pide el PIN la primera vez.
(function () {
  const pin = new URLSearchParams(location.search).get('pin');
  try { if (pin && /^\d{4}$/.test(pin)) localStorage.setItem('kyro-token', N.tokenDe(pin)); } catch (e) { /* nada */ }
  frame.src = '../web/index.html?sim=1';
})();
addEventListener('message', (ev) => {
  const m = ev.data;
  if (!m || m.kind !== 'api' || ev.source !== frame.contentWindow) return;
  Promise.resolve(N.handle(m.metodo, m.ruta, m.cuerpo, m.token)).then((r) => ev.source.postMessage({ kind: 'res', id: m.id, status: r.status, data: r.data }, '*'));
});
