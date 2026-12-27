"""Optional Demucs worker. Standard input and output are planar float32 at 48 kHz."""
import sys

import numpy as np

SOURCES = ("drums", "bass", "other", "vocals", "guitar", "piano")
RATE = 48000
MAX_FRAMES = RATE * 120


def separate(audio):
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model
    from scipy.signal import resample_poly

    torch.set_num_threads(min(6, torch.get_num_threads()))
    model = get_model("htdemucs_6s")
    if set(model.sources) != set(SOURCES) or model.samplerate != 44100:
        raise ValueError("Expected the 44.1 kHz six-source model.")
    wave = torch.from_numpy(resample_poly(audio, 147, 160, axis=-1).copy())
    center = wave.mean(dim=0)
    scale = center.std().clamp_min(1e-6)
    with torch.inference_mode():
        # Retain the original stereo image during separation.
        output = apply_model(model, ((wave - center.mean()) / scale)[None],
                             shifts=0, overlap=.25, split=True, progress=False)[0]
        mono = output.mean(dim=1) * scale
    mono = mono[[model.sources.index(key) for key in SOURCES]].numpy()
    return resample_poly(mono, 160, 147, axis=-1)[:, :audio.shape[1]]


def main():
    data = sys.stdin.buffer.read(MAX_FRAMES * 8 + 1)
    if len(data) % 8 or not RATE * 8 // 4 <= len(data) <= MAX_FRAMES * 8:
        raise ValueError("Select between 0.25 and 120 seconds for stem separation.")
    audio = np.frombuffer(data, "<f4").reshape(2, -1)
    if not np.isfinite(audio).all() or np.abs(audio).max() > 32:
        raise ValueError("Invalid audio.")
    stems = separate(audio)
    if not np.isfinite(stems).all():
        raise ValueError("Separation did not produce valid audio.")
    sys.stdout.buffer.write(stems.astype("<f4").tobytes())


if __name__ == "__main__":
    main()
