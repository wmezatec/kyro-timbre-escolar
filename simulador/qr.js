// Generador de códigos QR mínimo, para la pantalla OLED del timbre.
// Si el texto es solo mayúsculas, números y . / : - (como HTTP://192.168.1.50) usa la versión 1 (21×21 módulos, corrección L, modo
// alfanumérico, hasta 25 caracteres): módulos más grandes en la pantalla. Si no, versión 2 (25×25, corrección M, modo byte, hasta 26).
// Sin librerías externas; el firmware (esp_qrcode) elige lo mismo.
'use strict';
(function (root) {
  let N = 25, DATOS = 28, ECC = 16, NIVEL = 0, VER = 2;          // se ajustan según el texto

  /* ---------- Reed-Solomon sobre GF(256) ---------- */
  function mul(x, y) { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z; }
  function divisor(grado) {
    const r = new Array(grado).fill(0); r[grado - 1] = 1;
    let raiz = 1;
    for (let i = 0; i < grado; i++) {
      for (let j = 0; j < grado; j++) { r[j] = mul(r[j], raiz); if (j + 1 < grado) r[j] ^= r[j + 1]; }
      raiz = mul(raiz, 2);
    }
    return r;
  }
  function resto(datos, div) {
    const r = new Array(div.length).fill(0);
    for (const b of datos) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= mul(c, f); }); }
    return r;
  }

  /* ---------- datos ---------- */
  function codigos(texto) {
    const ALFA = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
    const alfanumerico = texto.length <= 25 && Array.from(texto).every((c) => ALFA.includes(c));
    if (alfanumerico) { N = 21; DATOS = 19; ECC = 7; NIVEL = 1; VER = 1; } else { N = 25; DATOS = 28; ECC = 16; NIVEL = 0; VER = 2; }
    const bytes = Array.from(new TextEncoder().encode(texto));
    if (!alfanumerico && bytes.length > 26) throw new Error('El texto del QR es muy largo (máximo 26 caracteres)');
    const bits = [];
    const poner = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
    if (alfanumerico) {
      poner(2, 4); poner(texto.length, 9);
      for (let i = 0; i < texto.length; i += 2) {
        if (i + 1 < texto.length) poner(ALFA.indexOf(texto[i]) * 45 + ALFA.indexOf(texto[i + 1]), 11); else poner(ALFA.indexOf(texto[i]), 6);
      }
    } else { poner(4, 4); poner(bytes.length, 8); bytes.forEach((b) => poner(b, 8)); }
    poner(0, Math.min(4, DATOS * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const cw = [];
    for (let i = 0; i < bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let pad = 0xEC; cw.length < DATOS; pad ^= 0xEC ^ 0x11) cw.push(pad);
    return cw.concat(resto(cw, divisor(ECC)));
  }

  /* ---------- matriz ---------- */
  const vacia = () => Array.from({ length: N }, () => new Array(N).fill(false));
  function formato(mod, fn, mascara) {
    const dato = (NIVEL << 3) | mascara;                   // nivel M = 00, nivel L = 01
    let r = dato;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const bits = ((dato << 10) | r) ^ 0x5412;
    const b = (i) => ((bits >>> i) & 1) !== 0;
    const pon = (x, y, d) => { mod[y][x] = d; fn[y][x] = true; };
    for (let i = 0; i <= 5; i++) pon(8, i, b(i));
    pon(8, 7, b(6)); pon(8, 8, b(7)); pon(7, 8, b(8));
    for (let i = 9; i < 15; i++) pon(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) pon(N - 1 - i, 8, b(i));
    for (let i = 8; i < 15; i++) pon(8, N - 15 + i, b(i));
    pon(8, N - 8, true);
  }
  function base() {
    const mod = vacia(), fn = vacia();
    const pon = (x, y, d) => { mod[y][x] = d; fn[y][x] = true; };
    for (let i = 0; i < N; i++) { pon(6, i, i % 2 === 0); pon(i, 6, i % 2 === 0); }
    const buscador = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
        if (x >= 0 && x < N && y >= 0 && y < N) pon(x, y, d !== 2 && d !== 4);
      }
    };
    buscador(3, 3); buscador(N - 4, 3); buscador(3, N - 4);
    if (VER === 2) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) pon(18 + dx, 18 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);   // la versión 1 no lleva este cuadro
    formato(mod, fn, 0);                                    // reserva el lugar del formato
    return { mod, fn };
  }
  function colocar(mod, fn, cw) {
    let i = 0;
    for (let der = N - 1; der >= 1; der -= 2) {
      if (der === 6) der = 5;
      for (let v = 0; v < N; v++) for (let j = 0; j < 2; j++) {
        const x = der - j, arriba = ((der + 1) & 2) === 0, y = arriba ? N - 1 - v : v;
        if (!fn[y][x] && i < cw.length * 8) { mod[y][x] = ((cw[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0; i++; }
      }
    }
  }
  const MASCARAS = [
    (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x, y) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => ((((x + y) % 2) + ((x * y) % 3)) % 2) === 0,
  ];
  function penalidad(m) {
    let p = 0;
    const linea = (get) => {
      for (let a = 0; a < N; a++) {
        let corrida = 1, s = '';
        for (let b = 0; b < N; b++) {
          const v = get(a, b); s += v ? '1' : '0';
          if (b > 0 && v === get(a, b - 1)) { corrida++; if (corrida === 5) p += 3; else if (corrida > 5) p += 1; } else corrida = 1;
        }
        for (const patron of ['10111010000', '00001011101']) { let i = -1; while ((i = s.indexOf(patron, i + 1)) !== -1) p += 40; }
      }
    };
    linea((y, x) => m[y][x]); linea((x, y) => m[y][x]);
    for (let y = 0; y < N - 1; y++) for (let x = 0; x < N - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
    const oscuros = m.flat().filter(Boolean).length, total = N * N;
    p += 10 * (Math.ceil(Math.abs(oscuros * 20 - total * 10) / total) - 1);
    return p;
  }
  function matriz(texto) {
    const cw = codigos(texto);
    let mejor = null, mejorP = Infinity;
    for (let k = 0; k < 8; k++) {
      const { mod, fn } = base();
      colocar(mod, fn, cw);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!fn[y][x] && MASCARAS[k](x, y)) mod[y][x] = !mod[y][x];
      formato(mod, fn, k);
      const p = penalidad(mod);
      if (p < mejorP) { mejorP = p; mejor = mod; }
    }
    return mejor;                                           // 25 filas de 25 valores: true = módulo oscuro
  }

  root.QR = { matriz, get N() { return N; } };
  if (typeof module !== 'undefined') module.exports = root.QR;
})(typeof window !== 'undefined' ? window : globalThis);
