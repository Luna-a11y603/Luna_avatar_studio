# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Server protection checks."""
import http.client
import json
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import server


class Upstream(BaseHTTPRequestHandler):
    hits, bodies = [], []
    heard = '靴を\n買った。'

    def do_POST(self):
        self.bodies.append(self.rfile.read(int(self.headers['Content-Length'])))
        self.hits.append(self.path)
        if self.path == '/redirect':
            self.send_response(302)
            self.send_header('Location', '/elsewhere')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        body = b'RIFF'
        if self.path.endswith('transcriptions'):
            body = json.dumps({'text': 'language Japanese<asr_text>' + self.heard}).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'audio/wav')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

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
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name).resolve()
        patch = mock.patch.object(server.StudioRequestHandler, 'log_message', lambda *a: None)
        patch.start()
        self.addCleanup(patch.stop)
        Upstream.hits.clear()
        self.upstream = f'http://127.0.0.1:{start(self, HTTPServer(("127.0.0.1", 0), Upstream))}'
        self.httpd = server.ReusableTCPServer(
            ('127.0.0.1', 0), server.StudioRequestHandler, ['studio.example'],
            [self.upstream + '/v1/audio/speech', self.upstream + '/redirect'])
        self.port = start(self, self.httpd)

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

    def test_lines(self):
        lines = self.tmp / 'lines'
        (lines / 'someone/voice').mkdir(parents=True)
        for name in ('lines.json', 'spec.json', '口調とペルソナ.md', 'voice/head_01.wav', 'voice/notes.txt'):
            (lines / 'someone' / name).write_text('{}')
        with mock.patch.object(server, 'LINES_DIR', lines):
            self.assertEqual(json.loads(self.ask('GET', '/api/lines')[1])['models'], ['someone'])
            for path in ('lines.json', 'voice/head_01.wav'):
                self.assertEqual(self.ask('GET', '/lines/someone/' + path), (200, b'{}'))
            for path in ('', 'zones.json', 'spec.json', '%E5%8F%A3%E8%AA%BF%E3%81%A8%E3%83%9A%E3%83%AB%E3%82%BD%E3%83%8A.md',
                         'voice/', 'voice/notes.txt', '../../rig.json', '%2e%2e/rig.json', 'voice/../spec.json'):
                self.assertNotEqual(self.ask('GET', '/lines/someone/' + path)[0], 200, path)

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

    def test_stt(self):
        def stt(audio=b'RIFF\x00\xffsound', kind='audio/wav', **headers):
            conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
            try:
                conn.request('POST', '/api/stt', audio, {'Content-Type': kind, **headers})
                res = conn.getresponse()
                return res.status, json.loads(res.read())
            finally:
                conn.close()
        self.assertEqual(stt()[0], 503)
        self.assertFalse(json.loads(self.ask('GET', '/api/health')[1])['stt'])
        self.httpd.stt_endpoint = self.upstream + '/v1/audio/transcriptions'
        self.assertTrue(json.loads(self.ask('GET', '/api/health')[1])['stt'])
        self.assertEqual(stt(), (200, {'ok': True, 'text': '靴を 買った。'}))
        sent = Upstream.bodies[-1]
        with mock.patch.object(Upstream, 'heard', '。'):
            self.assertEqual(stt()[1]['text'], '')
        for part in (b'name="language"\r\n\r\nja\r\n', b'filename="speech.wav"', b'\r\n\r\nRIFF\x00\xffsound\r\n--'):
            self.assertIn(part, sent)
        self.assertNotIn(b'name="model"', sent)
        self.assertEqual(stt(Origin='https://evil.example')[0], 403)
        self.assertEqual(stt(kind='text/plain')[0], 415)
        self.assertEqual(stt(b'hello')[0], 400)
        self.assertEqual(Upstream.hits, ['/v1/audio/transcriptions'] * 2)
        self.httpd.stt_endpoint = self.upstream + '/redirect'
        self.assertEqual(stt()[0], 502)


if __name__ == '__main__':
    unittest.main()
