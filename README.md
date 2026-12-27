<div align="center">

# LiveSynth

**A streaming neural synthesizer for instrument cloning and text-to-instrument**

Kyungsu Kim, Yejin Kim, Kyogu Lee<br>
Music and Audio Research Group, Seoul National University

[![Demo](https://img.shields.io/badge/Demo-audio_examples-295da8)](https://kyungsukim42.github.io/livesynth-demo/)
[![Model](https://img.shields.io/badge/Hugging_Face-weights-b95e55)](https://huggingface.co/KyungsuKim/LiveSynth)
[![Python](https://img.shields.io/badge/Python-3.10–3.12-626975)](#installation)

</div>

https://github.com/user-attachments/assets/9ae6969b-d41b-41c5-bc15-24be4c2f233a

<p align="center"><sub>One streamed performance. The timbre moves from a piano recording to a plucked-string recording
between 3&nbsp;s and 13&nbsp;s while the MIDI keeps playing.<br>
MIDI excerpt from the Lakh MIDI Dataset; reference recordings from NSynth.</sub></p>

LiveSynth turns MIDI into 48-kHz audio in the timbre of any instrument, given a
short reference recording or a text prompt. It generates one frame at a time
with no lookahead, so the same model renders files offline and plays live from
a MIDI keyboard, and its timbre can change on every frame.

## Web studio

[Open the local studio](http://127.0.0.1:7860/) after starting the server.
The downloadable browser sampler also works without a Python model.
Run these commands from the repository root with Python 3.10–3.12.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[youtube]'
livesynth-web
```

The server listens only on this computer. YouTube import needs FFmpeg,
ffprobe and a supported JavaScript runtime. Choose a video you can sample.
For an alternate port, run `livesynth-web --port 7861` and use the printed URL.

**Browser sampler.** Pick one of six LiveSynth renders or import audio
(up to 96 MB). The first 120 seconds are available for selection. Set the
root note, audition the keyboard, then export a WAV, single-zone SF2, SFZ ZIP,
DNA Reflection or DNA Playable Comparison. The browser estimates harmonics
at the selected root and uses the selected envelope controls. Audio stays on
your device. To host only this interface, serve `src/livesynth/web` as a static
directory, for example with `python -m http.server 8080 --bind 127.0.0.1 --directory src/livesynth/web`.

**Self-hosted features.** The Python server adds YouTube and an optional
neural render in the Export dialog. This uses the original preset or the
selected clip with the full CLAP installation, and renders C3 through C6
every three semitones. Model weights download on first use. If the encoder
is missing, neural rendering is limited to presets. The SFZ ZIP includes
its WAV samples. Keep the folder intact after extraction.

### Isolate an instrument before mapping it

1. Import a recording, or use **YouTube** on the self-hosted web server to
   fetch up to 120 seconds starting at a chosen time. Highlight 0.25–120 seconds.
2. Stem detection starts on import unless unchecked. To repeat on a new
   selection, choose **Separate stems** on a Demucs-enabled server. Use **Listen to**
   to switch between instrumental (mix minus vocals), bass, drums, guitar,
   piano, vocals, other instruments and the original mix. Results are estimates.
   Check **Other instruments** when a part is missing or sounds thin.
3. Audition and trim the stem, set its root pitch, then play or export it.
   **Back to mix** restores the original selection. To change the separated
   section, adjust the original mix and run separation again.

### Build a song kit

Uploads get an estimated key and tempo. Use **Analyze selection** to check
a different passage. Sparse, syncopated or ambiguous clips can yield an
uncertain key or half/double tempo. Suggested stems are ranked by signal
level and may include bleed. All stems remain available in the menu.

Choose a suggestion and **Build instrument**. The mapper tracks one
dominant pitch at a time, so isolated parts work best. Low/high ranges
split at C4 and do not separate overlapping singers. Drum mode estimates
kick, snare and hat hits on MIDI 36, 38 and 42. Duration and relative
level estimate staccato, sustain and accent. Each sample lasts up to one
second. Missing interior notes blend both neighbors retuned to the target,
weighted by semitone distance within each available layer. Outside the
sampled range, pitched sounds transpose the closest endpoint.

Use **Play & export** to switch between built instruments and raw audio.
Green keys have recordings and gold keys use blends at the selected
velocity. SF2 and SFZ use velocity regions. Playable DNA uses the base
audio and named articulations with nearest-note playback. After building
two or more parts, **Export kit** saves separate instruments in one ZIP
with a JSON map. Export before changing recordings or reloading the page.
Run `node tests/kit.cjs` to check analysis, mapping and export on test tones.

The browser-only version has **Split sound** for tonal sounds and percussion.
It uses harmonic/percussive masking locally and cannot distinguish individual
instruments playing together in the same band. Full six-stem separation
uses the optional Demucs 4 Python package. Install with
`python -m pip install -e '.[youtube,stems]'` or point
`LIVESYNTH_STEM_PYTHON` to an existing Python with Demucs, NumPy, SciPy and
PyTorch installed. Restart the server. The first run downloads the
`htdemucs_6s` weights to the Torch cache. The sound stays on your machine.

WAV, single-zone SF2 and SFZ exports retain the full selection. The native
DNA Playable format accepts at most 15 seconds per embedded sample.
With CLAP installed, neural export uses the loudest ten seconds of a
longer selection as the model reference. This does not change the selection.

## Instrument cloner additions

Install from this checkout with Python 3.10–3.12. For YouTube also install
FFmpeg (including ffprobe) and a JavaScript runtime supported by yt-dlp such
as Deno or Node. Use recordings you have permission to download and sample.

```bash
python -m pip install -e '.[live,youtube]'
livesynth-live
```

In **Timbre A** or **Timbre B**, choose **YouTube…**, paste a single video
link, and enter the start time in seconds. Choose an isolated instrument.
The importer takes up to ten seconds from that offset, ignoring timestamps
and playlists in the link. Temporary audio is removed after decoding.
Set `LIVESYNTH_YTDLP` to the executable path if yt-dlp is outside PATH.

After loading, set the Morph slider and choose **Export instrument…**.
The exporter loads a separate offline model, so allow extra memory and
pause performance during rendering. It captures the slider position at
export time. Keep the SFZ together with the generated samples directory.
Each SFZ export creates a new directory, even if replacing an older map.
SF2 embeds the audio in a single bank (bank 0, program 0).

```python
from livesynth import LiveSynth
from livesynth.sampler import sample_instrument, write_instrument

synth = LiveSynth.from_pretrained()
tone = synth.embed_youtube(url, start=12.5)  # supply your video URL
# Alternatively use a preset name, embedding or local audio path.
zones = sample_instrument(synth, tone, low=36, high=84, step=3,
                          velocities=(25, 75, 127), hold=2., tail=1.)
for path in ("Instrument.sfz", "Instrument.sf2"):
    write_instrument(path, synth.sample_rate, zones)

# Quick one-note check without a reference recording
synth.export_instrument(synth.presets[0], "Check.sf2", low=60, high=60, velocities=(75,))
```

The example uses the desktop defaults of 51 mono samples, each with a
two-second hold and a one-second tail. Loops are off by default.
MIDI keys outside the selected range are unmapped. For more layers use
`velocities=(25, 50, 75, 100, 127)`. A smaller step reduces transposition.

### Sustain loops

Enable **Sustain loops** for SFZ and SF2, or pass `sustain=True` to
`sample_instrument` or `synth.export_instrument`. A waveform match and
25 ms crossfade on each side of the seam smooth the transition. Loops
repeat while held and exit on key release. Notes shorter than 450 ms,
weak tails and poor waveform matches stay unlooped. Audition the results
across velocities, especially for evolving or percussive sounds.

### Instrument DNA

Choose **DNA Reflection** (`.dna.json`) for a compact reconstruction or
**DNA Playable Comparison** (`.playable.json`) to include mono float32
audio for each root. The native player uses one sustain anchor per root.
Direct DNA export defaults to velocity 75. When reusing a multisample set,
the closest available layer to 75 is selected. These files contain no
LiveSynth weights or source URLs.

```python
synth.export_instrument(tone, "Keys.dna.json")
synth.export_instrument(tone, "Keys.playable.json")
```

The analysis measures the rendered notes. It estimates attack, decay,
release, brightness, level and 12 harmonic amplitudes around the MIDI
target frequency. Decay estimates are bounded by the rendered hold.
A reflection approximates the timbre and can differ from the sampled
sound. Embedded samples are finite, with a 15-second limit per note and
100 MB total decoded audio. Sustain loop markers apply only to SFZ and SF2.

## Upstream installation

```bash
pip install livesynth
```

> [!NOTE]
> LiveSynth needs Python 3.10, 3.11 or 3.12. On Linux with an NVIDIA GPU, first
> install `torch` and `torchvision` from the [PyTorch build](https://pytorch.org/get-started/locally/)
> that matches your driver; the default build on PyPI needs a recent driver. The model
> weights (about 400 MB) and the CLAP timbre encoder are downloaded from the
> Hugging Face Hub the first time the model is loaded.

## Quick start

```python
import soundfile as sf
from livesynth import LiveSynth

synth = LiveSynth.from_pretrained()

timbre = synth.embed_audio("cello.wav")      # any recording of the instrument
audio = synth.render("song.mid", timbre)
sf.write("song_cello.wav", audio, synth.sample_rate)
```

`python quickstart.py song.mid [reference.wav]` writes one example of each
feature below.

## What you can do

**Clone an instrument from a recording.** LiveSynth listens to the loudest
10 s of the recording. Fifty-three built-in presets are ready to use; each is
the embedding of a 10-s clip of an NSynth instrument held out from training.

```python
audio = synth.render("song.mid", synth.embed_audio("my_synth.wav"))
audio = synth.render("song.mid", "keyboard_acoustic_004")    # a preset
synth.preset_audio("keyboard_acoustic_004")                  # the recording behind it
```

**Describe an instrument in words.**

```python
audio = synth.render("song.mid", synth.embed_text("the sound of an acoustic string"))
```

**Morph between instruments.** The timbre follows a spherical path between two
embeddings and is updated every frame. The performance above was made with this call:

```python
audio = synth.morph("song.mid", "keyboard_acoustic_004", "string_acoustic_056",
                    start=3.0, end=13.0)
```

**Render in batches.**

```python
audios = synth.render_batch(["a.mid", "b.mid"],
                            ["brass_acoustic_059", "organ_electronic_057"])
```

The full Python API, including per-frame timbre paths and the streaming engine,
is described in [docs/api.md](docs/api.md).

## Play it live

```bash
pip install "livesynth[live]"
livesynth-live
```

The window has two timbre slots and a morph slider between them. Each slot
takes a preset, a recording dropped onto it, or a text prompt. Play from any
MIDI controller (or the virtual port *LiveSynth In*) or from the computer
keyboard: `A W S E D F T G Y H U J K` play one octave, `Z`/`X` shift the
octave, `C`/`V` change the velocity and `Space` releases every note. The
engine runs on MLX on Apple Silicon (installed automatically there) and on
PyTorch with a CUDA graph on NVIDIA GPUs.

<!-- TODO: screenshot of the live window (light and dark) -->

## How it works

* **Causal VAE codec.** Audio is represented by 128-dimensional continuous
  latents at 100 frames per second. Only its small causal decoder is needed
  for synthesis.
* **Feedback-free generator.** A 190 M-parameter causal Transformer maps
  per-frame Gaussian noise, MIDI and timbre to latents. It never reads its own
  output, so it runs as one parallel pass offline or frame by frame with a
  bounded key/value cache in real time, and both paths compute the same
  function.
* **Conditioning.** MIDI enters once at the input as a per-pitch state with
  note velocity and note age. The timbre, a LAION-CLAP embedding, modulates
  every block through adaLN-Zero and may differ from frame to frame.

## Roadmap

- [x] Offline inference API (rendering, batching, morphing)
- [x] Automatic weight download from the Hugging Face Hub
- [x] Real-time GUI with MIDI controller and computer-keyboard input
- [ ] VST3 / AU plug-in and standalone app

## License

LiveSynth is released under the [MIT License](LICENSE), both the code and the
model weights.

## Acknowledgements

Reference recordings and presets come from the
[NSynth dataset](https://magenta.tensorflow.org/datasets/nsynth) (CC BY 4.0),
and the MIDI excerpt in the figure from the
[Lakh MIDI Dataset](https://colinraffel.com/projects/lmd/) (CC BY 4.0).
LiveSynth uses [LAION-CLAP](https://github.com/LAION-AI/CLAP) for timbre
embeddings and a [Vocos](https://github.com/gemelo-ai/vocos)-style decoder.
