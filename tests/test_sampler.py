import struct
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import numpy as np

from livesynth import sampler, youtube


class Synth:
    sample_rate = 48000

    def timbre(self, timbre):
        return timbre

    def render(self, notes, embedding, tail, seed):
        return np.sin(np.arange(4800) * .05) * notes[0][-1] / 127


class SamplerTests(unittest.TestCase):
    def test_links(self):
        for url in ("https://youtu.be/a123456789_?t=1",
                    "https://music.youtube.com/watch?v=a123456789_&list=test",
                    "https://youtube.com/shorts/a123456789_"):
            self.assertEqual(youtube.video_id(url), "a123456789_")
        for url in ("https://youtube.com.invalid/watch?v=a123456789_",
                    "file:///tmp/audio", "https://youtube.com/playlist?list=abcd"):
            with self.assertRaises(ValueError):
                youtube.video_id(url)

    def test_clip(self):
        import soundfile
        calls = []

        def run(cmd, cwd, **kwargs):
            calls.append(cmd)
            if len(calls) == 1:
                Path(cwd, "clip.webm").touch()
            else:
                soundfile.write(Path(cwd, "audio.wav"), np.zeros(4800), 48000)

        with patch("shutil.which", side_effect=lambda name: name), patch("subprocess.run", run):
            audio, rate = youtube.reference("https://youtu.be/a123456789_?list=some", 2.5)
        self.assertEqual((len(audio), rate), (4800, 48000))
        self.assertIn("*2.500-12.500", calls[0])
        self.assertEqual(calls[0][-1], "https://www.youtube.com/watch?v=a123456789_")

    def test_blend_snapshot(self):
        from livesynth.live.host import SynthHost
        host = SynthHost(audio=False)
        self.assertIsNone(host.snapshot_timbre())
        host.set_slot(0, np.array([1., 0.]))
        host.set_slot(1, np.array([0., 1.]))
        host.set_morph(.5)
        blend = host.snapshot_timbre()
        host.set_morph(0)
        np.testing.assert_allclose(blend, np.sqrt(.5), atol=1e-5)
        np.testing.assert_allclose(host.snapshot_timbre(), [1., 0.], atol=1e-5)

    def test_mapping(self):
        zones = sampler.sample_instrument(Synth(), "test", low=60, high=64)
        self.assertEqual(len(zones), 6)
        for k in range(60, 65):
            for v in range(1, 128):
                self.assertEqual(sum(z.keys[0] <= k <= z.keys[1] and
                                     z.velocities[0] <= v <= z.velocities[1] for z in zones), 1)
        with self.assertRaises(ValueError):
            sampler.sample_instrument(Synth(), "test", velocities=(24, 25))

    def test_files(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder, "test.sfz")
            sampler.export_instrument(Synth(), "test", path, low=60, high=63)
            regions = path.read_text().splitlines()
            self.assertEqual(len(regions), 6)
            self.assertIn("pitch_keycenter=63", regions[-1])
            with wave.open(str(Path(folder, regions[0].split("sample=")[1]))) as w:
                self.assertEqual((w.getframerate(), w.getnframes()), (48000, 4800))
                pcm = w.readframes(4800)
            path = path.with_suffix(".sf2")
            sampler.export_instrument(Synth(), "test", path, low=60, high=63)
            data = path.read_bytes()
            self.assertEqual(struct.unpack_from("<4sI4s", data), (b"RIFF", len(data)-8, b"sfbk"))
            start = data.index(b"smpl") + 8
            self.assertEqual(data[start:start + len(pcm)], pcm)
            shdr = data.index(b"shdr")
            self.assertEqual(struct.unpack_from("<I", data, shdr + 4)[0], 46 * 7)
            self.assertEqual(struct.unpack_from("<II", data, shdr + 28), (0, 4800))
            self.assertEqual(struct.unpack_from("<II", data, shdr + 74), (4846, 9646))
            self.assertEqual(data[-46:-43], b"EOS")
