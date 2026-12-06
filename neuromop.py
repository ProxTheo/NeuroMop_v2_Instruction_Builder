"""Launch the offline NeuroMoP v2 instruction builder with a local Python server."""

import argparse
import json
import sys
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from protocol import catalog, encode
from pixel_batch import pixel_catalog, export_pixels

ROOT = Path(__file__).resolve().parent
ASSETS = {
    "/": ("ui/index.html", "text/html"),
    "/workbench.css": ("ui/workbench.css", "text/css"),
    "/workbench.js": ("ui/workbench.js", "text/javascript"),
    "/pixels": ("ui/pixels.html", "text/html"),
    "/pixels.css": ("ui/pixels.css", "text/css"),
    "/pixels.js": ("ui/pixels.js", "text/javascript"),
    "/operations.md": ("operations.md", "text/plain"),
}


class WorkbenchHandler(BaseHTTPRequestHandler):
    def send_content(self, status, data, mime, filename=None):
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def send_json(self, status, obj):
        self.send_content(status, json.dumps(obj, ensure_ascii=False).encode(), "application/json")

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/catalog":
            self.send_json(200, catalog())
        elif path == "/api/pixels":
            self.send_json(200, pixel_catalog())
        elif path in ASSETS:
            file, mime = ASSETS[path]
            self.send_content(200, (ROOT / file).read_bytes(), mime)
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path not in ("/api/encode", "/api/pixels/export"):
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 1 <= length <= 16384:
                raise ValueError("Invalid command request size.")
            req = json.loads(self.rfile.read(length))
            if not isinstance(req, dict):
                raise ValueError("Expected a command object.")
            if self.path == "/api/pixels/export":
                filename, body, mime = export_pixels(req)
                self.send_content(200, body, mime, filename)
                return
            result = encode(req.get("code"), req.get("values"), req.get("global_pixel"))
        except (ValueError, UnicodeError) as error:
            self.send_json(400, {"error": str(error)})
            return
        self.send_json(200, result)

    def log_message(self, *_):
        pass


def main(start_path="/", title="NeuroMoP v2 instruction builder"):
    parser = argparse.ArgumentParser(description=title)
    parser.add_argument("--port", type=int, default=0, help="local port (default: choose an available port)")
    parser.add_argument("--no-browser", action="store_true", help="print the local address without opening a browser")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("--port must be between 0 and 65535")
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), WorkbenchHandler)
    except OSError as error:
        parser.exit(1, f"Could not open the local server: {error}\n")
    with server:
        url = f"http://127.0.0.1:{server.server_port}{start_path}"
        print(f"{title}\n\n  {url}\n\nKeep this terminal open. Press Ctrl+C to quit.", flush=True)
        if not args.no_browser:
            try:
                webbrowser.open(url, new=1)
            except webbrowser.Error:
                print("Open the address above in your browser.", file=sys.stderr)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
