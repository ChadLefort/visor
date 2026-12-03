"""Augment the Hey Visor clips and save their spectrograms, as microWakeWord's notebook does.

Writes <root>/features/<set> for the generated positives and near misses (from the LibriTTS-R
generator and from the Piper training voices), each with training, validation and testing Ragged
Mmaps. The augmentation settings and splits are the notebook's; the background audio and impulse
responses are only the training 90% (download.py holds the rest out for evaluate.py), and the
generated near misses become negative feature sets beside the downloaded ones.

Usage: python -I features.py [--generated-dir DIR] [--features-dir DIR] <root>
"""

import argparse
import os
import sys
from pathlib import Path

from microwakeword.audio.augmentation import Augmentation
from microwakeword.audio.clips import Clips
from microwakeword.audio.spectrograms import SpectrogramGeneration
from mmap_ninja.ragged import RaggedMmap

AUGMENTATION_PROBABILITIES = {
    "SevenBandParametricEQ": 0.1,
    "TanhDistortion": 0.1,
    "PitchShift": 0.1,
    "BandStopFilter": 0.1,
    "AddColorNoise": 0.1,
    "AddBackgroundNoise": 0.75,
    "Gain": 1.0,
    "RIR": 0.5,
}


AUGMENTATION_SHAPE = {
    "augmentation_duration_s": 3.2,
    "min_jitter_s": 0.195,
    "max_jitter_s": 0.205,
}


def augmenter(data: Path, split: str) -> Augmentation:
    return Augmentation(
        augmentation_probabilities=AUGMENTATION_PROBABILITIES,
        impulse_paths=[str(data / "mit_rirs" / split)],
        background_paths=[str(data / "fma_16k" / split), str(data / "audioset_16k" / split)],
        background_min_snr_db=-5,
        background_max_snr_db=10,
        **AUGMENTATION_SHAPE,
    )


def save_features(clips_dir: Path, out_dir: Path, data: Path) -> None:
    clips = Clips(
        input_directory=str(clips_dir),
        file_pattern="*.wav",
        max_clip_duration_s=None,
        remove_silence=False,
        random_split_seed=10,
        split_count=0.1,
    )
    augment = augmenter(data, "train")
    # The notebook's splits: training repeats each clip twice and slides 10 frames to mimic
    # streaming; validation slides too; testing is one unslid pass for the streaming model.
    for split, split_name, repetition, slide_frames in (
        ("training", "train", 2, 10),
        ("validation", "validation", 1, 10),
        ("testing", "test", 1, 1),
    ):
        mmap = out_dir / split / "wakeword_mmap"
        if mmap.exists():
            continue
        mmap.parent.mkdir(parents=True, exist_ok=True)
        spectrograms = SpectrogramGeneration(
            clips=clips, augmenter=augment, slide_frames=slide_frames, step_ms=10,
        )
        RaggedMmap.from_generator(
            out_dir=str(mmap),
            sample_generator=spectrograms.spectrogram_generator(split=split_name, repeat=repetition),
            batch_size=100,
            verbose=True,
        )
        print(f"done: {out_dir.name} {split}", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Build augmented spectrogram mmaps for a wake word target.")
    parser.add_argument("root", type=Path, help="Training root directory")
    parser.add_argument("--generated-dir", type=Path, default=None, help="Directory containing generated WAV directories")
    parser.add_argument("--features-dir", type=Path, default=None, help="Output directory for spectrogram features")
    args = parser.parse_args(sys.argv[1:])

    root = args.root.resolve()
    data = root / "data"
    generated = args.generated_dir.resolve() if args.generated_dir else data / "generated"
    features_out = args.features_dir.resolve() if args.features_dir else root / "features"
    os.chdir(root)
    for name in ("positive", "near_miss", "positive_piper", "near_miss_piper"):
        save_features(generated / name, features_out / name, data)


if __name__ == "__main__":
    main()
