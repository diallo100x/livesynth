"""Loopback-only LiveSynth web studio. No uploaded clips are persisted."""
import argparse
import functools
import io
import json
import mimetypes
import os
import subprocess
import sys
import tempfile
import threading
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.util import find_spec
from pathlib import Path

import numpy as np
import soundfile as sf

from .stems import MAX_FRAMES, SOURCES

ASSETS = Path(__file__).with_name("web")
RENDER = threading.Lock()


def stem_python():
    configured = os.getenv("LIVESYNTH_STEM_PYTHON")
    if configured:
        return configured if Path(configured).is_file() else None
    return sys.executable if find_spec("demucs") else None


def isolate(data):
    if len(data) % 8 or not 96000 <= len(data) <= MAX_FRAMES * 8:
        raise ValueError("Select between 0.25 and 120 seconds.")
    executable = stem_python()
    if not executable:
        raise RuntimeError("Install the stems extra or set LIVESYNTH_STEM_PYTHON.")
    worker = Path(__file__).with_name("stems.py")
    result = subprocess.run([executable, str(worker)], input=data, capture_output=True, timeout=900)
    if result.returncode or len(result.stdout) != len(data) // 2 * len(SOURCES):
        detail = result.stderr.decode(errors="replace").strip().splitlines()
        raise RuntimeError("Demucs separation failed. " + (detail[-1][:240] if detail else "Check the model."))
    return result.stdout


@functools.lru_cache(maxsize=1)
def model():
    from .synth import LiveSynth
    return LiveSynth.from_pretrained()


def render(data, fmt, preset, sustain):
    if fmt not in ("sf2", "sfz", "dna.json", "playable.json"):
        raise ValueError("Select an instrument format.")
    synth = model()
    if preset:
        timbre = synth.preset(preset)
    else:
        samples = np.frombuffer(data, "<f4")
        if not 480 <= len(samples) <= MAX_FRAMES or not np.isfinite(samples).all():
            raise ValueError("Choose up to 120 seconds of audio.")
        timbre = synth.embed_audio(samples.copy(), sr=48000)
    with tempfile.TemporaryDirectory() as folder:
        dest = Path(folder, "Instrument." + fmt)
        synth.export_instrument(timbre, dest, sustain=sustain, low=48, high=84)
        if fmt != "sfz":
            return dest.read_bytes()
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as archive:
            for file in Path(folder).rglob("*"):
                if file.is_file():
                    archive.write(file, file.relative_to(folder))
        return out.getvalue()


class Studio(BaseHTTPRequestHandler):
    def send_data(self, data, mime, status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(data)

    def allowed(self):
        port = self.server.server_port
        return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

    def do_GET(self):
        if not self.allowed():
            return self.send_error(403)
        name = self.path.split("?")[0][1:] or "index.html"
        path = ASSETS / name
        if name != path.name or not path.is_file() or path.is_symlink():
            return self.send_error(404)
        data = path.read_bytes()
        if name == "index.html":
            encoder = all(find_spec(p) for p in ("laion_clap", "huggingface_hub", "torchvision"))
            mode = b"full" if encoder else b"preset"
            stems = ",".join(SOURCES).encode() if stem_python() else b""
            data = data.replace(b"<body>", b'<body data-engine="' + mode + b'" data-stems="' + stems + b'">')
        self.send_data(data, mimetypes.guess_type(name)[0] or "application/octet-stream")

    def do_POST(self):
        if (not self.allowed() or self.headers.get("Origin") != "http://" + self.headers["Host"]
                or self.headers.get("X-LiveSynth") != "1"):
            return self.send_error(403)
        if self.path not in ("/youtube", "/render", "/stems"):
            return self.send_error(404)
        try:
            size = int(self.headers.get("Content-Length", "-1"))
            limit = {"/stems": MAX_FRAMES * 8, "/render": MAX_FRAMES * 4, "/youtube": 8192}
            if not 0 <= size <= limit[self.path]:
                return self.send_error(413)
            data = self.rfile.read(size)
            if not RENDER.acquire(blocking=False):
                return self.send_data(b"Another job is running. Try again shortly.", "text/plain", 409)
            try:
                if self.path == "/stems":
                    result = isolate(data)
                elif self.path == "/youtube":
                    from .youtube import reference
                    req = json.loads(data)
                    audio, rate = reference(req["url"], float(req["start"]), duration=120, stereo=True)
                    out = io.BytesIO()
                    sf.write(out, audio, rate, format="WAV")
                    result = out.getvalue()
                else:
                    result = render(data, self.headers["X-Format"], self.headers.get("X-Preset"),
                                    self.headers.get("X-Sustain") == "1")
            finally:
                RENDER.release()
        except Exception as exc:
            return self.send_data(str(exc).encode()[:500], "text/plain; charset=utf-8", 400)
        self.send_data(result, "audio/wav" if self.path == "/youtube" else "application/octet-stream")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=7860)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Studio) as server:
        print(f"LiveSynth studio at http://127.0.0.1:{server.server_port}/", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
