"""Synthesize the Hey Visor clips with piper-sample-generator, into <root>/data/generated.

Training clips come from the LibriTTS-R generator, as in microWakeWord's notebook. The generator
walks speaker pairs in order, so a run of N clips only reaches the first N / 904 speakers as the
first voice; the pair order is shuffled here with a fixed seed so every run spans all speakers. The
synthesis itself is the generator's own.

Three multi-speaker Piper voices add accents the generator lacks: VCTK (109 speakers from across the
British Isles), L2-ARCTIC (24 speakers whose first language isn't English), and CMU ARCTIC (18
speakers across US, Scottish, Canadian, and Indian accents).

Held-out test clips come from voices nothing trained on: the other English Piper voices not built
from LibriTTS (download.py fetches them) and, on macOS, the system's `say` voices.

Usage: python -I generate.py [--profile local|colab] [--target hey_visor|ok_visor|visor] [--out-dir DIR] <root> <step>...
Steps: positive, near_miss, positive_piper, near_miss_piper, test_piper, test_say
Environment: WAKEWORD_PROFILE (local|colab, default local), WAKEWORD_TARGET (default hey_visor), BATCH_SIZE
"""

import argparse
import inspect
import itertools
import os
import random
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from targets import DEFAULT_TARGET, TARGETS, resolve_target

TARGET = list(TARGETS[DEFAULT_TARGET].phrases)
NEAR_MISS_TRAIN = list(TARGETS[DEFAULT_TARGET].near_miss_train)
NEAR_MISS_TEST = list(TARGETS[DEFAULT_TARGET].near_miss_test)

TRAIN_PIPER_VOICES = [
    "en_GB-vctk-medium",
    "en_US-l2arctic-medium",
    "en_US-arctic-medium",
]

PROFILES = {
    "local": {
        "positive": 40000,
        "near_miss": 20000,
        "positive_piper": 8000,
        "near_miss_piper": 4000,
        "batch_size": 32,
    },
    "colab": {
        "positive": 60000,
        "near_miss": 36000,
        "positive_piper": 12000,
        "near_miss_piper": 8000,
        "batch_size": 64,
    },
}

TRAIN_SETTINGS = {
    "slerp_weights": (0.2, 0.5, 0.8),
    "length_scales": (0.75, 0.85, 1.0, 1.15, 1.3),
    "noise_scales": (0.667, 0.8, 0.98),
    "noise_scale_ws": (0.8, 0.98),
    # The generator's README advises staying under 904: the last speakers had little data.
    "max_speakers": 800,
}
PIPER_TRAIN_SETTINGS = {
    "length_scales": TRAIN_SETTINGS["length_scales"],
    "noise_scales": TRAIN_SETTINGS["noise_scales"],
    "noise_scale_ws": TRAIN_SETTINGS["noise_scale_ws"],
}
TEST_SETTINGS = {
    "length_scales": (0.85, 1.0, 1.2),
    "noise_scales": (0.667, 0.8),
    "noise_scale_ws": (0.8,),
}


class ShuffledProduct:
    """itertools for the generator, with product() in a seeded random order."""

    def __init__(self, seed: int) -> None:
        self.random = random.Random(seed)

    def product(self, *pools):
        combos = list(itertools.product(*pools))
        self.random.shuffle(combos)
        return combos

    def __getattr__(self, name):
        return getattr(itertools, name)


def slug(text: str) -> str:
    """The phrase as a file name part; commas and ellipses, where voices pause, become "pause"."""
    normalized = text.lower().replace("...", " pause ").replace(",", " pause ")
    return re.sub(r"[^a-z]+", "_", normalized).strip("_")


def count(folder: Path) -> int:
    return len(list(folder.glob("*.wav"))) if folder.exists() else 0


def cuda_device_info() -> tuple[bool, str]:
    try:
        import torch

        if torch.cuda.is_available():
            return True, f"CUDA ({torch.cuda.get_device_name(0)})"
    except Exception:
        pass
    return False, "CPU"


def optional_kwargs(fn, use_cuda: bool) -> dict[str, bool]:
    params = inspect.signature(fn).parameters
    kwargs: dict[str, bool] = {}
    if "cuda" in params:
        kwargs["cuda"] = use_cuda
    elif "use_cuda" in params:
        kwargs["use_cuda"] = use_cuda
    if "auto_reduce_batch_size" in params:
        kwargs["auto_reduce_batch_size"] = True
    return kwargs


def resolve_batch_size(default: int) -> int:
    raw = os.environ.get("BATCH_SIZE")
    if not raw:
        return default
    value = int(raw)
    if value < 1:
        raise ValueError(f"BATCH_SIZE must be positive, got {value}")
    return value


def generator_clips(
    piper_samples,
    root: Path,
    folder: Path,
    texts: list[str],
    total: int,
    seed: int,
    batch_size: int,
    use_cuda: bool,
) -> None:
    """Tops the folder up to `total` clips; a rerun continues where it stopped."""
    have = count(folder)
    if have >= total:
        return
    piper_samples.it = ShuffledProduct(seed + have)
    piper_samples.generate_samples(
        text=texts,
        output_dir=folder,
        model=root / "src" / "piper-sample-generator" / "models" / "en_US-libritts_r-medium.pt",
        max_samples=total - have,
        file_names=[f"{seed}-{have + index:06d}.wav" for index in range(total - have)],
        batch_size=batch_size,
        **TRAIN_SETTINGS,
        **optional_kwargs(piper_samples.generate_samples, use_cuda),
    )


def piper_voices(root: Path, training: bool) -> list[Path]:
    voices = sorted((root / "data" / "piper_voices").glob("*.onnx"))
    return [voice for voice in voices if (voice.stem in TRAIN_PIPER_VOICES) == training]


