"""Measure a trained Hey Visor model on audio it never trained on, the way the Voice PE runs it.

The quantized streaming model reads the device's C frontend features (pymicro-features), steps
every 30 ms, and averages the last `sliding_window_size` probabilities against the cutoff, as
ESPHome's micro_wake_word does. Measured:

- recall on held-out voices (Piper voices nothing trained on, and macOS `say`), once with only a
  random gain and once with the recipe's augmentation drawn from the held-out 10% of the room
  impulse responses and background audio, apart for "hey, visor" with a pause at the comma;
- how often each held-out near-miss phrase triggers it;
- false accepts per hour on LibriSpeech dev and test (about 21 hours of read speech), each
  chapter streamed as one recording with the recipe's 0.75 s cooldown after an accept.

Usage: python -I evaluate.py [--generated-dir DIR] <root> <model.tflite> <out.json> [sliding_window_size]
"""

import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import soundfile
from microwakeword.audio.augmentation import Augmentation
from microwakeword.inference import Model
from microwakeword.test import compute_false_accepts_per_hour
from numpy.lib.stride_tricks import sliding_window_view
from scipy.signal import resample_poly

CUTOFFS = np.round(np.arange(0.5, 1.0, 0.01), 2)
STRIDE = 3
# The recipe's test skips this many probabilities at the start of a clip and after an accept.
IGNORE_SLICES = 25


def load_16k(path: Path) -> np.ndarray:
    audio, rate = soundfile.read(path, dtype="float32")
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    if rate != 16000:
        divisor = np.gcd(rate, 16000)
        audio = resample_poly(audio, 16000 // divisor, rate // divisor).astype(np.float32)
    return audio


def averaged(model_path: Path, audio: np.ndarray, window: int) -> np.ndarray:
    """Probabilities after the device's moving average, from a fresh streaming state."""
    probabilities = np.asarray(Model(str(model_path), stride=STRIDE).predict_clip(audio, step_ms=10))
    if len(probabilities) < window:
        return np.zeros(1)
    return sliding_window_view(probabilities, window).mean(axis=-1)


def clip_peaks(model_path: Path, clips: list[Path], augment: Augmentation, window: int) -> np.ndarray:
    peaks = []
    for clip in clips:
        audio = augment.augment_clip(load_16k(clip))
        peaks.append(averaged(model_path, audio, window)[IGNORE_SLICES:].max(initial=0.0))
    return np.asarray(peaks)


def accept_rates(peaks: np.ndarray) -> dict[str, float]:
    return {f"{cutoff:.2f}": float((peaks > cutoff).mean()) for cutoff in CUTOFFS}


def augmenters(data: Path) -> dict[str, Augmentation]:
    shape = {"augmentation_duration_s": 3.2, "min_jitter_s": 0.195, "max_jitter_s": 0.205}
    return {
        "clean": Augmentation(augmentation_probabilities={"Gain": 1.0}, **shape),
        "noisy": Augmentation(
            augmentation_probabilities={
                "SevenBandParametricEQ": 0.1, "TanhDistortion": 0.1, "PitchShift": 0.1,
                "BandStopFilter": 0.1, "AddColorNoise": 0.1, "AddBackgroundNoise": 0.75,
                "Gain": 1.0, "RIR": 0.5,
            },
            impulse_paths=[str(data / "mit_rirs" / "test")],
            background_paths=[str(data / "fma_16k" / "test"), str(data / "audioset_16k" / "test")],
            background_min_snr_db=-5,
            background_max_snr_db=10,
            **shape,
        ),
    }


def librispeech_faph(model_path: Path, data: Path, window: int) -> tuple[float, dict[str, float]]:
    tracks = []
    seconds = 0.0
    for chapter in sorted({path.parent for path in (data / "librispeech").rglob("*.flac")}):
        audio = np.concatenate([load_16k(path) for path in sorted(chapter.glob("*.flac"))])
        seconds += len(audio) / 16000
        tracks.append(averaged(model_path, audio, window))
    faph = compute_false_accepts_per_hour(
        tracks, CUTOFFS, ignore_slices_after_accept=IGNORE_SLICES, stride=STRIDE, step_s=0.01,
    )
    return seconds / 3600, {f"{cutoff:.2f}": float(rate) for cutoff, rate in zip(CUTOFFS, faph)}


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate a trained wake word TFLite model.")
    parser.add_argument("root", type=Path, help="Training root directory")
    parser.add_argument("model_path", type=Path, help="Quantized streaming .tflite model")
    parser.add_argument("out", type=Path, help="Output JSON report path")
    parser.add_argument("window", type=int, nargs="?", default=5, help="Sliding window size (default: 5)")
    parser.add_argument("--generated-dir", type=Path, default=None, help="Directory containing test WAV folders")
    args = parser.parse_args(sys.argv[1:])

    root, model_path, out = args.root.resolve(), args.model_path.resolve(), args.out
    window = args.window
    data = root / "data"
    generated = args.generated_dir.resolve() if args.generated_dir else data / "generated"
    np.random.seed(20261112)
    results: dict = {"model": str(model_path), "sliding_window_size": window, "recall": {}}

    for condition, augment in augmenters(data).items():
        for source in ("piper", "say"):
            source_dir = generated / f"test_positive_{source}"
            clips = sorted(source_dir.glob("*.wav")) if source_dir.exists() else []
            if not clips:
                print(f"skip: recall {source} {condition} (no clips in {source_dir.name})", flush=True)
                continue
            for phrasing, chosen in (
                ("", [clip for clip in clips if "pause" not in clip.stem]),
                ("_pause", [clip for clip in clips if "pause" in clip.stem]),
            ):
                if not chosen:
                    continue
                results["recall"][f"{source}_{condition}{phrasing}"] = {
                    "clips": len(chosen),
                    "by_cutoff": accept_rates(clip_peaks(model_path, chosen, augment, window)),
                }
            print(f"recall {source} {condition}: {len(clips)} clips", flush=True)

    by_phrase: dict[str, list[float]] = defaultdict(list)
    clean_augment = augmenters(data)["clean"]
    for source in ("piper", "say"):
        source_dir = generated / f"test_near_miss_{source}"
        clips = sorted(source_dir.glob("*.wav")) if source_dir.exists() else []
        if not clips:
            continue
        for clip in clips:
            phrase = clip.stem.split("-", 1)[1]
            by_phrase[phrase].extend(clip_peaks(model_path, [clip], clean_augment, window))
    results["near_miss"] = {
        phrase: {"clips": len(peaks), "by_cutoff": accept_rates(np.asarray(peaks))}
        for phrase, peaks in sorted(by_phrase.items())
    }
    print("near misses done", flush=True)

    hours, faph = librispeech_faph(model_path, data, window)
    results["librispeech"] = {"hours": hours, "faph_by_cutoff": faph}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(results, indent=2))
    print(f"wrote {out}", flush=True)


if __name__ == "__main__":
    main()
