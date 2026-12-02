"""Mete la página (web/) adentro del firmware.

Comprime cada archivo con gzip y escribe firmware/timbre/webdata.h. Las fuentes se achican a las letras que usa
el español (la Archivo completa pesa 658 KB y no entra). Hay que volver a correrlo cada vez que cambie algo en web/.

Uso:  python firmware/empaquetar.py
"""
import gzip
import io
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

RAIZ = Path(__file__).resolve().parent.parent
WEB = RAIZ / 'web'
SALIDA = RAIZ / 'firmware' / 'timbre' / 'webdata.h'

# letras del español, números, signos y los símbolos que usa la página
UNICODES = list(range(0x20, 0x7F)) + list(range(0xA0, 0x100)) + [0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2192, 0x2212, 0x00D7]

MIME = {'.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
        '.ttf': 'font/ttf', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'}


def achicar_fuente(ruta: Path) -> bytes:
    opciones = subset.Options()
    opciones.layout_features = ['*']
    opciones.notdef_outline = True
    opciones.name_IDs = [1, 2, 3, 4, 6]
    fuente = TTFont(ruta)
    sub = subset.Subsetter(opciones)
    sub.populate(unicodes=UNICODES)
    sub.subset(fuente)
    salida = io.BytesIO()
    fuente.save(salida)
    return salida.getvalue()


def main() -> int:
    archivos = []
    for p in sorted(WEB.rglob('*')):
        if not p.is_file() or p.suffix.lower() not in MIME:
            continue
        datos = achicar_fuente(p) if p.suffix.lower() == '.ttf' else p.read_bytes()
        gz = gzip.compress(datos, 9, mtime=0)
        archivos.append(('/' + p.relative_to(WEB).as_posix(), MIME[p.suffix.lower()], gz, len(datos)))

    lineas = ['// Generado por firmware/empaquetar.py: no se edita a mano. La página (web/) comprimida con gzip.', '#pragma once', '#include <Arduino.h>', '']
    for i, (ruta, mime, gz, orig) in enumerate(archivos):
        lineas.append(f'// {ruta}  ({orig} -> {len(gz)} bytes)')
        cuerpo = ','.join(str(b) for b in gz)
        lineas.append(f'static const uint8_t WEB_{i}[] PROGMEM = {{{cuerpo}}};')
    lineas += ['', 'struct ArchivoWeb { const char* ruta; const char* mime; const uint8_t* datos; size_t largo; };',
               'static const ArchivoWeb ARCHIVOS_WEB[] = {']
    for i, (ruta, mime, gz, orig) in enumerate(archivos):
        lineas.append(f'  {{"{ruta}", "{mime}", WEB_{i}, {len(gz)}}},')
    lineas += ['};', f'static const size_t N_ARCHIVOS_WEB = {len(archivos)};', '']
    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    SALIDA.write_text('\n'.join(lineas), encoding='utf-8', newline='\n')

    total = sum(len(g) for _, _, g, _ in archivos)
    for ruta, _, gz, orig in archivos:
        print(f'{ruta:34} {orig:>8} -> {len(gz):>7}')
    print(f'Total comprimido: {total / 1024:.0f} KB  ->  {SALIDA.relative_to(RAIZ)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
