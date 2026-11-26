"""Wake word target definitions for Visor's microWakeWord models.

Defines the positive phrasings, adversarial hard negatives, held-out near-miss benchmarks, and
training overrides for each wake word target:
- hey_visor: "Hey Visor" (3 syllables, primary wake word)
- ok_visor:  "OK Visor" (4 syllables, alternate wake word)
- visor:     "Visor" (2 syllables, short bare wake word with stricter negative weighting)
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import re


@dataclass(frozen=True)
class WakeWordTarget:
    id: str
    wake_word: str
    phrases: tuple[str, ...]
    say_phrases: tuple[str, ...]
    near_miss_train: tuple[str, ...]
    near_miss_test: tuple[str, ...]
    negative_class_weight: tuple[int, int, int] = (20, 20, 25)
    fallback_cutoff: float = 0.85


HEY_VISOR_NEAR_MISS_TRAIN = (
    "hey visa", "hey vista", "hey vizier", "hey visit", "visit her", "advisor", "an advisor",
    "hey advisor", "the visor", "a visor", "sun visor", "visor", "hey jarvis", "hey siri",
    "hey wiser", "hey sir", "hey there", "hey vice", "hey bizarre", "hey geyser", "hey miser",
    "hey kaiser", "hey riser", "hey sizer", "hey razor", "hey laser", "supervisor", "divisor",
    "revisor", "provisor", "hey visual", "they visited", "okay visor", "hey vicar", "hey viper",
    "hey fisher", "hey glados", "hey google", "okay nabu", "hey mycroft", "alexa", "hey",
    "hey buddy", "hey you", "her visa", "the advisor said", "hey liza", "hey visage", "hi ivy",
    "hey eliza", "advise her", "the device", "hey victor", "a visitor", "hey visitor",
    # Hard negatives targeting the strongest false triggers on held-out evaluation.
    "hey ivan", "hey diver", "hey driver", "hey fiver", "hey buyer", "hey cider", "hey spider",
    "hey glider", "hey rider", "hey tiger", "hey fiber", "hey viber", "hey vito", "advisors",
    "hey advisory", "revised", "revise her", "devised", "devise her", "televisor", "improviser",
    "eyeliner", "hi visor", "hey my sir", "hey isaac", "hey ivy", "hey cyber", "my visor",
)

HEY_VISOR_NEAR_MISS_TEST = (
    "hey visa", "advisor", "visit her", "hey jarvis", "hey Lisa", "hey vito", "hey diver",
    "visors", "hey driver", "hey wizard", "pay visa", "advisors",
    "a sun visor", "hey Bitsy", "the supervisor", "hey Ivan", "hey fiver", "hey buyer",
    "hey piper", "hey diner", "hey wider", "hey irene", "hey slicer", "say visor",
)

OK_VISOR_NEAR_MISS_TRAIN = (
    "okay visa", "okay vista", "okay vizier", "okay visit", "okay advisor", "okay wiser",
    "okay sir", "okay there", "okay vice", "okay bizarre", "okay geyser", "okay miser",
    "okay kaiser", "okay riser", "okay sizer", "okay razor", "okay laser", "okay visual",
    "okay vicar", "okay viper", "okay fisher", "okay ivan", "okay diver", "okay driver",
    "okay fiver", "okay buyer", "okay cider", "okay spider", "okay glider", "okay rider",
    "okay tiger", "okay fiber", "okay viber", "okay vito", "okay isaac", "okay ivy",
    "okay cyber", "okay liza", "okay eliza", "okay victor", "okay visitor", "okay piper",
    "okay diner", "okay wider", "okay irene", "okay slicer", "okay advisory", "okay my sir",
    "okay nabu", "okay google", "okay jarvis", "okay siri", "okay glados", "okay mycroft",
    "okay", "okay then", "okay sure", "okay fine", "okay bye", "okay buddy", "okay you",
    "okay guys", "okay let's go", "oh kay", "alexa",
    "hey visor", "hi visor", "visor", "the visor", "a visor", "sun visor", "my visor", "visors",
    "advisor", "an advisor", "advisors", "supervisor", "the supervisor", "divisor", "revisor",
    "provisor", "televisor", "improviser", "revised", "revise her", "devised", "devise her",
    "visit her", "advise her", "eyeliner", "the device",
)

OK_VISOR_NEAR_MISS_TEST = (
    "okay visa", "okay nabu", "okay google", "advisor", "visit her", "okay jarvis", "okay Lisa",
    "okay vito", "okay diver", "visors", "okay driver", "okay wizard", "pay visa", "advisors",
    "a sun visor", "okay Bitsy", "the supervisor", "okay Ivan", "okay fiver", "okay buyer",
    "okay piper", "okay diner", "okay wider", "hey visor",
)

VISOR_NEAR_MISS_TRAIN = (
    # Compound -visor/-viser words and everyday noun phrases so casual mentions don't trigger.
    "advisor", "an advisor", "advisors", "advisory", "advise", "advise her", "advising",
    "supervisor", "the supervisor", "supervisors", "supervise", "supervising", "divisor",
    "divisors", "revisor", "provisor", "televisor", "improviser", "improvise", "revised",
    "revise", "revise her", "devised", "devise", "devise her", "the device", "devices",
    "sun visor", "a sun visor", "the visor", "my visor", "your visor", "helmet visor",
    "cap visor", "visors",
    # Direct 2-syllable phonetic confusers and rhymes.
    "visa", "visas", "vista", "vistas", "vizier", "visit", "visit her", "visited", "visiting",
    "visitor", "visitors", "visual", "visually", "visage", "vice", "vices", "vicar", "viper",
    "vipers", "viber", "vito", "victor", "victory", "vital", "virus", "viva", "vibe", "vibes",
    "vibrant", "wiser", "wise", "bizarre", "geyser", "miser", "kaiser", "riser", "risers",
    "sizer", "razor", "razors", "laser", "lasers", "blazer", "gazer", "taser", "fisher",
    "fissure", "diver", "divers", "driver", "drivers", "fiver", "buyer", "buyers", "cider",
    "spider", "spiders", "glider", "rider", "riders", "tiger", "tigers", "fiber", "fibers",
    "cyber", "cipher", "piper", "wiper", "slicer", "nicer", "wider", "diner", "liner",
    "eyeliner", "minor", "miner", "finer", "timer", "climber", "ivan", "isaac", "ivy", "irene",
    "liza", "eliza", "lisa", "wizard", "lizard", "blizzard", "scissor", "scissors", "freezer",
    "geezer", "teaser", "pleaser", "either", "neither", "rather", "whether", "weather",
    "father", "bother",
    # Other wake words.
    "hey jarvis", "jarvis", "hey siri", "siri", "alexa", "okay nabu", "nabu", "hey google",
    "glados", "mycroft",
)

VISOR_NEAR_MISS_TEST = (
    "visa", "advisor", "visit her", "jarvis", "Lisa", "vito", "diver", "visors", "driver",
    "wizard", "pay visa", "advisors", "a sun visor", "Bitsy", "the supervisor", "Ivan", "fiver",
    "buyer", "piper", "diner", "wider", "irene", "slicer", "miser",
)

TARGETS: dict[str, WakeWordTarget] = {
    "hey_visor": WakeWordTarget(
        id="hey_visor",
        wake_word="Hey Visor",
        phrases=(
            "hey visor",
            "hey visor.",
            "hey visor!",
            "hey visor?",
            "hey, visor",
            "hey, visor.",
            "hey, visor!",
            "hey... visor",
        ),
        say_phrases=("hey visor", "hey, visor"),
        near_miss_train=HEY_VISOR_NEAR_MISS_TRAIN,
        near_miss_test=HEY_VISOR_NEAR_MISS_TEST,
        negative_class_weight=(20, 20, 25),
        fallback_cutoff=0.85,
    ),
    "ok_visor": WakeWordTarget(
        id="ok_visor",
        wake_word="OK Visor",
        phrases=(
            "okay visor",
            "okay visor.",
            "okay visor!",
            "okay visor?",
            "okay, visor",
            "okay, visor.",
            "ok visor",
            "okay... visor",
        ),
        say_phrases=("okay visor", "okay, visor"),
        near_miss_train=OK_VISOR_NEAR_MISS_TRAIN,
        near_miss_test=OK_VISOR_NEAR_MISS_TEST,
        negative_class_weight=(20, 20, 25),
        fallback_cutoff=0.85,
    ),
    "visor": WakeWordTarget(
        id="visor",
        wake_word="Visor",
        phrases=(
            "visor",
            "visor.",
            "visor!",
            "visor?",
            "visor...",
            "Visor",
            "Visor.",
            "Visor!",
        ),
        say_phrases=("visor", "Visor!"),
        near_miss_train=VISOR_NEAR_MISS_TRAIN,
        near_miss_test=VISOR_NEAR_MISS_TEST,
        negative_class_weight=(25, 25, 30),
        fallback_cutoff=0.90,
    ),
}

DEFAULT_TARGET = "hey_visor"


def resolve_target(name: str) -> WakeWordTarget:
    key = name.strip().lower().replace("-", "_").replace(" ", "_")
    if key == "okay_visor":
        key = "ok_visor"
    if key not in TARGETS:
        valid = ", ".join(TARGETS)
        raise ValueError(f"Unknown wake word target {name!r}; expected one of: {valid}")
    return TARGETS[key]


def build_manifest(
    target: WakeWordTarget,
    *,
    probability_cutoff: float,
    sliding_window_size: int = 5,
    tensor_arena_size: int = 32000,
) -> dict:
    return {
        "type": "micro",
        "wake_word": target.wake_word,
        "author": "Visor",
        "website": "https://github.com/ChadLefort/visor",
        "model": f"{target.id}.tflite",
        "trained_languages": ["en"],
        "version": 2,
        "micro": {
            "probability_cutoff": round(float(probability_cutoff), 2),
            "feature_step_size": 10,
            "sliding_window_size": int(sliding_window_size),
            "tensor_arena_size": int(tensor_arena_size),
            "minimum_esphome_version": "2024.7.0",
        },
    }


def render_training_config(
    base_yaml: Path,
    target: WakeWordTarget,
    *,
    features_prefix: str = "features",
    train_dir: str | None = None,
) -> str:
    """Rewrites paths and negative class weights from a base YAML template without external deps."""
    text = base_yaml.read_text()
    resolved_train_dir = train_dir or f"trained_models/{target.id}"
    prefix = features_prefix.rstrip("/")
    text = re.sub(r"(?m)^train_dir:.*$", f"train_dir: {resolved_train_dir}", text)
    text = re.sub(
        r"(?m)^(\s*-\s*features_dir:\s*)features/",
        rf"\1{prefix}/",
        text,
    )
    weights = ", ".join(str(weight) for weight in target.negative_class_weight)
    text = re.sub(
        r"(?m)^negative_class_weight:.*$",
        f"negative_class_weight: [{weights}]",
        text,
    )
    return text
