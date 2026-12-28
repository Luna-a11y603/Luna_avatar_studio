#!/usr/bin/env python3
# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""
Luna Avatar Studio local server.
Serves web/ and assets/ and relays speech requests to TTS endpoints allowed at startup.
"""

from __future__ import annotations

import argparse
import http.server
import json
import mimetypes
import os
import socketserver
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

ROOT_DIR = Path(__file__).resolve().parent
WEB_DIR = ROOT_DIR / "web"
ASSETS_DIR = ROOT_DIR / "assets"
LOCAL_HOSTS = ("127.0.0.1", "localhost", "::1")
MAX_BODY_BYTES = 1024 * 1024


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


# A redirect must not lead the proxy away from the allowed endpoint.
_TTS_OPENER = urllib.request.build_opener(_NoRedirect())


class StudioRequestHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".png": "image/png",
        ".svg": "image/svg+xml",
        ".wav": "audio/wav",
        ".mp3": "audio/mpeg",
        ".ogg": "audio/ogg",
        ".webm": "video/webm",
    }

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def parse_request(self) -> bool:
        if not super().parse_request():
            return False
        # Rejecting unknown names keeps a site from reaching this server through DNS rebinding.
        try:
            host = urlparse("//" + self.headers.get("Host", "")).hostname
        except ValueError:
            host = None
        if host not in self.server.allowed_hosts:
            self.send_error(403, "Host not allowed")
            return False
        return True

    def translate_path(self, path: str) -> str:
        parsed = urlparse(path).path
        if parsed == "/" or parsed == "":
            return str(WEB_DIR / "index.html")
        if parsed.startswith("/assets/"):
            rel = parsed[len("/assets/"):].lstrip("/")
            return str((ASSETS_DIR / rel).resolve())
        rel = parsed.lstrip("/")
        return str((WEB_DIR / rel).resolve())

    def do_GET(self) -> None:
        parsed = urlparse(self.path).path
        if parsed == "/api/health":
            self._send_json(200, {
                "ok": True,
                "studio": "luna-avatar-studio",
                "tts_endpoints": self.server.tts_endpoints,
            })
            return
        if parsed == "/api/parts":
            parts_dir = ASSETS_DIR / "parts"
            files = sorted(p.name for p in parts_dir.glob("*.png")) if parts_dir.exists() else []
            self._send_json(200, {"ok": True, "parts": files})
            return
        super().do_GET()

    def send_head(self):
        # Shared by GET and HEAD. Ensure resolved path stays within WEB_DIR or ASSETS_DIR
        target = Path(self.translate_path(self.path))
        if not (self._is_within(target, WEB_DIR) or self._is_within(target, ASSETS_DIR)):
            self.send_error(403, "Forbidden")
            return None
        return super().send_head()

    def do_POST(self) -> None:
        parsed = urlparse(self.path).path
        if parsed == "/api/tts":
            self._handle_tts_proxy()
            return
        self._send_json(404, {"ok": False, "error": "Not found"})

    def _read_json(self) -> dict | None:
        """Return the JSON body of a same-origin request, or answer with an error and return None."""
        origin = self.headers.get("Origin")
        if origin is not None and urlparse(origin).netloc.lower() != self.headers.get("Host", "").lower():
            self._send_json(403, {"ok": False, "error": "別のサイトからの操作は受け付けません"})
            return None
        # Browsers must preflight this type, so another site cannot send it silently.
        if self.headers.get_content_type() != "application/json":
            self._send_json(415, {"ok": False, "error": "Content-Type は application/json にしてください"})
            return None
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            length = -1
        if length < 0:
            self._send_json(411, {"ok": False, "error": "Content-Length が必要です"})
            return None
        if length > MAX_BODY_BYTES:
            self._send_json(413, {"ok": False, "error": "データが大きすぎます"})
            return None
        try:
            data = json.loads(self.rfile.read(length))
        except ValueError:
            data = None
        if not isinstance(data, dict):
            self._send_json(400, {"ok": False, "error": "JSON の形式が違います"})
            return None
        return data

    def _handle_tts_proxy(self) -> None:
        """
        Proxy OpenAI-compatible /v1/audio/speech calls
        to avoid browser CORS restrictions. Only endpoints given with --tts-endpoint are reachable.
        Expected JSON body:
          {
            "endpoint": "http://<tts-host>:<port>/v1/audio/speech",
            "api_key": "",
            "payload": { "model": "...", "input": "こんにちは", "voice": "...", "response_format": "wav" }
          }
        """
        body = self._read_json()
        if body is None:
            return
        endpoint = str(body.get("endpoint", "")).strip()
        if endpoint not in self.server.tts_endpoints:
            self._send_json(403, {"ok": False, "error": "許可されていない接続先です。server.py を --tts-endpoint <URL> 付きで起動してください"})
            return
        try:
            payload = body.get("payload", {})
            api_key = str(body.get("api_key", "")).strip()

            req_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            headers = {"Content-Type": "application/json"}
            if api_key:
                headers["Authorization"] = f"Bearer {api_key}"

            req = urllib.request.Request(endpoint, data=req_bytes, headers=headers, method="POST")
            with _TTS_OPENER.open(req, timeout=90) as resp:
                audio_bytes = resp.read()
                content_type = resp.headers.get("Content-Type", "audio/wav")
        except urllib.error.HTTPError as exc:
            # A refused redirect also lands here; report it as an upstream failure.
            status = exc.code if exc.code >= 400 else 502
            err_body = exc.read().decode("utf-8", errors="replace")
            self._send_json(status, {"ok": False, "error": f"Upstream HTTP {exc.code}: {err_body[:400]}"})
            return
        except Exception as exc:
            self._send_json(502, {"ok": False, "error": f"TTS proxy failed: {exc}"})
            return
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(audio_bytes)))
        self.end_headers()
        self.wfile.write(audio_bytes)

    def _send_json(self, status: int, data: dict) -> None:
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    @staticmethod
    def _is_within(path: Path, root: Path) -> bool:
        try:
            path.resolve().relative_to(root.resolve())
            return True
        except ValueError:
            return False

    def log_message(self, format: str, *args) -> None:
        # Keep console output clean
        if args and str(args[0]).startswith(("POST", "GET /api/")):
            try:
                super().log_message(format, *args)
            except OSError:
                # A detached terminal must not interrupt API responses.
                pass


class ReusableTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    # A page asks for every part at once; the default queue of 5 drops some of them.
    request_queue_size = 128

    def __init__(self, address, handler, allowed_hosts=(), tts_endpoints=()):
        self.allowed_hosts = {h.lower() for h in (*LOCAL_HOSTS, *allowed_hosts)}
        self.tts_endpoints = list(tts_endpoints)
        super().__init__(address, handler)


def tts_url(value: str) -> str:
    url = urlparse(value)
    if url.scheme not in ("http", "https") or not url.hostname:
        raise argparse.ArgumentTypeError("http:// か https:// の URL を指定してください")
    return value


def main() -> None:
    parser = argparse.ArgumentParser(description="Luna Avatar Studio Server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--allow-host", action="append", default=[], metavar="NAME",
                        help="ブラウザで開くホスト名を追加で許可する（例: VPN 内での名前）")
    parser.add_argument("--tts-endpoint", action="append", default=[], type=tts_url, metavar="URL",
                        help="TTS の接続先として許可する URL（複数指定可）")
    args = parser.parse_args()

    os.chdir(ROOT_DIR)
    with ReusableTCPServer(
        (args.host, args.port), StudioRequestHandler, [args.host, *args.allow_host], args.tts_endpoint
    ) as httpd:
        print(f"Luna Avatar Studio running at http://{args.host}:{args.port}")
        print(f"OBS Clean Mode:              http://{args.host}:{args.port}/?obs=1&bg=green")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down.")


if __name__ == "__main__":
    main()
