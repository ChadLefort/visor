# Hey Visor wake word

A [microWakeWord](https://github.com/kahrendt/microWakeWord) model for "Hey Visor" that the Home Assistant Voice Preview Edition (Voice PE) runs on its ESP32-S3, and the recipe that trained it.

- `hey_visor.tflite` and `hey_visor.json`: the quantized streaming model and its ESPHome manifest.
- `setup.sh`, `download.py`, `generate.py`, `features.py`, `training_parameters.yaml`, `train.sh`, `evaluate.py`: the recipe, in the order it runs. `arena.py` measures the model's tensor arena for the manifest.
- `requirements-*.in` and the pinned `requirements-*.txt` they resolve to.

## How well it works

`hey_visor.tflite` is 62,304 bytes (SHA-256 `2f4aeb6a…542f`); the stock models are 52 to 81 KB. It runs in a 25,607 byte tensor arena, measured with TFLite Micro, and the manifest asks for 32,000. The stock manifests leave 12 and 33% over the same measurement (hey_jarvis needs 20,333 and asks for 22,860; okay_nabu 27,877 and 37,000). `minimum_esphome_version` is 2024.7.0, when ESPHome took v2 manifests; ESPHome 2026.10.2 validates the pair.

Every number below is from audio the model never trained on, run the way the device runs it: the C feature frontend, 30 ms steps, the average of the last 5 probabilities against the cutoff.

| Sensitivity    | Cutoff (of 255) | False accepts per hour, LibriSpeech | False accepts per hour, DiPCo | Recall, unseen Piper voices: quiet / noisy | Recall, macOS voices: quiet / noisy |
| -------------- | --------------- | ----------------------------------- | ----------------------------- | ------------------------------------------ | ----------------------------------- |
| Slightly       | 0.93 (237)      | 0.09                                | 0                             | 69% / 50%                                  | 61% / 49%                           |
| **Moderately** | **0.85 (217)**  | **0.38**                            | **0**                         | **78% / 60%**                              | **67% / 55%**                       |
| Very           | 0.75 (191)      | 0.89                                | 0.56                          | 85% / 71%                                  | 70% / 59%                           |

Moderately is the manifest's default.

- **False accepts:** LibriSpeech is its dev and test sets, 21.3 hours of read audiobooks, each chapter streamed as one recording. DiPCo is microWakeWord's test audio, a 5.3-hour dinner party, scored by its own test; the official firmware's sensitivity cutoffs are chosen on it. On the same LibriSpeech run the stock hey_jarvis makes 0.05 per hour at its default (0.97) and okay_nabu 0.14 (0.85).
- **Recall:** "Hey Visor" as 264 clips from 55 Piper speakers (24 voices) and 100 from 50 macOS `say` voices, some of them novelty voices like Bubbles and Boing that nothing recognizes. Noisy adds the recipe's augmentation from audio held out of training: room reverb, music and sound at -5 to 10 dB signal to noise.
- **A pause** after "hey" hurts: "Hey, Visor" spoken with a clear comma is caught 58% quiet and 39% noisy by Piper voices at Moderately, and less with macOS voices, which pause longer.
- **Near misses** at Moderately, about 120 clips each from the same unseen voices: "hey visa", "visit her", "hey jarvis", "visors", "a sun visor", "the supervisor", "hey Lisa", "hey wizard" and seven more never trigger it. "Hey Ivan" does 9% of the time, "advisor" 3% and "hey diver" 2.5%.
- **The recipe's own test** (held-out clips from the training voices, against DiPCo) reaches 80% recall with no false accepts from cutoff 0.79 up.

Read honestly: at the stock models' false-accept rate (Slightly) it catches about two of three clean phrases from voices it never heard, and half in noise. That's usable, not as good as Nabu Casa's models. Synthetic test voices are only a stand-in for people, so try it at Moderately on the device and move a step either way.

A first round, the notebook's recipe with more data, scored better on its own test but worse on new voices: at 0.09 false accepts per hour on LibriSpeech it caught 59% quiet and 35% noisy. Adding the two multi-speaker Piper voices and SpecAugment gave the model above.

## Install on the Voice PE

The model goes in the Voice PE's firmware: ESPHome builds it in, and the device runs it on the ESP32-S3 beside the official wake words. Home Assistant's openWakeWord service isn't involved.

1. Put `hey_visor.json` and `hey_visor.tflite` together in a folder the Device Builder can read, for example `/config/esphome/wakeword/` in Home Assistant (the folder holding the device YAMLs). The manifest names the model by its bare file name, so the pair works in any folder.
2. Add the model to the device YAML's `micro_wake_word` models. A relative path is read from the YAML's folder:

   ```yaml
   micro_wake_word:
     models:
       - model: wakeword/hey_visor.json
         id: hey_visor
   ```

   Once this repository is public, `github://ChadLefort/visor/apps/home-assistant/wakeword/hey_visor.json@<commit>` works the same without copying files.

3. Install the firmware wirelessly from the Device Builder.
4. In Home Assistant, open the Voice PE's device page and pick **Hey Visor** as its wake word.

The manifest's `probability_cutoff` is the default sensitivity. The firmware's **Wake word sensitivity** select can set the others below with `id(hey_visor).set_probability_cutoff(<0 to 255>)`, the cutoff times 255 rounded, as the official firmware does for its models.

## Licenses

**The model may be committed and shared, but only for non-commercial use.** It's derived from training data under non-commercial terms. So `hey_visor.tflite` and `hey_visor.json` are licensed [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), with credit to the sources below. Everything else in this folder (the recipe) is under the repository's MIT license.

What went into the model:

| Piece                                                                                                                   | Used for                               | License                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| [microWakeWord](https://github.com/kahrendt/microWakeWord) @4665173                                                     | training code, model architecture      | Apache-2.0                                                                                                                         |
| [piper-sample-generator](https://github.com/rhasspy/piper-sample-generator) v3.1.0                                      | synthesizing clips                     | MIT (its `pyproject.toml` says Apache-2.0)                                                                                         |
| [LibriTTS-R generator](https://huggingface.co/datasets/rhasspy/piper-checkpoints)                                       | voices of most training clips          | MIT checkpoint, trained on LibriTTS-R (CC BY 4.0)                                                                                  |
| [Piper VCTK and L2-ARCTIC voices](https://huggingface.co/rhasspy/piper-voices)                                          | voices of 12,000 training clips        | MIT voices; VCTK data CC BY 4.0, **L2-ARCTIC data CC BY-NC 4.0**, both fine-tuned from lessac (Blizzard 2013, non-commercial)      |
| [microWakeWord negative spectrograms](https://huggingface.co/datasets/kahrendt/microwakeword)                           | negatives, ambient validation and test | **CC BY-NC 4.0**, from CHiME-6, DiPCo (CDLA-Permissive 1.0), LibriSpeech, VOiCES (CC BY 4.0), FMA, FSD50K and WHAM! (CC BY-NC 4.0) |
| [MIT environmental impulse responses](https://huggingface.co/datasets/davidscripka/MIT_environmental_impulse_responses) | room reverberation                     | **unknown** (MIT McDermott lab survey, no license stated)                                                                          |
| [AudioSet](https://huggingface.co/datasets/agkphysics/AudioSet) balanced train, 4 parts                                 | background noise                       | labels CC BY 4.0; the audio is YouTube uploaders'                                                                                  |
| [FMA extra-small](https://huggingface.co/datasets/mchl914/fma_xsmall)                                                   | background music                       | tagged MIT, but FMA tracks carry their artists' Creative Commons terms, some NC or ND                                              |

The binding term is CC BY-NC 4.0, from the negative spectrograms and the L2-ARCTIC voice; the impulse responses, AudioSet and FMA audio don't allow more. microWakeWord's notebook says the same: models trained on this data are for non-commercial personal use.

Used only for testing, never in the model: LibriSpeech dev and test (CC BY 4.0), the other Piper voices (each voice's own license, some research-only) and macOS's `say` voices. None of that audio is committed.

## Train it again

On a Mac with Apple Silicon, uv and about 110 GB free (it filled 101 GB, 57 of them spectrogram features). After the downloads it took about 2.5 hours on an M1 Pro with 16 GB, shared with other work: about 30 minutes generating clips, 45 making features, 65 training and 5 evaluating.

```sh
root=~/wakeword
./setup.sh $root                                   # pinned sources, generator, two venvs
$root/venv-mww/bin/python -I download.py $root fetch     # about 13 GB, capped at RATE=8M per second
$root/venv-mww/bin/python -I download.py $root prepare   # decode, resample to 16 kHz, hold out 10%
$root/venv-gen/bin/python -I generate.py $root positive near_miss positive_piper near_miss_piper test_piper test_say
$root/venv-mww/bin/python -I features.py $root
./train.sh $root
$root/venv-mww/bin/python -I evaluate.py $root \
  $root/trained_models/hey_visor/tflite_stream_state_internal_quant/stream_state_internal_quant.tflite \
  $root/out/evaluation.json
```

### Where it departs from the notebook

The steps, augmentation, model shape and training flags are microWakeWord's `basic_training_notebook.ipynb`. The changes:

- **Data the notebook can't reach any more:** AudioSet's `bal_train09.tar` is gone from Hugging Face, so 4 of its Parquet parts stand in. The notebook's macOS fork of pymicro-features no longer builds; pymicro-features 2.0.2 on PyPI has macOS wheels and the same API. TensorFlow 2.21 no longer installs TensorBoard, which training needs, so it's pinned.
- **More and harder data:** 40,000 positives instead of 1,000, with wider speed, noise and speaker-blend settings, 8,000 more from Piper's VCTK and L2-ARCTIC voices (133 speakers with accents the generator lacks), and 24,000 near misses ("hey visa", "advisor", "visit her", "hey jarvis", "hey glados" and 50 more in `generate.py`) as a negative feature set. The generator walks speaker pairs in order, so a run that size would only reach the first 50 of the 800 voices it uses as the first speaker; `generate.py` shuffles the order with a fixed seed.
- **SpecAugment on:** two time and two frequency masks of up to 5, where the notebook has none.
- **Longer training, chosen for false accepts:** 30,000 steps instead of 10,000, and the kept weights are the best recall among those under 0.5 false accepts per hour on the ambient validation audio, instead of best recall alone.
- **An honest test:** 10% of the impulse responses and background audio is held out, and `evaluate.py` tests on voices no training clip used, in that held-out noise, through the device's streaming path.
- **Gentler on a shared machine:** downloads are capped at 8 MB/s and resume; training uses 6 + 2 TensorFlow threads; the generator runs batches of 32.
