import io
import re
import sys
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit


SHARE_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")


class PublicGameHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_head(self):
        try:
            path = urlsplit(self.path).path
            decoded_path = unquote(path, errors="strict")
        except (UnicodeError, ValueError):
            self.send_error(HTTPStatus.NOT_FOUND)
            return None

        if path == "/healthz":
            body = b"ok\n"
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            return io.BytesIO(body)

        # The shared root contains only published directories, installed by an atomic rename.
        raw_segments = path.split("/")
        if len(raw_segments) < 3 or raw_segments[0] or not SHARE_ID.fullmatch(raw_segments[1]):
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        if "\0" in decoded_path or any(segment in {".", ".."} for segment in decoded_path.split("/")):
            self.send_error(HTTPStatus.NOT_FOUND)
            return None

        share = Path(self.directory) / raw_segments[1]
        if share.is_symlink() or not share.is_dir():
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        try:
            requested = Path(self.translate_path(self.path)).resolve()
            if not requested.is_relative_to(share.resolve()):
                self.send_error(HTTPStatus.NOT_FOUND)
                return None
        except (OSError, RuntimeError):
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        return super().send_head()

    def list_directory(self, path):
        self.send_error(HTTPStatus.NOT_FOUND)
        return None


if __name__ == "__main__":
    shared, port = sys.argv[1:]
    handler = partial(PublicGameHandler, directory=shared)
    with ThreadingHTTPServer(("0.0.0.0", int(port)), handler) as server:
        print(server.server_port, flush=True)
        server.serve_forever()
