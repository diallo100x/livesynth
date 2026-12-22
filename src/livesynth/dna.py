"""Instrument DNA Reflection and Playable Comparison export for rendered notes."""
import base64
from datetime import datetime, timezone

import numpy as np


def _parameter(value, unit="normalized"):
    return {"analyzed": value, "model": value, "offset": 0, "unit": unit}


def _anchor(zone, rate):
    audio = np.frombuffer(zone.pcm, "<i2").astype(np.float64) / 32768
    held = audio[:zone.hold_frames]
    hop = round(rate * .005)
    if len(held) < 2 * hop:
        raise ValueError("Instrument DNA needs at least 10 ms of held audio.")
    power = np.add.reduceat(audio ** 2, np.arange(0, len(audio), hop)) / hop
    env = np.sqrt(power)
    body = env[:len(held) // hop]
    peak = int(body.argmax())
    if body[peak] < 1e-5:
        raise ValueError(f"Silent DNA anchor at MIDI {zone.root}.")
    attack = int(np.argmax(body >= .9 * body[peak])) * hop / rate
    decay = np.flatnonzero(body[peak:] < body[peak] / np.e)
    decay_time = (int(decay[0]) if decay.size else len(body) - peak) * hop / rate
    tail = env[len(body):]
    audible = np.flatnonzero(tail > .01 * body[peak])
    release = (int(audible[-1]) + 1) * hop / rate if audible.size else 0.

    # Measure up to twelve partials near the commanded MIDI pitch.
    f0 = 440 * 2 ** ((zone.root - 69) / 12)
    width = min(len(held), round(.35 * rate))
    start = min(peak * hop, len(held) - width)
    frame = held[start:start + width] * np.hanning(width)
    n = 1 << (2 * width - 1).bit_length()
    spectrum = np.abs(np.fft.rfft(frame, n))
    hz = np.fft.rfftfreq(n, 1 / rate)
    amplitudes = []
    for partial in range(1, 13):
        center = f0 * partial
        radius = max(rate / n, min(.35 * f0, .035 * center))
        lo, hi = hz.searchsorted([center - radius, center + radius])
        amplitudes.append(float(spectrum[lo:hi].max(initial=0)))
    scale = max(max(amplitudes), 1e-10)
    harmonics = [v / scale for v in amplitudes]
    brightness = float(np.sum(hz * spectrum) / max(spectrum.sum(), 1e-10) / (rate / 2))
    params = {"attackSeconds": _parameter(attack, "s"),
              "decaySeconds": _parameter(decay_time, "s"),
              "releaseSeconds": _parameter(release, "s"),
              "harmonicAmplitudes": _parameter(harmonics),
              "brightness": _parameter(brightness),
              "level": _parameter(float(body[peak])),
              "f0": {"model": f0, "unit": "Hz", "offset": 0}}
    return {"midi": zone.root, "source": "LiveSynth render", "articulation": "sustain",
            "start": 0, "end": len(audio) / rate, "enabled": True,
            "analysisProfile": "struck" if body[-1] < .1 * body[peak] else "sustained",
            "parameters": params}


def document(name, rate, zones, playable=False):
    """The native sustain map accepts a single anchor per root."""
    chosen = {}
    for z in zones:
        if z.root not in chosen or abs(z.velocity - 75) < abs(chosen[z.root].velocity - 75):
            chosen[z.root] = z
    selected = sorted(chosen.values(), key=lambda z: z.root)
    anchors = [_anchor(z, rate) for z in selected]
    reflection = {
        "format": "instrument-dna-reflection", "version": "0.6.0", "name": name,
        "created": datetime.now(timezone.utc).isoformat(),
        "analyzerVersion": "livesynth-1",
        "provenance": [{"source": "LiveSynth render", "rightsStatus": "unverified",
                        "redistributionPermitted": False}],
        "capture": {"range": [selected[0].keys[0], selected[-1].keys[1]],
                    "density": len(anchors)},
        "global": {}, "registers": [], "anchors": anchors, "sampleSlots": [],
        "performance": {"voiceMode": "poly", "referenceHz": 440,
                        "selectedArticulation": "sustain", "layers": {}},
        "extensions": {"nativePerformance": {"engineMode": 2 if playable else 1},
                       "livesynth": {"velocities": [z.velocity for z in selected]}},
    }
    if not playable:
        return reflection
    if (sum(len(z.pcm) * 2 for z in selected) > 100_000_000
            or any(len(z.pcm) > 2 * rate * 15 for z in selected)):
        raise ValueError("DNA playback supports 15 seconds per note and 100 MB of decoded audio.")
    audio = []
    for z in selected:
        pcm = np.frombuffer(z.pcm, "<i2").astype("<f4") / 32768.
        audio.append({"midi": z.root, "sampleRate": rate,
                      "channels": [base64.b64encode(pcm.astype("<f4")).decode("ascii")]})
    return {"format": "instrument-dna-playable-comparison", "version": 1,
            "reflection": reflection, "audio": audio, "audioLayers": []}
