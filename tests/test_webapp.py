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
