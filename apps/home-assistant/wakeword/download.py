"""Download everything the Hey Visor recipe trains and tests on, into <root>/data.

The sources are microWakeWord's basic_training_notebook.ipynb: MIT room impulse responses, AudioSet
and FMA background audio, and microWakeWord's precomputed negative spectrograms. The notebook's
AudioSet tar is gone from Hugging Face, so the same clips come from its Parquet parts.

Additions for honest testing: 10% of the impulse responses and background clips are held out by a
hash of their name (upstream splits its noise sets 90/10 the same way), Piper voices the generator
never trained on make the held-out positives, and LibriSpeech's dev and test sets are raw speech for
false accepts per hour.

`fetch` downloads with curl, each file capped at RATE (default 8M per second), resuming after an
interruption. CONCURRENCY files download at once (default 1, or 8 in Colab), and STAGING_DIR holds
the partial files instead of the data directory (in Colab, <root>/tmp-downloads by default). It only
needs Python and curl, so it can run on another machine and the data directory be copied over.
`prepare` decodes, resamples and splits what was fetched, with numpy, pyarrow, soundfile and scipy.

`list` prints each source as a URL and its path under <root>, for fetching on another machine.

Usage: python -I download.py <root> fetch|prepare|list   (prepare skips each directory once complete)
"""

import concurrent.futures
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import threading
import time
import urllib.request
import zipfile
from pathlib import Path

RATE = 16000
AUDIOSET_PARTS = [f"{part:02d}" for part in range(4)]
NEGATIVE_ZIPS = ["dinner_party.zip", "dinner_party_eval.zip", "no_speech.zip", "speech.zip"]
LIBRISPEECH = ["dev-clean", "dev-other", "test-clean", "test-other"]
# Every English Piper voice not trained on LibriTTS, which the sample generator is.
TEST_VOICES = [
    "en_GB-alan-medium", "en_GB-alba-medium", "en_GB-aru-medium", "en_GB-cori-high",
    "en_GB-jenny_dioco-medium", "en_GB-northern_english_male-medium", "en_GB-semaine-medium",
    "en_GB-vctk-medium", "en_US-amy-medium", "en_US-arctic-medium", "en_US-bryce-medium",
    "en_US-hfc_female-medium", "en_US-hfc_male-medium", "en_US-hifi_tts_92-medium",
    "en_US-joe-medium", "en_US-john-medium", "en_US-kathleen-medium", "en_US-kristin-medium",
    "en_US-kusal-medium", "en_US-l2arctic-medium", "en_US-lessac-high", "en_US-ljspeech-high",
    "en_US-norman-medium", "en_US-reza_ibrahim-medium", "en_US-ryan-high", "en_US-sam-medium",
]


HUGGING_FACE = "https://huggingface.co"


def fetch(url: str, target: Path, *, staging_dir: Path | None = None) -> Path:
    """Downloads once, rate-limited, stall-protected, and resumable; finished files are skipped."""
    if target.exists():
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    dest_partial = target.with_name(target.name + ".part")
    if staging_dir is not None:
        staging_dir.mkdir(parents=True, exist_ok=True)
        digest = hashlib.sha256(str(target).encode()).hexdigest()[:16]
        partial = staging_dir / f"{digest}_{target.name}.part"
        if dest_partial.exists() and not partial.exists():
            shutil.move(str(dest_partial), str(partial))
    else:
        partial = dest_partial

    subprocess.run(
        [
            "curl", "-fsSL",
            "--connect-timeout", "30",
            "--speed-limit", "10240",
            "--speed-time", "60",
            "--retry", "8",
            "--retry-all-errors",
            "--limit-rate", os.environ.get("RATE", "8M"),
            "-C", "-",
            "-o", str(partial),
            url,
        ],
        check=True,
    )
    if staging_dir is not None:
        shutil.copyfile(partial, dest_partial)
        partial.unlink(missing_ok=True)
        dest_partial.rename(target)
    else:
        partial.rename(target)
    return target


