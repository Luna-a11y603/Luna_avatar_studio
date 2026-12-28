# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Server protection checks."""
import http.client
import json
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import server


class Upstream(BaseHTTPRequestHandler):
    hits = []

    def do_POST(self):
        self.rfile.read(int(self.headers['Content-Length']))
        self.hits.append(self.path)
        if self.path == '/redirect':
            self.send_response(302)
            self.send_header('Location', '/elsewhere')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        self.send_response(200)
        self.send_header('Content-Type', 'audio/wav')
        self.send_header('Content-Length', '4')
        self.end_headers()
        self.wfile.write(b'RIFF')

    do_GET = do_POST

    def log_message(self, *args):
        pass


def start(test, httpd):
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    test.addCleanup(httpd.server_close)
    test.addCleanup(httpd.shutdown)
    return httpd.server_address[1]


class ServerTest(unittest.TestCase):
    def setUp(self):
        patch = mock.patch.object(server.StudioRequestHandler, 'log_message', lambda *a: None)
        patch.start()
        self.addCleanup(patch.stop)
        Upstream.hits.clear()
        self.upstream = f'http://127.0.0.1:{start(self, HTTPServer(("127.0.0.1", 0), Upstream))}'
        self.port = start(self, server.ReusableTCPServer(
            ('127.0.0.1', 0), server.StudioRequestHandler, ['studio.example'],
            [self.upstream + '/v1/audio/speech', self.upstream + '/redirect']))

    def ask(self, method, path, body=None, **headers):
        headers = {k.replace('_', '-'): v for k, v in headers.items()}
        if body is not None:
            headers.setdefault('Content-Type', 'application/json')
            body = json.dumps(body).encode()
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.request(method, path, body, headers)
            res = conn.getresponse()
            return res.status, res.read()
        finally:
            conn.close()

    def test_hosts(self):
        self.assertEqual(self.ask('GET', '/api/health')[0], 200)
        self.assertEqual(self.ask('GET', '/', Host='localhost:8765')[0], 200)
        self.assertEqual(self.ask('GET', '/', Host='studio.example')[0], 200)
        for method in ('GET', 'HEAD', 'POST'):
            self.assertEqual(self.ask(method, '/api/health', Host='evil.example')[0], 403)

    def test_files_outside_are_hidden(self):
        for method in ('GET', 'HEAD'):
            self.assertEqual(self.ask(method, '/../server.py')[0], 403)
            self.assertEqual(self.ask(method, '/assets/../../../../../etc/hosts')[0], 403)
            self.assertEqual(self.ask(method, '/app.js')[0], 200)

    def test_bad_requests(self):
        cases = [
            (403, {}, {'Origin': 'https://evil.example'}),
            (403, {}, {'Origin': 'null'}),
            (415, {}, {'Content_Type': 'text/plain'}),
            (400, [], {}),
            # Only claim the size: the server answers and closes before a real body is through.
            (413, {}, {'Content_Length': str(server.MAX_BODY_BYTES + 1)}),
        ]
        for status, body, headers in cases:
            with self.subTest(status=status, headers=headers):
                self.assertEqual(self.ask('POST', '/api/tts', body, **headers)[0], status)
        self.assertEqual(self.ask('POST', '/api/other', {})[0], 404)
        self.assertEqual(Upstream.hits, [])

    def test_tts(self):
        def tts(path, **headers):
            return self.ask('POST', '/api/tts', {'endpoint': self.upstream + path, 'payload': {}}, **headers)
        self.assertEqual(tts('/v1/audio/speech'), (200, b'RIFF'))
        self.assertEqual(tts('/api/login')[0], 403)
        self.assertEqual(tts('/v1/audio/speech', Origin='https://evil.example')[0], 403)
        self.assertEqual(tts('/redirect')[0], 502)
        self.assertEqual(Upstream.hits, ['/v1/audio/speech', '/redirect'])


if __name__ == '__main__':
    unittest.main()
