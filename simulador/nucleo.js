// Núcleo del simulador: hace lo mismo que va a hacer el firmware del ESP32 (horarios, toques, feriado,
// manual, emergencia, hora, actualización) y responde a la misma API que usa la página (/api/*).
// No toca la pantalla: la caja virtual (caja.js) lee de acá y dibuja.
(function (root) {
  'use strict';

  const TZMIN = -180;                 // Argentina, UTC-3 sin horario de verano
  const VERSION = '0.1.0';
  const VERSION_NUEVA = '0.2.0';
  const KEY = 'kyro-timbre-sim-v1';
  const MAX_HORARIOS = 60;
  const MAX_RELE_MS = 120000;         // tope de seguridad: el relé nunca queda encendido más que esto

  const nuevo = () => ({
    horarios: root.PLANTILLAS.armar('manana'),
    ajustes: { duracionSeg: 8, emergenciaSeg: 180, autoActualizar: true },
    ssid: 'Colegio-Docentes', feriadoWeb: false, feriadoWebDia: null, suenaHoy: false, suenaHoyDia: null, nombre: '',
    remoto: { url: '', clave: false, activo: false },
    calendario: { nac: true, manual: {} },
    pin: '1234',
  });

  let S = nuevo();
  try { const g = root.localStorage && root.localStorage.getItem(KEY); if (g) S = Object.assign(nuevo(), JSON.parse(g)); } catch (e) { /* sin almacenamiento */ }
  const guardar = () => { try { root.localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* nada */ } };
  // si lo guardado es de una versión vieja (toques corto / normal / largo), se pasa al modelo nuevo: un solo sonido continuo
  S.ajustes = { duracionSeg: Number(S.ajustes && S.ajustes.duracionSeg) || 8, emergenciaSeg: (Number(S.ajustes && S.ajustes.emergenciaSeg) >= 180 && Number(S.ajustes.emergenciaSeg) <= 2100) ? Number(S.ajustes.emergenciaSeg) : 180, autoActualizar: !(S.ajustes && S.ajustes.autoActualizar === false) };
  S.horarios.forEach((e) => { delete e.patron; });

  /* ---- hardware virtual ---- */
  let redesBusca = 0;
  const hw = { wifiOn: true, rtc: true, horaManual: false, sonido: true };
  let reloj = { realAncla: performance.now(), simAncla: Date.now(), vel: 1 };
  let actual = null;                  // toque en curso
  let rele = false;
  let upd = null;                     // actualización en curso
  const bitacora = [];
  const oyentes = [];

  const simAhora = () => reloj.simAncla + (performance.now() - reloj.realAncla) * reloj.vel;
  const p2 = (n) => String(n).padStart(2, '0');
  function campos(ms) {
    const d = new Date(ms + TZMIN * 60000);
    return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), dow: ((d.getUTCDay() + 6) % 7) + 1 };
  }
  const dia = (c) => `${c.y}-${p2(c.mo)}-${p2(c.d)}`;
  const hhmm = (c) => `${p2(c.h)}:${p2(c.mi)}`;
  const minutos = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  const horaOk = () => hw.rtc || hw.wifiOn || hw.horaManual;
  const silencioCal = () => !!(feriadoHoy() && feriadoHoy().silencio);                  // lo que dice el calendario para hoy, sin el botón
  const silencio = () => S.suenaHoy ? false : (S.feriadoWeb || silencioCal());
  // Botón amarillo / interruptor de la página: "hoy no suena" (true) u "hoy suena" (false). Si coincide con el calendario no hay nada que anular;
  // si no, queda anulado solo por hoy (mañana vuelve a mandar el calendario).
  function fijarFeriadoHoy(no) {
    const cal = silencioCal(), hoy = dia(campos(simAhora()));
    S.feriadoWeb = no && !cal; S.suenaHoy = !no && cal;
    S.feriadoWebDia = S.feriadoWeb ? hoy : null; S.suenaHoyDia = S.suenaHoy ? hoy : null; guardar();
  }

  function log(texto) {
    const c = campos(simAhora());
    bitacora.push({ t: `${p2(c.h)}:${p2(c.mi)}:${p2(c.s)}`, texto });
    if (bitacora.length > 60) bitacora.shift();
  }
  const avisar = () => oyentes.forEach((f) => f());

  /* ---- calendario: los feriados nacionales los baja el timbre solo de internet (nada viene precargado) ---- */
  const URL_FERIADOS = 'https://api.argentinadatos.com/v1/feriados/';
  const KEY_FER = 'kyro-timbre-sim-feriados';
  let net = { anios: {}, actualizado: null, error: null };       // lo que bajó; se guarda como en la memoria del ESP32
  try { const g = root.localStorage && root.localStorage.getItem(KEY_FER); if (g) net = Object.assign(net, JSON.parse(g)); } catch (e) { /* nada */ }
  const guardarNet = () => { try { root.localStorage.setItem(KEY_FER, JSON.stringify(net)); } catch (e) { /* nada */ } };

  async function actualizarFeriados() {
    if (!hw.wifiOn) { net.error = 'Sin internet'; return { ok: false, error: 'Sin internet: el timbre no puede consultar los feriados' }; }
    const y = campos(simAhora()).y;
    let ok = true;
    for (const a of [y, y + 1]) {
      try {
        const r = await fetch(URL_FERIADOS + a);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const d = await r.json();
        if (!Array.isArray(d)) throw new Error('respuesta rara');
        net.anios[a] = d.map((x) => ({ fecha: x.fecha, nombre: x.nombre, tipo: x.tipo }));
        log(`Feriados ${a} bajados de internet (${d.length})`);
      } catch (e) { ok = false; log(`No pude bajar los feriados ${a}: ${e.message}`); }
    }
    if (ok) { net.actualizado = Date.now(); net.error = null; guardarNet(); } else net.error = 'No se pudo consultar';
    return ok ? { ok: true } : { ok: false, error: 'No se pudieron bajar los feriados. Reintenta solo.' };
  }
  const nacionales = (f) => (net.anios[f.slice(0, 4)] || []).filter((x) => x.fecha === f);
  function infoDia(f) {
    const man = S.calendario.manual[f];
    const aut = S.calendario.nac ? nacionales(f) : [];
    const motAuto = aut.map((x) => x.nombre).join(' · ');
    if (man) return { fecha: f, motivo: man.motivo || motAuto || 'Día cargado a mano', origen: 'manual', modo: man.modo, silencio: man.modo === 'silencio', auto: aut.length > 0 };
    if (aut.length) return { fecha: f, motivo: motAuto, origen: 'nac', tipo: aut[0].tipo, modo: null, silencio: true, auto: true };
    return null;
  }
  function feriadoHoy() { return infoDia(dia(campos(simAhora()))); }
  const FECHA = /^\d{4}-\d{2}-\d{2}$/;
  function fechasEntre(desde, hasta) {
    const t0 = Date.parse(desde + 'T00:00:00Z'), t1 = Date.parse(hasta + 'T00:00:00Z'), r = [];
    if (!(t1 >= t0)) return null;
    for (let t = t0; t <= t1 && r.length < 400; t += 864e5) r.push(new Date(t).toISOString().slice(0, 10));
    return r;
  }

  /* ---- relé y toques ---- */
  function setRele(v) { if (rele !== v) { rele = v; } }
  function iniciar(tipo, etiqueta, segs) {
    let t = performance.now();
    const arr = segs.map((s) => ({ on: s.on, fin: (t += Math.min(s.ms, MAX_RELE_MS)) }));
    actual = { tipo, etiqueta, segs: arr, i: 0, finTotal: t };
    setRele(arr[0].on && tipo !== 'prueba');                       // la prueba remota solo hace sonar el buzzer: el relé no se toca
  }
  function parar() { actual = null; setRele(false); }

  function disparar(e) {
    const txt = `${e.hora} ${e.etiqueta}`;
    if (silencio()) return log(`No suena ${txt}: ` + (S.feriadoWeb ? 'hoy no suena (botón o página)' : `feriado (${feriadoHoy().motivo})`));
    if (actual) return log(`No suena ${txt}: ya estaba sonando`);
    iniciar('timbre', e.etiqueta, [{ on: true, ms: S.ajustes.duracionSeg * 1000 }]);          // un solo sonido continuo
    log(`Suena ${txt}`);
  }

  let lastMin = Math.floor(simAhora() / 60000);
  function programador() {
    const cur = Math.floor(simAhora() / 60000);
    if (cur < lastMin) { lastMin = cur; return; }
    if (cur === lastMin) return;
    const desde = Math.max(lastMin + 1, cur - 120);
    lastMin = cur;
    if (!horaOk()) return;
    for (let m = desde; m <= cur; m++) {
      const c = campos(m * 60000);
      S.horarios.filter((e) => e.activo && e.hora === hhmm(c) && e.dias.includes(c.dow)).forEach(disparar);
    }
  }

  function proximo() {
    const c = campos(simAhora());
    const ahoraMin = c.h * 60 + c.mi;
    for (let d = 0; d < 8; d++) {
      const dow = ((c.dow - 1 + d) % 7) + 1;
      const kd = dia(campos(simAhora() + d * 864e5));
      if (d === 0 ? silencio() : (infoDia(kd) || {}).silencio) continue;        // los días sin timbre se saltean
      const cand = S.horarios
        .filter((e) => e.activo && e.dias.includes(dow) && (d > 0 || minutos(e.hora) > ahoraMin))
        .sort((a, b) => a.hora.localeCompare(b.hora))[0];
      if (cand) return { hora: cand.hora, etiqueta: cand.etiqueta, dia: d, dow, enSeg: d * 86400 + minutos(cand.hora) * 60 - (c.h * 3600 + c.mi * 60 + c.s) };
    }
    return null;
  }

  /* ---- bucle ---- */
  function tick() {
    const ahora = performance.now();
    if (actual && actual.vence && ahora > actual.vence) { parar(); log('Manual: se perdió la conexión, se cortó solo'); }
    if (actual) {
      while (actual && ahora >= actual.segs[actual.i].fin) {
        actual.i++;
        if (actual.i >= actual.segs.length) { parar(); break; }
        setRele(actual.segs[actual.i].on);
      }
    }
    const c = campos(simAhora());
    if ((S.feriadoWeb && S.feriadoWebDia !== dia(c)) || (S.suenaHoy && S.suenaHoyDia !== dia(c))) { S.feriadoWeb = S.suenaHoy = false; S.feriadoWebDia = S.suenaHoyDia = null; guardar(); log('Feriado de hoy: vuelve a mandar el calendario (nuevo día)'); }
    if (upd) {
      const t = (ahora - upd.t0) / 1000;
      if (t < 3) { upd.fase = upd.origen === 'archivo' ? 'subiendo' : 'descargando'; upd.pct = Math.round((t / 3) * 70); }
      else if (t < 4.5) { upd.fase = 'instalando'; upd.pct = 70 + Math.round(((t - 3) / 1.5) * 30); }
      else if (t < 6.5) { upd.fase = 'reiniciando'; upd.pct = 100; }
      else { upd = null; root.Nucleo.version = VERSION_NUEVA; log('Actualizado. Versión ' + VERSION_NUEVA); }
    }
    programador();
    avisar();
  }
  setInterval(tick, 50);

  /* ---- diagnóstico (valores verosímiles) ---- */
  const KEY_REI = 'kyro-timbre-sim-reinicios';
  let reinicios = 1, ultimoReinicio = 'Encendido', t0Arranque = performance.now();
  const eventosSim = [];                                                        // los últimos eventos que muestra la ventana de diagnóstico
  const ev = (n, txt) => { eventosSim.push({ ms: simAhora(), t: performance.now(), n, txt }); if (eventosSim.length > 30) eventosSim.shift(); };
  ev('info', 'Arranque ' + VERSION + ': Encendido');
  try { reinicios = (Number(root.localStorage.getItem(KEY_REI)) || 0) + 1; root.localStorage.setItem(KEY_REI, String(reinicios)); } catch (e) { /* nada */ }
  function diag() {
    const s = performance.now() / 1000;
    const heapLibre = Math.round(138000 + 9000 * Math.sin(s / 7) + 3000 * Math.sin(s * 1.7));
    return {
      uptimeSeg: Math.floor((performance.now() - t0Arranque) / 1000), reinicios, ultimoReinicio,
      heapLibre, heapMinimo: 90000 - (reinicios % 5) * 500, heapBloque: Math.round(heapLibre * 0.36),
      rssi: hw.wifiOn ? Math.round(-52 + 4 * Math.sin(s / 11)) : 0,
    };
  }

  /* ---- PIN y sesiones ---- */
  // Token = hex de 32 caracteres derivado del PIN con un hash simple + sal (en el aparato real es otro, pero la página no lo distingue).
  function tokenDe(pin) {
    let out = '';
    for (let k = 0; k < 4; k++) {
      let h = 0x811c9dc5 ^ (k * 0x9e3779b1);
      const t = 'kyro-sim-sal-' + k + ':' + pin;
      for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      out += h.toString(16).padStart(8, '0');
    }
    return out;
  }
  const MAX_INTENTOS = 5;
  let fallos = 0, bloqueoHasta = 0, bloqueoSeg = 30;
  const bloqueadoSeg = () => Math.max(0, Math.ceil((bloqueoHasta - performance.now()) / 1000));
  function login(pin) {
    if (!/^\d{4}$/.test(String(pin))) return R(422, { error: 'El PIN son 4 números' });
    if (bloqueadoSeg() > 0) return R(429, { error: 'Demasiados intentos', esperaSeg: bloqueadoSeg() });
    if (String(pin) === S.pin) { fallos = 0; log('Ingreso con PIN'); return R(200, { ok: true, token: tokenDe(S.pin) }); }
    fallos++;
    if (fallos >= MAX_INTENTOS) {
      bloqueoHasta = performance.now() + bloqueoSeg * 1000;
      log(`PIN incorrecto: login bloqueado ${bloqueoSeg} s`);
      bloqueoSeg = Math.min(bloqueoSeg * 2, 900); fallos = 0;
      return R(401, { error: 'PIN incorrecto', restantes: 0 });
    }
    log('PIN incorrecto');
    return R(401, { error: 'PIN incorrecto', restantes: MAX_INTENTOS - fallos });
  }

  /* ---- estado que ve la página ---- */
  function estado() {
    const ok = horaOk();
    return {
      version: root.Nucleo.version, nombre: S.nombre, ahoraMs: ok ? Math.floor(simAhora()) : null, tzMin: TZMIN, horaOk: ok, horaInternet: hw.wifiOn, rtc: hw.rtc,
      wifi: hw.wifiOn ? { modo: 'red', ssid: S.ssid, ip: '192.168.1.50' } : { modo: 'ap', ssid: 'Kyro-Timbre', ip: '192.168.4.1' },
      feriadoWeb: S.feriadoWeb, suenaHoy: S.suenaHoy, silencio: silencio(),
      feriadoHoy: feriadoHoy() ? { motivo: feriadoHoy().motivo, origen: feriadoHoy().origen, silencio: feriadoHoy().silencio } : null,
      sonando: actual ? { tipo: actual.tipo, etiqueta: actual.etiqueta, restanteMs: Math.max(0, actual.finTotal - performance.now()) } : null,
      rele, proximo: ok ? proximo() : null, update: upd ? { fase: upd.fase, pct: upd.pct } : null,
      diag: diag(),
    };
  }

  /* ---- acciones (las usan la API y los botones físicos) ---- */
  // Manual: suena mientras se mantiene apretado. Desde la página llega "mantener" cada segundo;
  // si deja de llegar (se cortó el Wi-Fi o se soltó el celular), el timbre se calla solo a los 3 s.
  function manualBajar(origen) {
    if (actual && actual.tipo !== 'manual') return { ok: false, error: 'Ya está sonando' };
    if (!actual) { iniciar('manual', 'Manual', [{ on: true, ms: 60000 }]); log('Manual: suena mientras lo mantenés apretado'); }
    if (origen === 'web') actual.vence = performance.now() + 3000;
    return { ok: true };
  }
  function manualSoltar() {
    if (actual && actual.tipo === 'manual') { parar(); log('Manual: soltaste el botón'); }
    return { ok: true };
  }
  function emergencia(accion) {
    if (accion === 'stop') { if (actual) { parar(); log('Emergencia detenida'); } return { ok: true }; }
    // señal de evacuación T3 (ISO 8201): 3 golpes de 0,5 s con 0,5 s de silencio y 1,5 s de pausa, de a 4 s (la campana y el buzzer hacen lo mismo)
    const ciclo = [[true, 500], [false, 500], [true, 500], [false, 500], [true, 500], [false, 1500]], segs = []; let resto = S.ajustes.emergenciaSeg * 1000;
    while (resto > 0) for (const [on, ms] of ciclo) { if (resto <= 0) break; segs.push({ on, ms: Math.min(ms, resto) }); resto -= ms; }
    iniciar('emergencia', 'Emergencia', segs);
    log('EMERGENCIA activada');
    return { ok: true };
  }

  // Emergencia desde la caja: hay que mantener apretado 3 s, con un pulso corto del timbre cada segundo para avisar que está contando.
  // Para pararla alcanza con apretar una vez.
  let emHold = null, emT0 = 0;
  function pulsoAviso() { if (!actual && !upd) iniciar('aviso', 'Aviso', [{ on: true, ms: 150 }]); }
  function emergenciaCancelar() { if (emHold) { emHold.forEach(clearTimeout); emHold = null; } }
  function emergenciaBajar() {
    emergenciaCancelar();
    if (actual && actual.tipo === 'emergencia') { emergencia('stop'); return; }       // un toque la para
    // tres pulsos cortos: apenas se aprieta, al segundo 1 y al segundo 2; a los 3 s arranca el cuarto sonido, la emergencia continua.
    // Si lo suelta antes de los 3 s, se cancela.
    pulsoAviso();
    emT0 = performance.now();
    emHold = [setTimeout(pulsoAviso, 1000), setTimeout(pulsoAviso, 2000), setTimeout(() => { emHold = null; emergencia('start'); }, 3000)];
  }

  /* ---- API ---- */
  const R = (status, data) => ({ status, data: data || {} });
  const horaValida = (h) => /^([01]\d|2[0-3]):[0-5]\d$/.test(h);

  function handle(metodo, ruta, c, token) {
    c = c || {};
    const partes = ruta.split('?');
    ruta = partes[0];
    const q = new URLSearchParams(partes[1] || '');
    const k = metodo + ' ' + ruta;
    if (k === 'GET /info') return R(200, { version: root.Nucleo.version, bloqueadoSeg: bloqueadoSeg() });
    if (k === 'POST /login') return login(c.pin);
    if (!token || token !== tokenDe(S.pin)) return R(401, { error: 'Falta el PIN' });

    switch (k) {
      case 'GET /estado': return R(200, estado());
      case 'POST /pin': {
        if (String(c.actual) !== S.pin) { log('Cambio de PIN rechazado: PIN actual incorrecto'); return R(401, { error: 'El PIN actual no es correcto' }); }
        if (!/^\d{4}$/.test(String(c.nuevo))) return R(422, { error: 'El PIN son 4 números' });
        S.pin = String(c.nuevo); guardar(); log('PIN cambiado');
        return R(200, { ok: true, token: tokenDe(S.pin) });
      }
      case 'GET /horarios': return R(200, S.horarios);
      case 'PUT /horarios': {
        if (!Array.isArray(c)) return R(400, { error: 'Formato inválido' });
        if (c.length > MAX_HORARIOS) return R(422, { error: `Máximo ${MAX_HORARIOS} horarios` });
        for (const e of c) {
          if (!horaValida(e.hora)) return R(422, { error: 'Hora inválida: ' + e.hora });
          if (!Array.isArray(e.dias) || !e.dias.length || e.dias.some((d) => d < 1 || d > 7)) return R(422, { error: 'Elegí al menos un día' });
          if (!e.etiqueta || String(e.etiqueta).length > 24) return R(422, { error: 'El nombre va de 1 a 24 letras' });
        }
        S.horarios = c.map((e) => ({ id: e.id, hora: e.hora, dias: e.dias, etiqueta: String(e.etiqueta), activo: !!e.activo }));
        guardar(); log(`Horarios guardados (${S.horarios.length})`);
        return R(200, { ok: true });
      }
      case 'GET /ajustes': return R(200, Object.assign({}, S.ajustes, { nombre: S.nombre }));
      case 'GET /eventos': return R(200, { eventos: eventosSim.slice().reverse().map((e) => ({ ms: e.ms, haceSeg: Math.floor((performance.now() - e.t) / 1000), n: e.n, t: e.txt })) });
      case 'GET /nombre': return R(200, { nombre: S.nombre });
      case 'PUT /nombre': {
        const n = String(c.nombre || '').trim();
        if ([...n].length > 24) return R(422, { error: 'El nombre va hasta 24 letras' });
        S.nombre = n; guardar(); log('Nombre del timbre: ' + n); return R(200, { ok: true });
      }
      case 'GET /remoto': return R(200, { url: S.remoto.url, activo: S.remoto.activo, claveCargada: S.remoto.clave, id: 'kt24A1B2' });
      case 'PUT /remoto': {
        if (c.url != null) { const u = String(c.url).trim(); if (u && !u.startsWith('https://')) return R(422, { error: 'La dirección tiene que empezar con https://' }); S.remoto.url = u; }
        if (c.clave) S.remoto.clave = true;
        if (c.activo != null) S.remoto.activo = !!c.activo;
        if (S.remoto.activo && !S.remoto.url) { S.remoto.activo = false; return R(422, { error: 'Falta la dirección del panel' }); }
        if (S.remoto.activo && !S.remoto.clave) { S.remoto.activo = false; return R(422, { error: 'Falta la clave de los timbres' }); }
        guardar(); log(S.remoto.activo ? 'Conexión remota encendida (el simulador no sale a internet)' : 'Conexión remota apagada'); return R(200, { ok: true });
      }
      case 'POST /tocar': {
        const n = c.seg == null ? S.ajustes.duracionSeg : c.seg;
        if (!(n >= 1 && n <= 60)) return R(422, { error: 'Puede sonar de 1 a 60 segundos' });
        if (actual) return R(409, { error: 'Ya está sonando' });
        iniciar(c.timbre ? 'timbre' : 'prueba', 'Remoto', [{ on: true, ms: n * 1000 }]); log(`${c.timbre ? 'Suena el timbre' : 'Suena el buzzer'} ${n} s (orden remota)`); return R(200, { ok: true });
      }
      case 'POST /reiniciar': log('Reinicio pedido por orden remota'); ev('info', 'Arranque ' + VERSION + ': Reinicio programado'); reinicios++; ultimoReinicio = 'Reinicio programado'; t0Arranque = performance.now(); return R(200, { ok: true });
      case 'PUT /ajustes':
        if (!(c.duracionSeg >= 1 && c.duracionSeg <= 60)) return R(422, { error: 'El timbre puede sonar de 1 a 60 segundos' });
        if (!(c.emergenciaSeg >= 180 && c.emergenciaSeg <= 2100)) return R(422, { error: 'La emergencia va de 3 a 35 minutos' });
        S.ajustes = { duracionSeg: c.duracionSeg, emergenciaSeg: c.emergenciaSeg, autoActualizar: c.autoActualizar !== false };
        guardar(); log('Ajustes guardados');
        return R(200, { ok: true });
      case 'GET /calendario': {
        const a = Number(q.get('anio')) || campos(simAhora()).y;
        const fechas = new Set([...(net.anios[a] || []).map((x) => x.fecha), ...Object.keys(S.calendario.manual).filter((f) => f.startsWith(a + '-'))]);
        const dias = [...fechas].sort().map((f) => infoDia(f) || { fecha: f, motivo: nacionales(f).map((x) => x.nombre).join(' · '), origen: 'nac', modo: null, silencio: false, auto: true, apagado: true });
        return R(200, {
          config: { nac: S.calendario.nac }, anio: a, hayDatos: !!net.anios[a], actualizado: net.actualizado, error: net.error,
          fuente: 'ArgentinaDatos (datos abiertos, api.argentinadatos.com)', dias,
          manual: Object.entries(S.calendario.manual).sort().map(([fecha, m]) => ({ fecha, modo: m.modo, motivo: m.motivo })),
        });
      }
      case 'PUT /calendario': S.calendario.nac = !!c.nac; guardar(); log(S.calendario.nac ? 'Feriados nacionales: activados' : 'Feriados nacionales: desactivados'); return R(200, { ok: true });
      case 'POST /calendario/actualizar': return actualizarFeriados().then((r) => (r.ok ? R(200, r) : R(502, r)));
      case 'POST /calendario/dia': {
        if (!FECHA.test(String(c.fecha))) return R(422, { error: 'Fecha inválida' });
        if (c.modo === 'auto') delete S.calendario.manual[c.fecha];
        else if (c.modo === 'silencio' || c.modo === 'suena') S.calendario.manual[c.fecha] = { modo: c.modo, motivo: String(c.motivo || '').slice(0, 40) };
        else return R(422, { error: 'Modo inválido' });
        guardar(); log(`Calendario: ${c.fecha} → ${c.modo}`);
        return R(200, { ok: true });
      }
      case 'POST /calendario/rango': {
        const f = FECHA.test(String(c.desde)) && FECHA.test(String(c.hasta)) ? fechasEntre(c.desde, c.hasta) : null;
        const motivo = String(c.motivo || '').trim().slice(0, 40);
        if (!f) return R(422, { error: 'Revisá las fechas' });
        if (f.length > 120) return R(422, { error: 'Máximo 120 días seguidos' });
        if (!motivo) return R(422, { error: 'Poné un nombre (por ejemplo, Vacaciones de invierno)' });
        f.forEach((d) => { S.calendario.manual[d] = { modo: 'silencio', motivo }; });
        guardar(); log(`Calendario: ${motivo} (${f.length} días)`);
        return R(200, { ok: true, dias: f.length });
      }
      case 'POST /calendario/borrar': {
        const f = FECHA.test(String(c.desde)) && FECHA.test(String(c.hasta)) ? fechasEntre(c.desde, c.hasta) : null;
        if (!f) return R(422, { error: 'Revisá las fechas' });
        f.forEach((d) => { delete S.calendario.manual[d]; });
        guardar(); log(`Calendario: borré ${f.length} días`);
        return R(200, { ok: true });
      }
      case 'POST /manual': {
        if (c.accion === 'stop') return R(200, manualSoltar());
        if (c.accion === 'mantener') { if (actual && actual.tipo === 'manual') actual.vence = performance.now() + 3000; return R(200, { ok: true }); }
        const r = manualBajar('web');
        return r.ok ? R(200, r) : R(409, r);
      }
      case 'POST /emergencia': {
        if (c.accion === 'bajar') { emergenciaBajar(); return R(200, { ok: true }); }        // empieza la cuenta de 3 s con 3 pulsos
        if (c.accion === 'soltar') { emergenciaCancelar(); return R(200, { ok: true }); }   // lo soltó antes de los 3 s
        const r = emergencia(c.accion);
        return r.ok ? R(200, r) : R(409, r);
      }
      case 'POST /parar': parar(); log('Detenido desde la página'); return R(200, { ok: true });
      case 'POST /feriado':
        if (!horaOk()) return R(422, { error: 'Falta la hora: poné la hora desde Ajustes' });
        fijarFeriadoHoy(!!c.activo);                  // activo = hoy no suena; si coincide con el calendario, se saca la anulación
        log(c.activo ? 'Hoy no suena (desde la página)' : S.suenaHoy ? 'Hoy suena igual: se anuló el feriado (desde la página)' : 'Hoy suena normal (desde la página)');
        return R(200, { ok: true });
      case 'POST /hora': hw.horaManual = true; log('Hora puesta a mano desde el celular'); return R(200, { ok: true });
      case 'POST /wifi/buscar': redesBusca = performance.now() + 2000; return R(200, { ok: true });          // el escaneo real tarda unos segundos
      case 'GET /wifi/redes': return R(200, { buscando: performance.now() < redesBusca, redes: performance.now() < redesBusca ? [] : [
        { ssid: 'Colegio-Docentes', rssi: -48, segura: true }, { ssid: 'Colegio-Invitados', rssi: -58, segura: false },
        { ssid: 'Fibertel WiFi974 2.4GHz', rssi: -67, segura: true }, { ssid: 'Personal Wifi Zone', rssi: -82, segura: true }] });
      case 'POST /wifi':
        if (!c.ssid) return R(422, { error: 'Falta el nombre de la red' });
        S.ssid = String(c.ssid); hw.wifiOn = true; guardar(); log('Wi-Fi nueva guardada: ' + S.ssid);
        return R(200, { ok: true });
      case 'POST /actualizacion/buscar':
        if (!hw.wifiOn) return R(502, { error: 'Sin internet: el timbre no puede consultar GitHub' });
        return R(200, { actual: root.Nucleo.version, ultima: VERSION_NUEVA, hayNueva: root.Nucleo.version !== VERSION_NUEVA });
      case 'POST /actualizacion/instalar':
        if (c.version != null && !/^v?\d[\w.-]{0,23}$/.test(String(c.version))) return R(422, { error: 'Versión inválida' });
        if (!hw.wifiOn) return R(502, { error: 'Sin internet: el timbre no puede bajar la versión' });
        parar(); upd = { t0: performance.now(), fase: 'descargando', pct: 0, origen: 'github' }; log('Actualización desde GitHub');
        return R(200, { ok: true });
      case 'POST /actualizacion/archivo':
        parar(); upd = { t0: performance.now(), fase: 'subiendo', pct: 0, origen: 'archivo' }; log('Actualización desde archivo ' + (c.nombre || '.bin'));
        return R(200, { ok: true });
      default: return R(404, { error: 'No existe ' + k });
    }
  }

  root.Nucleo = {
    version: VERSION, hw, handle, estado, campos, bitacora, TZMIN,
    alCambiar: (f) => oyentes.push(f),
    get rele() { return rele; },
    get actual() { return actual; },
    get emergenciaContando() { return emHold ? performance.now() - emT0 : null; },
    simAhora, tokenDe, pin: () => S.pin,
    setReloj: (ms) => { reloj = { realAncla: performance.now(), simAncla: ms, vel: reloj.vel }; lastMin = Math.floor(ms / 60000); },
    setVel: (v) => { reloj = { realAncla: performance.now(), simAncla: simAhora(), vel: v }; },
    get vel() { return reloj.vel; },
    fisico: {
      manualBajar: () => { const r = manualBajar('fisico'); if (!r.ok) log('Botón manual: ' + r.error); },
      manualSoltar: () => { manualSoltar(); },
      emergenciaBajar,
      emergenciaSoltar: emergenciaCancelar,
      feriado: () => {                                   // botón amarillo: alterna el "hoy no suena" (igual que la página)
        const queda = !silencio(); fijarFeriadoHoy(queda);
        log(queda ? 'Botón de feriado: hoy no suena' : S.suenaHoy ? 'Botón de feriado: hoy suena igual (se anuló el feriado)' : 'Botón de feriado: hoy suena normal');
      },
      cortarLuz: () => { parar(); hw.horaManual = false; upd = null; log('Se cortó la luz y volvió: el timbre arrancó de cero'); ev('error', 'Arranque ' + VERSION + ': Baja tensión'); reinicios++; ultimoReinicio = 'Baja tensión'; t0Arranque = performance.now(); },
    },
    actualizarFeriados,
    reiniciarTodo: () => { try { root.localStorage.removeItem(KEY); root.localStorage.removeItem(KEY_FER); } catch (e) { /* nada */ } },
    log,
  };

  // Como el ESP32: baja los feriados al encender y los refresca cada tanto (acá cada 6 h; el ESP32 una vez por día).
  if (hw.wifiOn) actualizarFeriados();
  setInterval(() => { if (hw.wifiOn) actualizarFeriados(); }, 6 * 3600 * 1000);
})(typeof window !== 'undefined' ? window : globalThis);
