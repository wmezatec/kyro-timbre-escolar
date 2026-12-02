"""Servidor local para el simulador. Igual que `python -m http.server`, pero le dice al navegador que no guarde
copias, así siempre ve la última versión de los archivos. Sirve la carpeta del proyecto en el puerto 8765."""
import http.server
import os
import socketserver

os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))


class SinCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(('127.0.0.1', 8765), SinCache) as servidor:
    servidor.serve_forever()
