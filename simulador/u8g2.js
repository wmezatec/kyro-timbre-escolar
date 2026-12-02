// Un U8g2 mínimo para la pantalla del simulador: las mismas fuentes (u8g2-fuentes.js) y los mismos algoritmos de la
// librería (decodificación de letras, círculos, discos, líneas y triángulos), sobre un búfer de 128×64 puntos.
// Así el simulador muestra, punto por punto, lo mismo que dibuja firmware/timbre/pantalla.h en la OLED real.
'use strict';
(function () {
  const W = 128, H = 64;
  const DRAW = { UPPER_RIGHT: 1, UPPER_LEFT: 2, LOWER_LEFT: 4, LOWER_RIGHT: 8, ALL: 15 };

  function base64(s) { const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }
  const cache = {};
  function fuente(nombre) {
    if (cache[nombre]) return cache[nombre];
    const f = base64(window.U8G2_FUENTES[nombre]), s8 = (v) => (v > 127 ? v - 256 : v);
    return (cache[nombre] = {
      f, bits0: f[2], bits1: f[3], bW: f[4], bH: f[5], bX: f[6], bY: f[7], bD: f[8],
      upperA: (f[17] << 8) | f[18], lowerA: (f[19] << 8) | f[20],
    });
  }

  // lector de bits de una letra (de a poco, menos significativo primero, como la librería)
  function lector(f, pos) {
    let ptr = pos, bit = 0;
    const sin = (cnt) => {
      let val = f[ptr] >> bit, suma = bit + cnt;
      if (suma >= 8) { ptr++; val |= (f[ptr] << (8 - bit)); suma -= 8; }
      bit = suma;
      return val & ((1 << cnt) - 1);
    };
    const con = (cnt) => sin(cnt) - (1 << (cnt - 1));
    return { sin, con };
  }

  function crear() {
    const px = new Uint8Array(W * H);
    let color = 1, fnt = null;
    const u = {
      W, H, px, DRAW,
      setFont(n) { fnt = fuente(n); },
      setDrawColor(c) { color = c; },
      clearBuffer() { px.fill(0); },
      drawPixel(x, y) { if (x >= 0 && x < W && y >= 0 && y < H) px[y * W + x] = color; },
      drawHLine(x, y, len) { for (let i = 0; i < len; i++) u.drawPixel(x + i, y); },
      drawVLine(x, y, len) { for (let i = 0; i < len; i++) u.drawPixel(x, y + i); },
      drawBox(x, y, w, h) { for (let j = 0; j < h; j++) u.drawHLine(x, y + j, w); },
      drawFrame(x, y, w, h) { u.drawHLine(x, y, w); u.drawHLine(x, y + h - 1, w); u.drawVLine(x, y, h); u.drawVLine(x + w - 1, y, h); },
      drawLine(x1, y1, x2, y2) {
        let dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1), swap = false;
        if (dy > dx) { swap = true; [dx, dy] = [dy, dx]; [x1, y1] = [y1, x1]; [x2, y2] = [y2, x2]; }
        if (x1 > x2) { [x1, x2] = [x2, x1]; [y1, y2] = [y2, y1]; }
        let err = dx >> 1, y = y1; const paso = y2 > y1 ? 1 : -1;
        for (let x = x1; x <= x2; x++) {
          if (swap) u.drawPixel(y, x); else u.drawPixel(x, y);
          err -= dy; if (err < 0) { y += paso; err += dx; }
        }
      },
      drawCircle(x0, y0, rad, opt = DRAW.ALL) { circulo(x0, y0, rad, opt, false); },
      drawDisc(x0, y0, rad, opt = DRAW.ALL) { circulo(x0, y0, rad, opt, true); },
      drawXBM(x, y, w, h, bytes) { const ancho = (w + 7) >> 3; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if ((bytes[j * ancho + (i >> 3)] >> (i & 7)) & 1) u.drawPixel(x + i, y + j); },
      drawTriangle(x0, y0, x1, y1, x2, y2) { poligono([[x0, y0], [x1, y1], [x2, y2]]); },
    };

    function seccion(x, y, x0, y0, opt, disco) {
      if (!disco) {
        if (opt & DRAW.UPPER_RIGHT) { u.drawPixel(x0 + x, y0 - y); u.drawPixel(x0 + y, y0 - x); }
        if (opt & DRAW.UPPER_LEFT) { u.drawPixel(x0 - x, y0 - y); u.drawPixel(x0 - y, y0 - x); }
        if (opt & DRAW.LOWER_RIGHT) { u.drawPixel(x0 + x, y0 + y); u.drawPixel(x0 + y, y0 + x); }
        if (opt & DRAW.LOWER_LEFT) { u.drawPixel(x0 - x, y0 + y); u.drawPixel(x0 - y, y0 + x); }
      } else {
        if (opt & DRAW.UPPER_RIGHT) { u.drawVLine(x0 + x, y0 - y, y + 1); u.drawVLine(x0 + y, y0 - x, x + 1); }
        if (opt & DRAW.UPPER_LEFT) { u.drawVLine(x0 - x, y0 - y, y + 1); u.drawVLine(x0 - y, y0 - x, x + 1); }
        if (opt & DRAW.LOWER_RIGHT) { u.drawVLine(x0 + x, y0, y + 1); u.drawVLine(x0 + y, y0, x + 1); }
        if (opt & DRAW.LOWER_LEFT) { u.drawVLine(x0 - x, y0, y + 1); u.drawVLine(x0 - y, y0, x + 1); }
      }
    }
    function circulo(x0, y0, rad, opt, disco) {
      let f = 1 - rad, ddx = 1, ddy = -rad * 2, x = 0, y = rad;
      seccion(x, y, x0, y0, opt, disco);
      while (x < y) {
        if (f >= 0) { y--; ddy += 2; f += ddy; }
        x++; ddx += 2; f += ddx;
        seccion(x, y, x0, y0, opt, disco);
      }
    }

    // triángulo: el mismo recorrido por bordes que u8g2_polygon.c
    function poligono(lista) {
      const cnt = lista.length, inc = (i) => (i + 1 >= cnt ? 0 : i + 1), dec = (i) => (i - 1 < 0 ? cnt - 1 : i - 1);
      const pge = [{ sig: dec }, { sig: inc }];            // 0 = izquierda, 1 = derecha
      let maxY = lista[0][1], minY = lista[0][1]; pge[0].idx = 0;
      for (let i = 1; i < cnt; i++) {
        if (maxY < lista[i][1]) maxY = lista[i][1];
        if (minY > lista[i][1]) { pge[0].idx = i; minY = lista[i][1]; }
      }
      let total = maxY - minY; if (total === 0) return;
      pge[1].idx = pge[0].idx;
      for (const p of [pge[1], pge[0]]) { let i = p.idx; for (;;) { i = p.sig(i); if (lista[i][1] !== minY) break; p.idx = i; } }
      let noPlano = 1;
      if (lista[pge[0].idx][0] !== lista[pge[1].idx][0]) noPlano = 0;
      else { total--; if (total === 0) return; }
      const iniciar = (p) => {
        let i = p.idx; const x1 = lista[i][0], y1 = lista[i][1]; i = p.sig(i);
        const x2 = lista[i][0], y2 = lista[i][1]; p.idx = i;
        const dx = x2 - x1; p.h = y2 - y1; p.maxY = y2; p.y = y1; p.x = x1;
        if (dx >= 0) { p.dir = 1; p.err = 0; } else { p.dir = -1; p.err = 1 - p.h; }
        p.dxo = Math.trunc(dx / p.h); p.eo = Math.abs(dx) % p.h;
      };
      const proximo = (p) => {
        if (p.y >= p.maxY) return false;
        p.x += p.dxo; p.err += p.eo;
        if (p.err > 0) { p.x += p.dir; p.err -= p.h; }
        p.y++; return true;
      };
      const hline = () => {
        const x1 = pge[0].x, x2 = pge[1].x, y = pge[1].y;
        if (y < 0 || y >= H) return;
        if (x1 < x2) { if (x2 < 0 || x1 >= W) return; u.drawHLine(Math.max(0, x1), y, Math.min(W, x2) - Math.max(0, x1)); }
        else { if (x1 < 0 || x2 >= W) return; u.drawHLine(x2 < 0 ? 0 : x2, y, Math.min(W, x1) - (x2 < 0 ? 0 : x2)); }
      };
      iniciar(pge[0]); iniciar(pge[1]);
      if (noPlano) { proximo(pge[0]); proximo(pge[1]); }
      do {
        hline();
        while (!proximo(pge[0])) iniciar(pge[0]);
        while (!proximo(pge[1])) iniciar(pge[1]);
        total--;
      } while (total > 0);
    }

    /* ---------- texto ---------- */
    function datosLetra(cod) {                  // posición de la letra dentro de la fuente (o -1)
      if (cod > 255) return -1;
      const f = fnt.f; let p = 23;
      if (cod >= 97) p += fnt.lowerA; else if (cod >= 65) p += fnt.upperA;
      for (;;) {
        if (f[p + 1] === 0) return -1;
        if (f[p] === cod) return p + 2;
        p += f[p + 1];
      }
    }
    function codigos(s) { return Array.from(String(s), (c) => c.codePointAt(0)); }
    function ancho(cod) {                       // avance de la letra y datos para medir el último
      const p = datosLetra(cod); if (p < 0) return { dx: 0, w: 0, x: 0 };
      const r = lector(fnt.f, p), w = r.sin(fnt.bW); r.sin(fnt.bH);
      const x = r.con(fnt.bX); r.con(fnt.bY); return { dx: r.con(fnt.bD), w, x };
    }
    u.getUTF8Width = u.getStrWidth = (s) => {
      let suma = 0, ult = { dx: 0, w: 0, x: 0 };
      for (const c of codigos(s)) { ult = ancho(c); suma += ult.dx; }
      if (ult.w !== 0) suma += ult.w + ult.x - ult.dx;        // la última letra cuenta por su ancho real
      return suma;
    };
    function letra(x, y, cod) {                 // dibuja una letra con la base en `y`; devuelve el avance
      const p = datosLetra(cod); if (p < 0) return 0;
      const r = lector(fnt.f, p), gw = r.sin(fnt.bW), gh = r.sin(fnt.bH);
      const ox = r.con(fnt.bX), oy = r.con(fnt.bY), d = r.con(fnt.bD);
      if (gw > 0) {
        const tx = x + ox, ty = y - (gh + oy);
        let cx = 0, cy = 0;
        const corrida = (len, fg) => {
          let lx = cx, ly = cy, cnt = len;
          for (;;) {
            const resto = gw - lx; if (cnt < resto) break;
            if (fg) u.drawHLine(tx + lx, ty + ly, resto);
            cnt -= resto; lx = 0; ly++;
          }
          if (fg) u.drawHLine(tx + lx, ty + ly, cnt);
          lx += cnt; cx = lx; cy = ly;
        };
        for (;;) {
          const a = r.sin(fnt.bits0), b = r.sin(fnt.bits1);
          do { corrida(a, false); corrida(b, true); } while (r.sin(1) !== 0);
          if (cy >= gh) break;
        }
      }
      return d;
    }
    u.drawUTF8 = u.drawStr = (x, y, s) => { let dx = 0; for (const c of codigos(s)) dx += letra(x + dx, y, c); return dx; };
    u.setFontMode = () => {};
    return u;
  }
  window.U8g2 = { crear, DRAW };
})();
