#!/usr/bin/env python3
from __future__ import annotations

import contextlib
import http.server
import os
import socket
import subprocess
import sys
import threading
import webbrowser
from pathlib import Path


HOST = "127.0.0.1"
DEFAULT_PORT = 8000
MAX_PORT_ATTEMPTS = 200
SHUTDOWN_PATH = "/__shutdown"
SHUTDOWN_HEADER = "X-Local-Checklist-Shutdown"


def pick_port(start: int) -> int:
    port = start
    while port < start + MAX_PORT_ATTEMPTS:
        with contextlib.closing(socket.socket(socket.AF_INET, socket.SOCK_STREAM)) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind((HOST, port))
                return port
            except OSError:
                port += 1

    with contextlib.closing(socket.socket(socket.AF_INET, socket.SOCK_STREAM)) as sock:
        sock.bind((HOST, 0))
        return sock.getsockname()[1]


def open_browser(url: str) -> None:
    try:
        opened = webbrowser.open(url)
        if opened:
            return
    except Exception:
        pass

    if sys.platform == "darwin":
        subprocess.Popen(["open", url])
        return
    if sys.platform.startswith("win"):
        os.startfile(url)  # type: ignore[attr-defined]
        return
    subprocess.Popen(["xdg-open", url])


class LocalChecklistHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, directory: str | None = None, **kwargs) -> None:
        super().__init__(*args, directory=directory, **kwargs)

    def do_POST(self) -> None:
        if self.path != SHUTDOWN_PATH:
            self.send_error(404)
            return

        if self.headers.get(SHUTDOWN_HEADER) != "true":
            self.send_error(403)
            return

        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b'{"ok":true,"message":"Server shutting down"}')
        threading.Thread(target=self.server.shutdown, daemon=True).start()


def main() -> int:
    repo_root = Path(__file__).resolve().parent
    app_root = repo_root / "app"
    os.chdir(app_root)

    requested_port = int(os.environ.get("PORT", str(DEFAULT_PORT)))
    port = pick_port(requested_port)
    url = f"http://{HOST}:{port}"

    def handler(*args, **kwargs):
        return LocalChecklistHandler(*args, directory=str(app_root), **kwargs)

    with http.server.ThreadingHTTPServer((HOST, port), handler) as server:
        print(f"Local Checklist App running at {url}")
        print("Press Ctrl+C to stop.")
        open_browser(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nStopping server.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
