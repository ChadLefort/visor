# Visor wake words

On-device [microWakeWord](https://github.com/kahrendt/microWakeWord) models for "Hey Visor" and "OK Visor" running on the Home Assistant Voice Preview Edition (ESP32-S3), plus their training recipe.

- `hey_visor.tflite` + `hey_visor.json` and `ok_visor.tflite` + `ok_visor.json` are the quantized streaming models and ESPHome manifests.
- `targets.py` defines the three wake word targets (`hey_visor`, `ok_visor`, and bare `visor`), each with tailored positive phrasings, hard negatives, and held-out near-miss benchmarks.
- `train_hey_visor_colab.ipynb` and `training_parameters_colab.yaml` run the upgraded GPU recipe on Google Colab for one or all three targets.
- `setup.sh`, `download.py`, `generate.py`, `features.py`, `training_parameters.yaml`, `train.sh`, and `evaluate.py` run the training pipeline in order; `arena.py` measures tensor arena size.
- `requirements-*.in` resolve to the pinned `requirements-*.txt` files.

## How well they work

Both `hey_visor.tflite` (SHA-256 `9d0bc298...7d17`) and `ok_visor.tflite` (SHA-256 `49bb2921...576a`) are 62,304 bytes, comparable to stock models (52 to 81 KB). TFLite Micro measures a 25,607-byte tensor arena for each and the manifests request 33,000 bytes (stock `hey_jarvis` uses 20,333 / 22,860; `okay_nabu` uses 27,877 / 37,000). `minimum_esphome_version` is `2024.7.0`, validated with ESPHome `2026.11.0`.

All metrics below come from unseen evaluation audio streamed through the C feature frontend (30 ms steps, 5-frame probability average), trained with the Colab GPU recipe. **Moderately** is the manifest default.

### Hey Visor (`hey_visor`)

| Sensitivity    | Cutoff (of 255) | False accepts per hour, LibriSpeech | Recall, unseen Piper: quiet / noisy | Recall, pause cadence: quiet / noisy |
| -------------- | --------------- | ----------------------------------- | ----------------------------------- | ------------------------------------ |
| Slightly       | 0.99 (252)      | 0.09                                | 55.4% / 41.1%                       | 54.5% / 39.1%                        |
| **Moderately** | **0.97 (247)**  | **0.28**                            | **67.0% / 50.0%**                   | **65.5% / 50.9%**                    |
| Very           | 0.94 (240)      | 0.80                                | 75.0% / 63.4%                       | 75.5% / 65.5%                        |

### OK Visor (`ok_visor`)

| Sensitivity    | Cutoff (of 255) | False accepts per hour, LibriSpeech | Recall, unseen Piper: quiet / noisy | Recall, pause cadence: quiet / noisy |
| -------------- | --------------- | ----------------------------------- | ----------------------------------- | ------------------------------------ |
| Slightly       | 0.99 (252)      | 0.05                                | 51.1% / 37.4%                       | 48.2% / 24.1%                        |
| **Moderately** | **0.95 (242)**  | **0.28**                            | **74.8% / 58.3%**                   | **66.3% / 50.6%**                    |
| Very           | 0.88 (224)      | 0.89                                | 82.7% / 69.8%                       | 79.5% / 68.7%                        |

- **False accepts.** LibriSpeech dev/test (21.3 h). On LibriSpeech, stock `hey_jarvis` hits 0.05/h (cutoff 0.97) and `okay_nabu` hits 0.14/h (0.85).
- **Recall.** 222 unseen Piper clips (37 speakers across 23 held-out voices, split between regular and pause phrasings). Noisy mixes add held-out reverb, music, and noise at -5 to 10 dB SNR.
- **Near misses.** Across 24 held-out near-miss phrases (9 clips each) at Moderately, `hey_visor` hits 0% on 23 phrases and triggers 22.2% on "hey Ivan"; `ok_visor` hits 0% on 22 phrases and triggers 22.2% on "okay wider" and 11.1% on "okay Ivan".

Start at Moderately on hardware and tune from there. Bare `visor` is kept in `targets.py` for experimentation but is not committed (even at cutoff 0.99 it reaches 41.8% / 25.3% recall with 44.4% false triggers on "miser" and "visors").

## Install on the Voice PE

ESPHome compiles the models into the Voice PE firmware to run directly on the ESP32-S3 alongside stock wake words without Home Assistant's openWakeWord service.

1. Place `hey_visor.json` + `hey_visor.tflite` (and/or `ok_visor.json` + `ok_visor.tflite`) together in a directory readable by Device Builder, such as `/config/esphome/wakeword/`. Each manifest references its `.tflite` by filename alone.
2. Add the model(s) under `micro_wake_word` in your device YAML (paths resolve relative to the YAML directory):

   ```yaml
   micro_wake_word:
     models:
       - model: wakeword/hey_visor.json
         id: hey_visor
       - model: wakeword/ok_visor.json
         id: ok_visor
   ```

   Once this repository is public, `github://ChadLefort/visor/apps/home-assistant/wakeword/hey_visor.json@<commit>` (and `ok_visor.json`) works without copying files.

3. Install the firmware wirelessly from Device Builder.
4. Select **Hey Visor** and/or **OK Visor** on the Voice PE device page in Home Assistant.

The manifest `probability_cutoff` sets the default sensitivity. Wire the firmware's **Wake word sensitivity** select using `id(hey_visor).set_probability_cutoff(<0 to 255>)` and `id(ok_visor).set_probability_cutoff(<0 to 255>)` (rounded cutoff * 255).

## Licenses

**The committed `.tflite` and `.json` model files (`hey_visor.*` and `ok_visor.*`) are licensed [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) for non-commercial use only** due to upstream training data terms. The training scripts in this directory use the repository's MIT license.

| Piece                                                                                                                   | Used for                               | License                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [microWakeWord](https://github.com/kahrendt/microWakeWord) @4665173                                                     | training code, model architecture      | Apache-2.0                                                                                                                                                    |
| [piper-sample-generator](https://github.com/rhasspy/piper-sample-generator) v3.1.0                                      | synthesizing clips                     | MIT (its `pyproject.toml` says Apache-2.0)                                                                                                                    |
| [LibriTTS-R generator](https://huggingface.co/datasets/rhasspy/piper-checkpoints)                                       | voices of most training clips          | MIT checkpoint, trained on LibriTTS-R (CC BY 4.0)                                                                                                             |
| [Piper VCTK, L2-ARCTIC, and CMU ARCTIC voices](https://huggingface.co/rhasspy/piper-voices)                             | multi-speaker training clips           | MIT voices; VCTK data CC BY 4.0, CMU ARCTIC data permissive BSD-like, **L2-ARCTIC data CC BY-NC 4.0**, fine-tuned from lessac (Blizzard 2013, non-commercial) |
| [microWakeWord negative spectrograms](https://huggingface.co/datasets/kahrendt/microwakeword)                           | negatives, ambient validation and test | **CC BY-NC 4.0**, from CHiME-6, DiPCo (CDLA-Permissive 1.0), LibriSpeech, VOiCES (CC BY 4.0), FMA, FSD50K and WHAM! (CC BY-NC 4.0)                            |
| [MIT environmental impulse responses](https://huggingface.co/datasets/davidscripka/MIT_environmental_impulse_responses) | room reverberation                     | **unknown** (MIT McDermott lab survey, no license stated)                                                                                                     |
| [AudioSet](https://huggingface.co/datasets/agkphysics/AudioSet) balanced train, 4 parts                                 | background noise                       | labels CC BY 4.0; audio belongs to YouTube uploaders                                                                                                          |
| [FMA extra-small](https://huggingface.co/datasets/mchl914/fma_xsmall)                                                   | background music                       | tagged MIT, but individual tracks carry artists' Creative Commons terms (some NC or ND)                                                                       |

Negative spectrograms and L2-ARCTIC bind the model to CC BY-NC 4.0, matching microWakeWord's non-commercial personal-use guidance. LibriSpeech dev/test (CC BY 4.0), unseen Piper voices, and macOS `say` voices were used only for evaluation and are not committed.

## Train it again

### Train on Google Colab (GPU)

The fastest way to train `hey_visor` ("Hey Visor"), `ok_visor` ("OK Visor"), and bare `visor` ("Visor") with the expanded dataset and 24,000-step GPU schedule is [`train_hey_visor_colab.ipynb`](https://colab.research.google.com/github/ChadLefort/visor/blob/main/apps/home-assistant/wakeword/train_hey_visor_colab.ipynb):

1. Open [the Colab notebook](https://colab.research.google.com/github/ChadLefort/visor/blob/main/apps/home-assistant/wakeword/train_hey_visor_colab.ipynb) (or upload `train_hey_visor_colab.ipynb` in Colab) and select **Runtime → Change runtime type → T4 GPU** (or L4 / A100). If cloning while the repository is private, add a read-only `GITHUB_TOKEN` Colab Secret (or copy `apps/home-assistant/wakeword/` to `MyDrive/visor-wakeword/scripts/`).
2. In Cell 1, set `TARGETS` (default `"hey_visor,ok_visor,visor"` to train all three sequentially, or a single target like `"visor"`).
3. Run Cells 1–6 in order. The shared 13 GB datasets download once and cache on Google Drive under `MyDrive/visor-wakeword/cache/`. Each target builds its spectrogram mmaps (~60–70 GB) on Colab's fast local `/content` SSD, syncs checkpoints and final exports (`<target>.tflite`, `<target>.json`, `<target>_evaluation.json`) to `MyDrive/visor-wakeword/export/`, and cleans up its temporary SSD files before moving to the next target. Expect ~30–60 minutes per wake word on a T4 or L4 GPU (`SKIP_EXPORTED = True` resumes cleanly if Colab disconnects between targets).
4. Cell 6 prints a side-by-side sensitivity/recall/arena comparison, prints the ESPHome `micro_wake_word` YAML snippet for loading all trained models together, and downloads all exported files. Copy the `.tflite` and `.json` files back into `apps/home-assistant/wakeword/`.

The `colab` profile (`WAKEWORD_PROFILE=colab` / `--profile colab` + `training_parameters_colab.yaml`) improves on the original local recipe in four ways:

- **Pause variants:** 8 target phrasings in `generate.py` (`"hey visor"`, `"hey visor."`, `"hey visor!"`, `"hey visor?"`, `"hey, visor"`, `"hey, visor."`, `"hey, visor!"`, `"hey... visor"`) so 50% of positives include natural pause cadence (up from 20%).
- **Hard negatives:** expands `NEAR_MISS_TRAIN` with close phonetic confusers (`"hey ivan"`, `"hey diver"`, `"hey driver"`, `"hey fiver"`, `"hey buyer"`, `"hey cider"`, `"hey spider"`, `"hey glider"`, `"hey rider"`, `"hey tiger"`, `"hey fiber"`, `"hey viber"`, `"hey vito"`, `"advisors"`, `"hey advisory"`, `"revised"`, `"revise her"`, `"devised"`, `"devise her"`, `"televisor"`, `"improviser"`, `"eyeliner"`, `"hi visor"`, `"hey my sir"`, etc.) while preserving the 18 benchmark phrases and adding 6 brand-new unseen confusers to `NEAR_MISS_TEST`.
- **Broader multi-speaker Piper voices:** adds `en_US-arctic-medium` (18 speakers) alongside `en_GB-vctk-medium` (109) and `en_US-l2arctic-medium` (24) for 151 training speakers, leaving 23 unseen English Piper voices for evaluation.
- **GPU scale and decaying schedule:** synthesizes 60,000 LibriTTS-R positives, 36,000 LibriTTS-R near misses, 12,000 Piper positives, and 8,000 Piper near misses (`batch_size=64`), then trains 24,000 steps across three stages (`[12000, 8000, 4000]`, validating every 2,000 steps) with decaying learning rates (`[0.001, 0.0005, 0.0002]`), stepped negative class weights (`[20, 20, 25]`), and stronger sampling weights on multi-speaker Piper and hard near misses.

### Train locally (Apple Silicon)

Training on Apple Silicon requires `uv` and ~110 GB free disk space (uses 101 GB, including 57 GB of spectrogram features). After downloads, an M1 Pro (16 GB) finishes in ~2.5 hours (30 min generation, 45 min features, 65 min training, 5 min evaluation).

```sh
root=~/wakeword
./setup.sh $root                                   # pinned sources, generator, two venvs
$root/venv-mww/bin/python -I download.py $root fetch     # about 13 GB, capped at RATE=8M per second
$root/venv-mww/bin/python -I download.py $root prepare   # decode, resample to 16 kHz, hold out 10%
$root/venv-gen/bin/python -I generate.py $root positive near_miss positive_piper near_miss_piper test_piper test_say
$root/venv-mww/bin/python -I features.py $root
./train.sh $root                                   # pass training_parameters_colab.yaml as $2 for the 24k GPU schedule
mkdir -p "$root/out"
$root/venv-mww/bin/python -I evaluate.py $root \
  $root/trained_models/hey_visor/tflite_stream_state_internal_quant/stream_state_internal_quant.tflite \
  $root/out/evaluation.json
```

### Where it departs from the notebook

The recipe follows microWakeWord's `basic_training_notebook.ipynb` with six changes:

- **Updated dependencies.** Uses 4 AudioSet Parquet parts (replacing the removed `bal_train09.tar`), PyPI `pymicro-features` 2.0.2 macOS wheels, and pinned TensorFlow/TensorBoard versions.
- **Expanded data.** Generates 40,000 shuffled positives (vs. 1,000 sequential pairs), 8,000 Piper VCTK/L2-ARCTIC clips (133 accented speakers), and 24,000 negative near misses across 55 phrases in `generate.py`.
- **SpecAugment.** Enables two time and two frequency masks up to width 5.
- **Training and selection.** Trains 30,000 steps (vs. 10,000) and picks the best recall under 0.5 false accepts/hour on ambient validation audio.
- **Unseen evaluation.** Holds out 10% of reverb and noise clips and evaluates unseen voices through the streaming path in `evaluate.py`.
- **Resource caps.** Caps downloads at 8 MB/s with resume, uses 6 + 2 TensorFlow threads, and generates in batches of 32.
