import base64
import json
import struct

import numpy as np
import pytest

from livesynth.sampler import export_instrument, sample_instrument, write_instrument


class Tone:
    sample_rate = 48000

    def timbre(self, name):
        return name

    def render(self, notes, name, tail, seed):
        _, hold, root, velocity = notes[0]
        t = np.arange(int((hold + tail) * self.sample_rate)) / self.sample_rate
        phase = 2 * np.pi * 440 * 2 ** ((root - 69) / 12) * t
        env = np.exp(-30 * t) if name == "pluck" else np.exp(-20 * np.maximum(t - hold, 0))
        return env * (.6 * np.sin(phase) + .3 * np.sin(2 * phase)) * velocity / 127


def test_dna(tmp_path):
    zones = sample_instrument(Tone(), "tone", low=69, high=72, hold=1.)
    path = tmp_path / "Keys.dna.json"
    write_instrument(path, 48000, zones)
    doc = json.loads(path.read_text())
    assert doc["format"] == "instrument-dna-reflection"
    assert doc["name"] == "Keys"
    assert [a["midi"] for a in doc["anchors"]] == [69, 72]
    params = doc["anchors"][0]["parameters"]
    assert params["harmonicAmplitudes"]["model"][:2] == pytest.approx([1., .5], abs=.03)
    assert .2 < params["releaseSeconds"]["model"] < .26
    assert "audio" not in doc

    path = tmp_path / "Keys.playable.json"
    write_instrument(path, 48000, zones)
    comparison = json.loads(path.read_text())
    assert comparison["format"] == "instrument-dna-playable-comparison"
    audio = comparison["audio"]
    assert len(audio) == 2
    assert audio[0]["sampleRate"] == 48000
    decoded = np.frombuffer(base64.b64decode(audio[0]["channels"][0]), "<f4")
    np.testing.assert_array_equal(decoded, np.frombuffer(zones[1].pcm, "<i2") / 32768.)


def test_playable_limits(tmp_path):
    path = tmp_path / "Existing.playable.json"
    path.write_text("previous")
    with pytest.raises(ValueError, match="15 seconds"):
        export_instrument(Tone(), "tone", path, low=69, high=69, hold=15)
    assert path.read_text() == "previous"


def test_loop_headers(tmp_path):
    zones = sample_instrument(Tone(), "tone", low=69, high=72, hold=1.,
                              velocities=(75,), sustain=True)
    a, b = zones[1].loop
    assert 0 < a < b < 48000
    pcm = np.frombuffer(zones[1].pcm, "<i2")
    assert abs(int(pcm[b - 1]) - int(pcm[a - 1])) < 4
    path = tmp_path / "Keys.sfz"
    write_instrument(path, 48000, zones)
    assert f"loop_mode=loop_sustain loop_start={a} loop_end={b - 1}" in path.read_text().splitlines()[1]
    path = path.with_suffix(".sf2")
    write_instrument(path, 48000, zones)
    data = path.read_bytes()
    base = len(zones[0].pcm) // 2 + 46
    assert struct.unpack_from("<II", data, data.index(b"shdr") + 8 + 46 + 28) == (base+a, base+b)
    assert struct.unpack_from("<HHHH", data, data.index(b"igen") + 8 + 20 + 12) == (54, 3, 53, 1)


@pytest.mark.parametrize("name,hold,enabled", [("pluck", 1., True), ("tone", .2, True),
                                               ("tone", 1., False)])
def test_no_loop(name, hold, enabled):
    zones = sample_instrument(Tone(), name, low=69, high=69, hold=hold, sustain=enabled)
    assert all(zone.loop is None for zone in zones)
