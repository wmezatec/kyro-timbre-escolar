# Corre todas las pruebas del firmware en la PC.   Uso:  python firmware/pruebas/correr.py [t1 t3 ...]
# Hace falta un compilador de C++20 (zig c++, clang++ o g++) y la librería ArduinoJson (Documents/Arduino/libraries).
import os, shutil, subprocess, sys, time

AQUI = os.path.dirname(os.path.abspath(__file__))
AJ = os.environ.get('ARDUINOJSON', os.path.expanduser('~/Documents/Arduino/libraries/ArduinoJson/src'))
cc = ['zig', 'c++'] if shutil.which('zig') else [shutil.which('clang++') or shutil.which('g++')]
subprocess.check_call([sys.executable, os.path.join(AQUI, 'extraer.py')])
todas = ['t1_fechas', 't2_programador', 't3_seguridad_rele', 't4_persistencia', 't5_api', 't6_calendario_botones', 't7_pin', 't8_remoto']
elegidas = [t for t in todas if not sys.argv[1:] or any(t.startswith(a) for a in sys.argv[1:])]
mal = 0
for t in elegidas:
    exe = os.path.join(AQUI, t + '.exe')
    r = subprocess.run(cc + ['-std=c++20', '-O1', '-fsanitize=undefined', '-fno-sanitize=float-cast-overflow', '-I' + AJ, '-I' + AQUI,
                             os.path.join(AQUI, t + '.cpp'), '-o', exe], capture_output=True, text=True)
    if r.returncode:
        print(t, 'NO COMPILA')
        print(r.stderr[:2000])
        mal += 1
        continue
    t0 = time.time()
    p = subprocess.run([exe], capture_output=True, text=True, encoding='utf-8', errors='replace')
    print(p.stdout.rstrip())
    print('   (%d s)' % (time.time() - t0))
    mal += p.returncode != 0
    os.remove(exe)
print()
print('Pruebas con fallas:', mal)
