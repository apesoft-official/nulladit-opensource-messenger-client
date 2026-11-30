"""Serve the built site with its generated security policy enforced in browser CI."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys

scope, *lines = Path("dist/_headers").read_text().splitlines()
assert scope == "/*"
headers = [line.strip().split(": ", 1) for line in lines if line.strip()]


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        for name, value in headers:
            self.send_header(name.removesuffix("-Report-Only"), value)
        super().end_headers()


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), partial(Handler, directory="dist")).serve_forever()
