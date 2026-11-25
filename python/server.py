"""Small localhost HTTP service exposing the versioned analyzer contract."""

from __future__ import annotations

import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from analyzer import analyze_frame
from frame_extractor import extract_frame


class AnalyzerHandler(BaseHTTPRequestHandler):
    server_version = "UnscriptedColor/1.0"

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self._cors_headers()
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            self._json(200, {"ok": True, "schema_version": "1.0"})
        else:
            self._json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/v1/analyze":
            self._json(404, {"ok": False, "error": "Not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            media_path = str(payload["media_path"])
            timestamp = float(payload.get("timestamp_seconds", 7.0))
            frame = extract_frame(media_path, timestamp)
            result = analyze_frame(frame)
            result.update({"ok": True, "media_path": media_path,
                           "timestamp_seconds": timestamp})
            self._json(200, result)
        except Exception as error:  # Return structured errors to the panel.
            self._json(422, {"ok": False, "error": str(error), "schema_version": "1.0"})

    def log_message(self, format_string: str, *args) -> None:
        print(f"[color-engine] {format_string % args}")

    def _cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")

    def _json(self, status: int, payload: dict) -> None:
        encoded = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self._cors_headers()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)


def main() -> None:
    parser = argparse.ArgumentParser(description="Unscripted deterministic color analyzer")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    server = ThreadingHTTPServer((args.host, args.port), AnalyzerHandler)
    print(f"Unscripted color engine listening on http://{args.host}:{args.port}")
    server.serve_forever()


if __name__ == "__main__":
    main()