def fetch_all(root: Path, data: Path) -> None:
    all_sources = sources(data)
    pending = [(url, target) for url, target in all_sources if not target.exists()]
    cached = len(all_sources) - len(pending)
    if not pending:
        print(f"fetch: all {len(all_sources)} files already cached", flush=True)
        return

    in_colab = bool(os.environ.get("COLAB_RELEASE_TAG"))
    default_concurrency = "8" if in_colab else "1"
    concurrency = max(1, int(os.environ.get("CONCURRENCY", default_concurrency)))
    raw_staging = os.environ.get("STAGING_DIR", "").strip()
    if not raw_staging and in_colab:
        raw_staging = str(root / "tmp-downloads")
    staging_dir = Path(raw_staging) if raw_staging else None
    print(
        f"fetch: {len(pending)} files to download ({cached} cached), "
        f"concurrency={concurrency}, rate={os.environ.get('RATE', '8M')}",
        flush=True,
    )

    lock = threading.Lock()
    completed = 0
    total = len(pending)

    def label_for(target: Path) -> str:
        try:
            return str(target.relative_to(root))
        except ValueError:
            return target.name

    def download_one(item: tuple[str, Path]) -> None:
        nonlocal completed
        url, target = item
        label = label_for(target)
        large = target.suffix in (".zip", ".gz", ".parquet", ".onnx")
        if large:
            with lock:
                print(f"  downloading {label}...", flush=True)
        started = time.monotonic()
        fetch(url, target, staging_dir=staging_dir)
        elapsed = time.monotonic() - started
        size_mb = target.stat().st_size / (1024 * 1024)
        with lock:
            completed += 1
            if large or completed == total or completed % 25 == 0:
                print(
                    f"  [{completed}/{total}] {label} ({size_mb:.1f} MB in {elapsed:.1f}s)",
                    flush=True,
                )

    if concurrency == 1:
        for item in pending:
            download_one(item)
    else:
        with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as pool:
            futures = [pool.submit(download_one, item) for item in pending]
            for future in concurrent.futures.as_completed(futures):
                future.result()

    print(f"fetch: complete ({len(all_sources)} files ready)", flush=True)


def dataset_file(data: Path, repo: str, path: str) -> tuple[str, Path]:
    return f"{HUGGING_FACE}/datasets/{repo}/resolve/main/{path}", data / "downloads" / repo / path


def rir_files(data: Path) -> list[tuple[str, Path]]:
    repo = "davidscripka/MIT_environmental_impulse_responses"
    listed = data / "downloads" / repo / "listing.json"
    if not listed.exists():
        listed.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(
            f"{HUGGING_FACE}/api/datasets/{repo}/tree/main/16khz", timeout=30
        ) as listing:
            listed.write_bytes(listing.read())
    paths = [entry["path"] for entry in json.loads(listed.read_text()) if entry["path"].endswith(".wav")]
    return [dataset_file(data, repo, path) for path in sorted(paths)]


def voice_files(data: Path) -> list[tuple[str, Path]]:
    files = []
    for voice in TEST_VOICES:
        language, speaker, quality = voice.split("-")
        directory = f"{language.split('_')[0]}/{language}/{speaker}/{quality}"
        for suffix in (".onnx", ".onnx.json"):
            files.append((f"{HUGGING_FACE}/rhasspy/piper-voices/resolve/main/{directory}/{voice}{suffix}",
                          data / "piper_voices" / f"{voice}{suffix}"))
    return files


def sources(data: Path) -> list[tuple[str, Path]]:
    """Every file fetched, smallest sets first."""
    return [
        *rir_files(data),
        dataset_file(data, "mchl914/fma_xsmall", "fma_xs.zip"),
        # OpenSLR's European mirror; the main site serves well under 1 MB/s.
        *[(f"https://openslr.elda.org/resources/12/{name}.tar.gz",
           data / "downloads" / "librispeech" / f"{name}.tar.gz") for name in LIBRISPEECH],
        *voice_files(data),
        *[dataset_file(data, "agkphysics/AudioSet", f"data/bal_train/{part}.parquet")
          for part in AUDIOSET_PARTS],
        *[dataset_file(data, "kahrendt/microwakeword", name) for name in NEGATIVE_ZIPS],
    ]