def piper_clips(
    piper_samples,
    root: Path,
    folder: Path,
    texts: list[str],
    training: bool,
    use_cuda: bool,
    total: int | None = None,
) -> None:
    """Piper voices say the texts; by default one pass over every speaker and setting."""
    have = count(folder)
    if total is not None and have >= total:
        return
    if total is None and have > 0:
        return
    voices = piper_voices(root, training)
    settings = PIPER_TRAIN_SETTINGS if training else TEST_SETTINGS
    if total is None:
        combinations = len(settings["length_scales"]) * len(settings["noise_scales"])
        speakers = sum(piper_samples.PiperVoice.load(voice).config.num_speakers for voice in voices)
        total = speakers * combinations
    remaining = total - have
    rotated = texts[have % len(texts):] + texts[:have % len(texts)]
    piper_samples.it = ShuffledProduct((3 if training else 7) + have)
    piper_samples.generate_samples_onnx(
        text=rotated,
        output_dir=folder,
        model=voices,
        max_samples=remaining,
        # The generator takes texts in turn, one per clip, so each name carries its phrase.
        file_names=[
            f"{have + index:05d}-{slug(rotated[index % len(rotated)])}.wav"
            for index in range(remaining)
        ],
        **settings,
        **optional_kwargs(piper_samples.generate_samples_onnx, use_cuda),
    )


def say_clips(folder: Path, texts: list[str]) -> None:
    """Every English macOS voice says every text, at two speaking rates."""
    if sys.platform != "darwin" or shutil.which("say") is None:
        print(f"skip: {folder.name} (macOS 'say' command is not available on {sys.platform})", flush=True)
        return
    if count(folder):
        return
    folder.mkdir(parents=True, exist_ok=True)
    listing = subprocess.run(["say", "-v", "?"], capture_output=True, text=True, check=True)
    voices = [
        match.group(1).strip()
        for match in (re.match(r"^(.+?)\s+(en_\w+)\s", line) for line in listing.stdout.splitlines())
        if match
    ]
    for index, (voice, text, rate) in enumerate(itertools.product(voices, texts, (170, 210))):
        subprocess.run(
            ["say", "-v", voice, "-r", str(rate), "--data-format=LEI16@16000",
             "-o", str(folder / f"{index:05d}-{slug(text)}.wav"), text],
            check=True,
        )


def parse_args(argv: list[str]) -> argparse.Namespace:
    default_profile = os.environ.get("WAKEWORD_PROFILE", "local")
    default_target = os.environ.get("WAKEWORD_TARGET", DEFAULT_TARGET)
    parser = argparse.ArgumentParser(description="Synthesize Visor wake word clips with piper-sample-generator.")
    parser.add_argument("root", type=Path, help="Training root directory")
    parser.add_argument(
        "steps",
        nargs="+",
        choices=("positive", "near_miss", "positive_piper", "near_miss_piper", "test_piper", "test_say"),
        help="Generation steps to run",
    )
    parser.add_argument(
        "--profile",
        choices=tuple(PROFILES),
        default=default_profile,
        help="Dataset size and batch profile (default: WAKEWORD_PROFILE or 'local')",
    )
    parser.add_argument(
        "--target",
        default=default_target,
        help=f"Wake word target: {', '.join(TARGETS)} (default: WAKEWORD_TARGET or '{DEFAULT_TARGET}')",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=None,
        help="Output directory for generated WAV folders (default: <root>/data/generated)",
    )
    return parser.parse_args(argv)


def main() -> None:
    args = parse_args(sys.argv[1:])
    root = args.root.resolve()
    target = resolve_target(args.target)
    profile = PROFILES[args.profile]
    batch_size = resolve_batch_size(profile["batch_size"])
    use_cuda, device_label = cuda_device_info()
    print(
        f"generate target={target.id} ({target.wake_word}) profile={args.profile} "
        f"batch_size={batch_size} device={device_label}",
        flush=True,
    )

    sys.path.insert(0, str(root / "src" / "piper-sample-generator"))
    import generate_samples as piper_samples

    phrases = list(target.phrases)
    near_miss_train = list(target.near_miss_train)
    near_miss_test = list(target.near_miss_test)
    say_phrases = list(target.say_phrases)

    out = args.out_dir.resolve() if args.out_dir else root / "data" / "generated"
    steps = {
        "positive": lambda: generator_clips(
            piper_samples, root, out / "positive", phrases, profile["positive"], 1, batch_size, use_cuda,
        ),
        "near_miss": lambda: generator_clips(
            piper_samples, root, out / "near_miss", near_miss_train, profile["near_miss"], 2, batch_size, use_cuda,
        ),
        "positive_piper": lambda: piper_clips(
            piper_samples, root, out / "positive_piper", phrases, True, use_cuda, profile["positive_piper"],
        ),
        "near_miss_piper": lambda: piper_clips(
            piper_samples, root, out / "near_miss_piper", near_miss_train, True, use_cuda, profile["near_miss_piper"],
        ),
        "test_piper": lambda: (
            piper_clips(piper_samples, root, out / "test_positive_piper", phrases, False, use_cuda),
            piper_clips(piper_samples, root, out / "test_near_miss_piper", near_miss_test, False, use_cuda),
        ),
        "test_say": lambda: (
            say_clips(out / "test_positive_say", say_phrases),
            say_clips(out / "test_near_miss_say", near_miss_test),
        ),
    }
    for step in args.steps:
        steps[step]()
        print(f"done: {step}", flush=True)


if __name__ == "__main__":
    main()
