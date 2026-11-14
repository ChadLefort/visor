"""Synthesize the Hey Visor clips with piper-sample-generator, into <root>/data/generated.

Training clips come from the LibriTTS-R generator, as in microWakeWord's notebook. The generator
walks speaker pairs in order, so a run of N clips only reaches the first N / 904 speakers as the
first voice; the pair order is shuffled here with a fixed seed so every run spans all speakers. The
synthesis itself is the generator's own.

Two multi-speaker Piper voices add accents the generator lacks: VCTK (109 speakers from across the
British Isles) and L2-ARCTIC (24 speakers whose first language isn't English).

Held-out test clips come from voices nothing trained on: the other English Piper voices not built
from LibriTTS (download.py fetches them) and, on macOS, the system's `say` voices.

Usage: python -I generate.py <root> <step>...
Steps: positive, near_miss, positive_piper, near_miss_piper, test_piper, test_say
"""

import itertools
import random
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path()
sys.path.insert(0, str(ROOT / "src" / "piper-sample-generator"))

import generate_samples as piper_samples  # noqa: E402

TARGET = ["hey visor", "hey visor.", "hey, visor.", "hey visor!", "hey visor?"]

# Spoken near the wake word but never it. microWakeWord's own models add adversarial phrases the
# same way; these are picked by sound for "hey visor" and Home Assistant's other wake words.
NEAR_MISS_TRAIN = [
    "hey visa", "hey vista", "hey vizier", "hey visit", "visit her", "advisor", "an advisor",
    "hey advisor", "the visor", "a visor", "sun visor", "visor", "hey jarvis", "hey siri",
    "hey wiser", "hey sir", "hey there", "hey vice", "hey bizarre", "hey geyser", "hey miser",
    "hey kaiser", "hey riser", "hey sizer", "hey razor", "hey laser", "supervisor", "divisor",
    "revisor", "provisor", "hey visual", "they visited", "okay visor", "hey vicar", "hey viper",
    "hey fisher", "hey glados", "hey google", "okay nabu", "hey mycroft", "alexa", "hey",
    "hey buddy", "hey you", "her visa", "the advisor said", "hey liza", "hey visage", "hi ivy",
    "hey eliza", "advise her", "the device", "hey victor", "a visitor", "hey visitor",
]
# The held-out near misses: the task's four, then more the training never heard.
NEAR_MISS_TEST = [
    "hey visa", "advisor", "visit her", "hey jarvis", "hey Lisa", "hey vito", "hey diver",
    "visors", "hey driver", "hey wizard", "pay visa", "advisors",
    "a sun visor", "hey Bitsy", "the supervisor", "hey Ivan", "hey fiver", "hey buyer",
]

TRAIN_PIPER_VOICES = ["en_GB-vctk-medium", "en_US-l2arctic-medium"]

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
    """The phrase as a file name part; a comma, where voices pause, becomes "pause"."""
    return re.sub(r"[^a-z]+", "_", text.lower().replace(",", " pause ")).strip("_")


def count(folder: Path) -> int:
    return len(list(folder.glob("*.wav"))) if folder.exists() else 0


def generator_clips(folder: Path, texts: list[str], total: int, seed: int) -> None:
    """Tops the folder up to `total` clips; a rerun continues where it stopped."""
    have = count(folder)
    if have >= total:
        return
    piper_samples.it = ShuffledProduct(seed + have)
    piper_samples.generate_samples(
        text=texts,
        output_dir=folder,
        model=ROOT / "src" / "piper-sample-generator" / "models" / "en_US-libritts_r-medium.pt",
        max_samples=total - have,
        file_names=[f"{seed}-{have + index:06d}.wav" for index in range(total - have)],
        batch_size=32,
        **TRAIN_SETTINGS,
    )


def piper_voices(training: bool) -> list[Path]:
    voices = sorted((ROOT / "data" / "piper_voices").glob("*.onnx"))
    return [voice for voice in voices if (voice.stem in TRAIN_PIPER_VOICES) == training]


def piper_clips(folder: Path, texts: list[str], training: bool, total: int | None = None) -> None:
    """Piper voices say the texts; by default one pass over every speaker and setting."""
    if count(folder):
        return
    voices = piper_voices(training)
    settings = PIPER_TRAIN_SETTINGS if training else TEST_SETTINGS
    if total is None:
        combinations = len(settings["length_scales"]) * len(settings["noise_scales"])
        speakers = sum(piper_samples.PiperVoice.load(voice).config.num_speakers for voice in voices)
        total = speakers * combinations
    piper_samples.it = ShuffledProduct(3 if training else 7)
    piper_samples.generate_samples_onnx(
        text=texts, output_dir=folder, model=voices, max_samples=total,
        # The generator takes texts in turn, one per clip, so each name carries its phrase.
        file_names=[f"{index:05d}-{slug(texts[index % len(texts)])}.wav" for index in range(total)],
        **settings,
    )


def say_clips(folder: Path, texts: list[str]) -> None:
    """Every English macOS voice says every text, at two speaking rates."""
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


def main() -> None:
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    out = ROOT / "data" / "generated"
    steps = {
        "positive": lambda: generator_clips(out / "positive", TARGET, 40000, 1),
        "near_miss": lambda: generator_clips(out / "near_miss", NEAR_MISS_TRAIN, 20000, 2),
        "positive_piper": lambda: piper_clips(out / "positive_piper", TARGET, True, 8000),
        "near_miss_piper": lambda: piper_clips(out / "near_miss_piper", NEAR_MISS_TRAIN, True, 4000),
        "test_piper": lambda: (
            piper_clips(out / "test_positive_piper", TARGET, False),
            piper_clips(out / "test_near_miss_piper", NEAR_MISS_TEST, False),
        ),
        "test_say": lambda: (
            say_clips(out / "test_positive_say", ["hey visor", "hey, visor"]),
            say_clips(out / "test_near_miss_say", NEAR_MISS_TEST),
        ),
    }
    for step in sys.argv[2:]:
        steps[step]()
        print(f"done: {step}", flush=True)


if __name__ == "__main__":
    main()