def fetched(source: tuple[str, Path]) -> Path:
    if not source[1].exists():
        sys.exit(f"missing {source[1]}: run fetch first")
    return source[1]


def split_of(name: str) -> str:
    """Sends a stable 10% of files to the held-out test split."""
    return "test" if hashlib.sha256(name.encode()).digest()[0] < 26 else "train"


def write_16k(path: Path, audio: "np.ndarray", rate: int) -> None:
    import numpy as np
    from scipy.io import wavfile
    from scipy.signal import resample_poly

    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    if rate != RATE:
        divisor = np.gcd(rate, RATE)
        audio = resample_poly(audio, RATE // divisor, rate // divisor)
    pcm = (np.clip(audio, -1, 1) * 32767).astype(np.int16)
    path.parent.mkdir(parents=True, exist_ok=True)
    wavfile.write(path, RATE, pcm)


def done(directory: Path) -> bool:
    return (directory / ".complete").exists()


def finish(directory: Path) -> None:
    (directory / ".complete").touch()
    print(f"done: {directory}", flush=True)


def rirs(data: Path) -> None:
    out = data / "mit_rirs"
    if done(out):
        return
    for source in rir_files(data):
        wav = fetched(source)
        target = out / split_of(wav.name) / wav.name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(wav, target)
    finish(out)


def audioset(data: Path) -> None:
    import pyarrow.parquet as pq
    import soundfile

    out = data / "audioset_16k"
    if done(out):
        return
    for part in AUDIOSET_PARTS:
        parquet = fetched(dataset_file(data, "agkphysics/AudioSet", f"data/bal_train/{part}.parquet"))
        table = pq.read_table(parquet, columns=["video_id", "audio"])
        for video_id, audio in zip(table["video_id"].to_pylist(), table["audio"].to_pylist()):
            name = f"{video_id}.wav"
            try:
                samples, rate = soundfile.read(io.BytesIO(audio["bytes"]), dtype="float32")
            except soundfile.LibsndfileError:
                continue
            if len(samples) >= rate:
                write_16k(out / split_of(name) / name, samples, rate)
        print(f"audioset part {part}", flush=True)
    finish(out)


def fma(data: Path) -> None:
    import soundfile

    out = data / "fma_16k"
    if done(out):
        return
    archive = fetched(dataset_file(data, "mchl914/fma_xsmall", "fma_xs.zip"))
    with zipfile.ZipFile(archive) as zipped:
        for member in zipped.namelist():
            if not member.endswith(".mp3"):
                continue
            samples, rate = soundfile.read(io.BytesIO(zipped.read(member)), dtype="float32")
            name = Path(member).stem + ".wav"
            write_16k(out / split_of(name) / name, samples, rate)
    finish(out)


def negatives(data: Path) -> None:
    out = data / "negative_datasets"
    if done(out):
        return
    for name in NEGATIVE_ZIPS:
        with zipfile.ZipFile(fetched(dataset_file(data, "kahrendt/microwakeword", name))) as zipped:
            zipped.extractall(out)
        print(f"negatives {name}", flush=True)
    finish(out)


def librispeech(data: Path) -> None:
    out = data / "librispeech"
    if done(out):
        return
    out.mkdir(parents=True, exist_ok=True)
    for name in LIBRISPEECH:
        with tarfile.open(fetched(("", data / "downloads" / "librispeech" / f"{name}.tar.gz"))) as tar:
            tar.extractall(out, filter="data")
    finish(out)


def main() -> None:
    if len(sys.argv) != 3 or sys.argv[2] not in ("fetch", "prepare", "list"):
        sys.exit(__doc__)
    root = Path(sys.argv[1]).resolve()
    data = root / "data"
    data.mkdir(parents=True, exist_ok=True)
    if sys.argv[2] == "list":
        for url, target in sources(data):
            print(f"{url}\t{target.relative_to(root)}")
        return
    if sys.argv[2] == "fetch":
        fetch_all(root, data)
        return
    for source in voice_files(data):
        fetched(source)
    for step in (rirs, fma, librispeech, audioset, negatives):
        step(data)
    subprocess.run(["du", "-sh", *[str(path) for path in sorted(data.iterdir())]], check=False)


if __name__ == "__main__":
    main()
