"""Resolve one YouTube video to a short, temporary mono reference."""
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


def video_id(url: str) -> str:
    parts = urlsplit(url.strip())
    path = parts.path.strip("/").split("/")
    key = ""
    if parts.scheme in ("http", "https"):
        if parts.netloc.lower() in ("youtu.be", "www.youtu.be") and len(path) == 1:
            key = path[0]
        elif parts.netloc.lower() in ("youtube.com", "www.youtube.com", "m.youtube.com",
                                      "music.youtube.com"):
            if path == ["watch"]:
                key = parse_qs(parts.query).get("v", [""])[0]
            elif len(path) == 2 and path[0] in ("shorts", "embed", "live"):
                key = path[1]
    if not re.fullmatch(r"[A-Za-z0-9_-]{11}", key):
        raise ValueError("Paste a YouTube video URL, not a channel or playlist.")
    return key


def reference(url: str, start: float = 0, *, duration=10, stereo=False):
    """Read up to 120 seconds at a user-selected offset in seconds."""
    import soundfile as sf

    if not 0 < duration <= 120:
        raise ValueError("Choose a duration up to 120 seconds.")
    key = video_id(url)
    if not 0 <= start <= 604800:
        raise ValueError("Start must be between 0 and 604800 seconds.")
    downloader = shutil.which(os.getenv("LIVESYNTH_YTDLP", "yt-dlp"))
    if not downloader or not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise RuntimeError("YouTube import needs yt-dlp and FFmpeg (including ffprobe).")
    with tempfile.TemporaryDirectory(prefix="livesynth-") as folder:
        command = [downloader, "--ignore-config", "--no-cache-dir", "--no-playlist",
                   "--no-progress", "--no-warnings", "--quiet", "--socket-timeout", "15",
                   "--download-sections", f"*{start:.3f}-{start + duration:.3f}",
                   "-f", "bestaudio/best", "-o", "clip.%(ext)s",
                   "https://www.youtube.com/watch?v=" + key]
        if shutil.which("node"):
            command[1:1] = ["--js-runtimes", "node"]
        try:
            subprocess.run(command, cwd=folder, capture_output=True, check=True, timeout=300)
            clip, = Path(folder).glob("clip.*")
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", str(clip),
                            "-t", str(duration), "-vn", "-ac", "2" if stereo else "1", "-ar", "48000", "audio.wav"],
                           cwd=folder, capture_output=True, check=True, timeout=120)
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError("YouTube import timed out.") from exc
        except subprocess.CalledProcessError as exc:
            raise RuntimeError(exc.stderr.decode(errors="replace").strip()[-400:]) from exc
        samples, rate = sf.read(Path(folder) / "audio.wav", dtype="float32")
        if not len(samples):
            raise ValueError("Empty clip. Check the start time.")
        return samples, rate
