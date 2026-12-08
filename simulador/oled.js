// Pantalla OLED de 1,3" (128×64 puntos, blanco, chip SH1106; el SSD1306 de 0,96" se maneja igual): una matriz de puntos prendidos o apagados.
// Es un calco de firmware/timbre/pantalla.h: mismas pantallas, mismas posiciones y las mismas fuentes de la librería U8g2
// (u8g2.js + u8g2-fuentes.js), así que se ve punto por punto como en la placa. Si cambia una, se cambia la otra.
// (La placa real va girada 180° y U8G2_R2 la da vuelta; acá se dibuja derecha.)
'use strict';
(function () {
  const N = window.Nucleo;
  const { W, H, DRAW } = window.U8g2;
  const u = window.U8g2.crear();
  const DIAS_CORTO = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const UL_UR = DRAW.UPPER_LEFT | DRAW.UPPER_RIGHT;

  /* ---------- texto (igual que ajustarFuente / centrado / izquierda del firmware) ---------- */
  const TIT = ['helvB24_tf', 'helvB18_tf', 'helvB14_tf', 'helvB12_tf', 'helvB10_tf', 'helvB08_tf'];
  const TXT = ['helvB10_tf', 'helvB08_tf', '6x12_tf', '5x8_tf'];
  const CH = ['6x12_tf', '5x8_tf'];
  const F = (lista, desde, n) => lista.slice(desde, desde + n);

  // la fuente más grande de la lista que entra en `maxW` puntos; la deja puesta y devuelve el ancho
  function ajustarFuente(s, maxW, fuentes) {
    for (let i = 0; i < fuentes.length; i++) {
      u.setFont(fuentes[i]); const w = u.getUTF8Width(s);
      if (w <= maxW || i === fuentes.length - 1) return w;
    }
    return 0;
  }
  function recortado(s, maxW, fuentes) {          // si ni con la fuente más chica entra, se recorta
    let letras = Array.from(String(s)).slice(0, 63), w = ajustarFuente(letras.join(''), maxW, fuentes);
    while (w > maxW && letras.length > 1) { letras.pop(); w = u.getUTF8Width(letras.join('')); }
    return { t: letras.join(''), w };
  }
  function centrado(s, y, fuentes, maxW = 124) { const r = recortado(s, maxW, fuentes); u.drawUTF8(64 - Math.trunc(r.w / 2), y, r.t); }
  function izquierda(s, x, y, maxW, fuentes) { const r = recortado(s, maxW, fuentes); u.drawUTF8(x, y, r.t); }

  // Cartel: si el texto entra queda centrado; si no, se desplaza de derecha a izquierda (con una pausa al empezar) y vuelve a pasar
  function cartel(s, y, t) {
    u.setFont('helvB10_tf'); const w = u.getUTF8Width(s);
    if (w <= 124) { u.drawUTF8(64 - Math.trunc(w / 2), y, s); return; }
    const vel = 30, pausa = 1500, d = u.getUTF8Width(s + ' - '), ciclo = pausa + Math.trunc(d * 1000 / vel), f = Math.floor(t) % ciclo;
    const x = f >= pausa ? 2 - Math.trunc((f - pausa) * vel / 1000) : 2;
    u.drawUTF8(x, y, s + ' - '); u.drawUTF8(x + d, y, s + ' - ');       // cada vuelta lleva su " - " al final, así queda un guion entre el final y el comienzo
  }

  /* ---------- íconos simples y gruesos ---------- */
  // el mismo dibujo que el ícono de Wi-Fi de la página (3 arcos y un punto), de 15 × 13 puntos; el de 2 arcos es para cuando está en su red propia
  const WIFI3 = [0x0, 0x0, 0xe0, 0x3, 0xfc, 0x1f, 0xe, 0x38, 0x3, 0x60, 0xf0, 0x7, 0x78, 0xf, 0x8, 0x8, 0x80, 0x0, 0xe0, 0x3, 0x0, 0x0, 0xc0, 0x1, 0x80, 0x0];
  const WIFI2 = [0x0, 0x0, 0x0, 0x0, 0x0, 0x0, 0x0, 0x0, 0x0, 0x0, 0xf0, 0x7, 0x78, 0xf, 0x8, 0x8, 0x80, 0x0, 0xe0, 0x3, 0x0, 0x0, 0xc0, 0x1, 0x80, 0x0];
  function iconoWifi(x, y, arcos) { u.drawXBM(x, y, 15, 13, arcos >= 3 ? WIFI3 : WIFI2); }
  function iconoReloj(x, y, r) { u.drawCircle(x + r, y + r, r); u.drawLine(x + r, y + r, x + r, y + 2); u.drawLine(x + r, y + r, x + r + 3, y + r + 2); }
  function iconoCampana(x, y, s) {
    const m = Math.trunc(s / 2), cx = x + m, r = m - 3, t = Math.trunc(s / 3);
    u.drawDisc(cx, y + r + 1, r, UL_UR);
    u.drawBox(cx - r, y + r + 1, 2 * r + 1, t);
    u.drawBox(cx - r - 3, y + r + 1 + t, 2 * r + 7, 3);
    u.drawDisc(cx, y + s - 1, 2);
  }
  /* ---------- pantallas ---------- */
  function pCuenta(ms) {                          // mantiene apretada la emergencia: 3 casillas, una por segundo
    centrado('EMERGENCIA', 18, TIT);
    const p = Math.min(1, ms / 3000);
    for (let i = 0; i < 3; i++) {
      const x = 2 + i * 42, lleno = Math.max(0, Math.min(1, p * 3 - i));
      u.drawFrame(x, 28, 40, 18); u.drawBox(x + 3, 31, Math.trunc(34 * lleno), 12);
    }
    centrado('Mantené apretado', 62, TXT);
  }
  function pEmergencia(t, e) {                       // sonando: parpadea en negativo
    const inv = Math.floor(t / 450) % 2 === 0;
    if (inv) u.drawBox(0, 0, 128, 64);
    u.setDrawColor(inv ? 0 : 1);
    centrado('EMERGENCIA', 14, F(TIT, 2, 4), 122);                                            // aviso arriba
    const n = String(Math.max(0, Math.ceil(e.sonando.restanteMs / 1000)));                      // segundos que faltan
    u.setFont('logisoso32_tn'); const wd = u.getStrWidth(n);
    u.setFont('helvB14_tf'); const ws = u.getUTF8Width(' s'), x0 = 64 - Math.trunc((wd + ws) / 2);
    u.setFont('logisoso32_tn'); u.drawStr(x0, 50, n);
    u.setFont('helvB14_tf'); u.drawUTF8(x0 + wd, 50, ' s');
    centrado('Tocá para parar', 62, F(TXT, 1, 3), 122);
    u.setDrawColor(1);
  }
  function pManual() {
    u.drawBox(0, 0, 128, 64); u.setDrawColor(0);
    centrado('MANUAL', 36, TIT, 122); centrado('Soltá para parar', 59, TXT, 122);
    u.setDrawColor(1);
  }
  function pSonando(e) {
    iconoCampana(3, 10, 38);
    izquierda(e.sonando.etiqueta || 'Timbre', 46, 30, 80, F(TIT, 2, 4));
    u.setFont('helvB08_tf'); u.drawUTF8(46, 47, 'Sonando');
    u.drawUTF8(46, 62, Math.max(0, Math.ceil(e.sonando.restanteMs / 1000)) + ' s');
  }
  function pActualizando(up) {
    centrado('ACTUALIZANDO', 20, TIT);
    u.drawFrame(2, 24, 124, 15); u.drawBox(5, 27, Math.trunc(118 * up.pct / 100), 9);
    centrado({ descargando: 'Descargando', subiendo: 'Subiendo', instalando: 'Instalando' }[up.fase] || 'Reiniciando', 53, TXT);
    u.setFont('5x8_tf'); centrado('No apagar · ' + up.pct + '%', 63, F(CH, 1, 1));
  }
  // el QR con la dirección actual (módulos de 2×2 puntos, margen claro de 3 módulos) + indicaciones
  function pQR(e, sinHora, conPin) {
    const ip = e.wifi.ip, red = e.wifi.modo === 'red', x = 68, w = 59;
    const m = window.QR.matriz('HTTP://' + ip), q = 1, L = 62, n = m.length + 2 * q;          // 62 puntos de lado, 1 módulo de margen claro
    u.drawBox(1, 1, L, L); u.setDrawColor(0);                                              // los módulos miden 2 o 3 puntos (el QR de 21 × 21 casi llena la pantalla)
    const pos = (k) => 1 + Math.trunc((k * L) / n);
    m.forEach((fila, y) => fila.forEach((d, i) => { if (d) u.drawBox(pos(i + q), pos(y + q), pos(i + q + 1) - pos(i + q), pos(y + q + 1) - pos(y + q)); }));
    u.setDrawColor(1);
    izquierda(!red ? 'Conectate a' : sinHora ? 'Sin hora' : 'Escaneá', x, 14, w, F(TXT, 1, 3));                    // sin hora: el QR sirve para ponerla desde el celular
    izquierda(!red ? 'Kyro-Timbre' : sinHora ? 'Escaneá' : 'para abrir', x, 28, w, F(TXT, 1, 3));
    if (conPin) {                                                                          // Feriado mantenido 3 s: además del QR se ve el PIN
      izquierda('PIN', x, 42, w, CH); u.setFont('helvB14_tf'); u.drawStr(x, 60, String(N.pin ? N.pin() : '1234'));
      const cu = String(window.PINRESTA || 0); u.setFont('5x8_tf'); u.drawStr(127 - u.getStrWidth(cu), 63, cu); return;   // cuenta regresiva (10 a 0) en la esquina

    }
    u.setFont('6x12_tf');
    if (u.getUTF8Width(ip) <= w) { izquierda(red ? ip : 'y escaneá', x, 44, w, CH); izquierda(red ? 'timbre.local' : ip, x, 59, w, CH); }
    else {
      const p1 = ip.indexOf('.'), p2 = ip.indexOf('.', p1 + 1);
      izquierda(ip.slice(0, p2 + 1), x, 45, w, CH); izquierda(ip.slice(p2 + 1), x, 59, w, CH);
    }
  }
  function pHora(e, t) {
    const c = N.campos(N.simAhora()), red = e.wifi.modo === 'red';
    iconoWifi(2, 1, red ? 3 : 2);
    if (!red) { u.setFont('5x8_tf'); u.drawStr(19, 10, 'AP'); }
    iconoReloj(114, 1, 6); if (!e.rtc) u.drawHLine(113, 14, 14);
    u.setFont('helvB10_tf'); centrado(`${DIAS_CORTO[c.dow - 1]} ${c.d}/${c.mo}`, 12, TXT.slice(0, 2), 90);
    u.setFont('logisoso32_tn');
    const wd = u.getStrWidth('88'), x0 = Math.trunc((128 - (2 * wd + 14)) / 2);
    const hh = String(c.h).padStart(2, '0'), mm = String(c.mi).padStart(2, '0');
    u.drawStr(x0, 46, hh); u.drawStr(x0 + wd + 14, 46, mm);
    if (Math.floor(t / 500) % 2 === 0) { const cx = x0 + wd + 5; u.drawBox(cx, 25, 4, 4); u.drawBox(cx, 34, 4, 4); }
    // pie: el próximo timbre, o el aviso de feriado en una barra en negativo
    if (e.silencio) { u.drawBox(0, 47, 128, 17); u.setDrawColor(0); centrado('HOY NO SUENA', 60, F(TIT, 3, 3), 122); u.setDrawColor(1); }
    else if (e.proximo) {
      const p = e.proximo;
      cartel(`${e.suenaHoy ? 'Feriado anulado: suena. ' : ''}Próximo ${p.hora} - ${p.etiqueta}`, 62, t);   // "Próximo 08:10 - Entrada", sin el día; si se anuló el feriado, lo avisa
    } else { u.setFont('helvB10_tf'); centrado('Sin horarios', 62, TXT.slice(0, 2)); }
  }

  function dibujar() {
    const e = N.estado(), t = performance.now(), cuenta = N.emergenciaContando;
    u.clearBuffer(); u.setDrawColor(1);
    if (cuenta !== null) pCuenta(cuenta);
    else if (e.sonando && e.sonando.tipo === 'emergencia') pEmergencia(t, e);
    else if (e.update) pActualizando(e.update);
    else if (e.sonando && e.sonando.tipo === 'manual') pManual();
    else if (e.sonando && e.sonando.tipo === 'timbre') pSonando(e);
    else if (window.PINFIJO || window.QRFIJO) pQR(e, false, !!window.PINFIJO);   // Feriado mantenido 3 s: QR y PIN · Manual + Feriado juntos: solo el QR
    else if (!e.horaOk) pQR(e, true);                         // sin hora: se muestra el QR para abrir la página y ponerla
    else if (Math.floor(t / 1000) % 14 >= 9) pQR(e);         // cada 14 s, 5 s muestra el QR con la dirección
    else pHora(e, t);
  }

  /* ---------- matriz de puntos ---------- */
  const lienzos = [];                                           // { canvas, escala, hueco }
  function volcar() {
    lienzos.forEach(({ canvas, escala, hueco }) => {
      const c = canvas.getContext('2d');
      c.fillStyle = '#04060a'; c.fillRect(0, 0, canvas.width, canvas.height);
      c.fillStyle = '#eaf2ff';
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (u.px[y * W + x]) c.fillRect(x * escala, y * escala, escala - hueco, escala - hueco);
    });
  }
  function agregar(id, hueco) {
    const canvas = document.getElementById(id);
    if (canvas) lienzos.push({ canvas, escala: canvas.width / W, hueco });
  }
  agregar('oled-tapa', 0);
  agregar('oled-zoom', 1);

  function paso() { dibujar(); volcar(); }
  paso(); setInterval(paso, 100);
  window.OLED = { W, H, paso, px: u.px };
})();
