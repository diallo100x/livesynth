"""Render finite mono multisamples and map them to SFZ or SoundFont 2."""
from dataclasses import dataclass
from pathlib import Path
from struct import pack
from tempfile import NamedTemporaryFile
import shutil
import tempfile

import numpy as np

from .constants import velocity_level


@dataclass(frozen=True)
class Zone:
    root: int
    velocity: int
    keys: tuple[int, int]
    velocities: tuple[int, int]
    pcm: bytes  # signed 16-bit little-endian mono


def _ranges(points, low, high):
    edges = [low] + [(a + b) // 2 + 1 for a, b in zip(points, points[1:])] + [high + 1]
    for i, point in enumerate(points):
        yield point, (edges[i], edges[i + 1] - 1)


def sample_instrument(synth, timbre, *, low=36, high=84, step=3,
                      velocities=(25, 75, 127), hold=2., tail=1., progress=None):
    """Render a reusable zone list. Preserve relative dynamics across layers."""
    if not 0 <= low <= high <= 127 or not 1 <= step <= 128:
        raise ValueError("Expected MIDI keys 0–127 and step 1–128.")
    if (not velocities or any(not 1 <= v <= 127 for v in velocities)
            or list(velocities) != sorted(velocities)
            or len(set(map(velocity_level, velocities))) != len(velocities)):
        raise ValueError("Use ascending, distinct LiveSynth velocity levels (25, 50, 75, 100, 127).")
    if not 0.01 <= hold <= 40 or not 0 <= tail <= 10:
        raise ValueError("Hold must be 0.01–40 s and tail 0–10 s.")
    embedding = synth.timbre(timbre)
    roots = range(low, high + 1, step)
    zones = []
    for root, keys in _ranges(roots, low, high):
        for v, layers in _ranges(velocities, 1, 127):
            audio = synth.render([(0., hold, root, v)], embedding, tail=tail, seed=root * 128 + v)
            if len(audio) < 48 or not np.isfinite(audio).all():
                raise ValueError(f"Invalid render at note {root}, velocity {v}")
            audio = np.clip(audio, -1, 1)
            fade = min(len(audio), round(synth.sample_rate * .005))
            audio[-fade:] *= np.linspace(1, 0, fade)
            pcm = np.rint(audio * 32767).astype("<i2").tobytes()
            zones.append(Zone(root, v, keys, layers, pcm))
            if progress:
                progress(len(zones), len(roots) * len(velocities))
    return zones


def _chunk(tag, body):
    return tag + pack("<I", len(body)) + body + bytes(len(body) % 2)


def _sf2(out, name, rate, zones):
    # One preset, one instrument, one local bag per zone. All indices below
    # count records, except sample offsets which count mono sample points.
    name = name.encode("ascii", "replace")[:19]
    info = _chunk(b"ifil", pack("<HH", 2, 1)) + _chunk(b"isng", b"EMU8000\0")
    info += _chunk(b"INAM", pack("20s", name))
    preset = pack("<20sHHHIII", name, 0, 0, 0, 0, 0, 0)
    preset += pack("<20sHHHIII", b"EOP", 0, 0, 1, 0, 0, 0)
    pdta = _chunk(b"phdr", preset) + _chunk(b"pbag", pack("<4H", 0, 0, 1, 0))
    pdta += _chunk(b"pmod", bytes(10)) + _chunk(b"pgen", pack("<4H", 41, 0, 0, 0))
    pdta += _chunk(b"inst", pack("<20sH20sH", name, 0, b"EOI", len(zones)))
    bags, gens, headers = bytearray(), bytearray(), bytearray()
    samples = bytearray()
    for index, z in enumerate(zones):
        bags.extend(pack("<HH", len(gens) // 4, 0))
        # keyRange, velRange, releaseVolEnv (about 200 ms), sampleID last
        gens.extend(pack("<HBBHBBHhHH", 43, *z.keys, 44, *z.velocities, 38, -2786, 53, index))
        start = len(samples) // 2
        samples.extend(z.pcm)
        end = len(samples) // 2
        samples.extend(bytes(46 * 2))
        label = f"n{z.root}_v{z.velocity}".encode()
        headers.extend(pack("<20sIIIIIBbHH", label, start, end, start + 8, end - 8,
                            rate, z.root, 0, 0, 1))
    bags.extend(pack("<HH", len(gens) // 4, 0))
    pdta += _chunk(b"ibag", bags) + _chunk(b"imod", bytes(10))
    pdta += _chunk(b"igen", gens + bytes(4)) + _chunk(b"shdr", headers + b"EOS" + bytes(43))
    body = _chunk(b"LIST", b"INFO" + info)
    body += _chunk(b"LIST", b"sdta" + _chunk(b"smpl", samples))
    body += _chunk(b"LIST", b"pdta" + pdta)
    out.write(_chunk(b"RIFF", b"sfbk" + body))


def write_instrument(path, rate, zones):
    """Write an SF2 file or an SFZ with a unique sibling sample directory."""
    import wave

    path = Path(path)
    kind = path.suffix.lower()
    if kind not in (".sf2", ".sfz") or not zones:
        raise ValueError("Choose .sf2 or .sfz and supply at least one zone.")
    folder = None
    with NamedTemporaryFile(dir=path.parent, delete=False) as out:
        temp = Path(out.name)
        try:
            if kind == ".sf2":
                _sf2(out, path.stem, rate, zones)
            else:
                folder = Path(tempfile.mkdtemp(prefix="samples_", dir=path.parent))
                for z in zones:
                    wav = folder / f"n{z.root}_v{z.velocity}.wav"
                    with wave.open(str(wav), "wb") as w:
                        w.setparams((1, 2, rate, 0, "NONE", ""))
                        w.writeframes(z.pcm)
                    line = (f"<region> lokey={z.keys[0]} hikey={z.keys[1]} "
                            f"lovel={z.velocities[0]} hivel={z.velocities[1]} "
                            f"pitch_keycenter={z.root} loop_mode=no_loop ampeg_release=0.2 "
                            f"sample={folder.name}/{wav.name}\n")
                    out.write(line.encode())
            out.close()
            temp.replace(path)
        except BaseException:
            temp.unlink(missing_ok=True)
            if folder:
                shutil.rmtree(folder)
            raise


def export_instrument(synth, timbre, path, **settings):
    path = Path(path)
    if path.suffix.lower() not in (".sfz", ".sf2"):
        raise ValueError("Choose an .sfz or .sf2 destination.")
    zones = sample_instrument(synth, timbre, **settings)
    write_instrument(path, synth.sample_rate, zones)
    return path
