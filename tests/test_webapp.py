"""Exercise the loopback API without downloading weights."""
from http.client import HTTPConnection
from threading import Thread

import pytest

from livesynth.webapp import Studio, ThreadingHTTPServer


@pytest.fixture
def studio():
    with ThreadingHTTPServer(("127.0.0.1", 0), Studio) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield HTTPConnection(*server.server_address, timeout=10)
        finally:
            server.shutdown()
            thread.join()


def test_assets(studio):
    for name in ("", "studio.js", "style.css", "formats.js", "keyboard_acoustic_004.wav"):
        studio.request("GET", "/" + name)
        response = studio.getresponse()
        assert response.status == 200
        data = response.read()
        assert data
        if not name:
            assert b"data-engine=" in data
    studio.request("GET", "/../webapp.py")
    assert studio.getresponse().status == 404


def test_loopback_requests(studio):
    studio.request("POST", "/render", b"", {"Origin": "https://example.com", "X-LiveSynth": "1"})
    assert studio.getresponse().status == 403
    headers = {"Origin": f"http://127.0.0.1:{studio.port}", "X-LiveSynth": "1", "X-Format": "bad"}
    studio.request("POST", "/render", b"", headers)
    assert studio.getresponse().status == 400


def test_stem_request(studio, monkeypatch):
    from livesynth import webapp
    from types import SimpleNamespace

    monkeypatch.setenv("LIVESYNTH_STEM_PYTHON", webapp.sys.executable)

    def run(args, input, **kwargs):
        assert args[1].endswith("stems.py")
        assert len(input) == webapp.MAX_FRAMES * 8
        return SimpleNamespace(returncode=0, stdout=bytes(len(input) * 3))

    monkeypatch.setattr(webapp.subprocess, "run", run)
    headers = {"Origin": f"http://127.0.0.1:{studio.port}", "X-LiveSynth": "1"}
    studio.request("POST", "/stems", bytes(120 * 48000 * 8), headers)
    response = studio.getresponse()
    assert response.status == 200
    assert len(response.read()) == 6 * 120 * 48000 * 4
    with pytest.raises(ValueError):
        webapp.isolate(bytes(120 * 48000 * 8 + 8))
    with pytest.raises(ValueError):
        webapp.isolate(bytes(128))


def test_stereo_import(studio, monkeypatch):
    from livesynth import youtube
    import numpy as np
    import io
    import soundfile as sf

    def clip(url, start, *, duration, stereo):
        assert start == 4 and duration == 120 and stereo
        return np.zeros((5760000, 2), dtype=np.float32), 48000

    monkeypatch.setattr(youtube, "reference", clip)
    headers = {"Origin": f"http://127.0.0.1:{studio.port}", "X-LiveSynth": "1"}
    studio.request("POST", "/youtube", b'{"url":"test","start":4}', headers)
    response = studio.getresponse()
    assert response.status == 200
    info = sf.info(io.BytesIO(response.read()))
    assert info.duration == 120 and info.channels == 2
