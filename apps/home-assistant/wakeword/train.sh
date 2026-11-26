#!/usr/bin/env bash
# Trains Hey Visor with microWakeWord, then quantizes it into the streaming model the Voice PE runs.
# The flags and model shape are basic_training_notebook.ipynb's.
# Usage: train.sh <root> [config.yaml]
#   Optional config path can also be passed via TRAINING_CONFIG (defaults to training_parameters.yaml).
#   Run setup.sh, download.py, generate.py and features.py first.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "${1:?usage: train.sh <root> [config.yaml]}" && pwd)"
config="${2:-${TRAINING_CONFIG:-$here/training_parameters.yaml}}"
if [ ! -f "$config" ]; then
  echo "training config not found: $config" >&2
  exit 1
fi
config="$(cd "$(dirname "$config")" && pwd)/$(basename "$config")"
cd "$root"
# Leave cores for whatever else the machine runs; raise these on a dedicated one.
export TF_NUM_INTRAOP_THREADS="${TF_NUM_INTRAOP_THREADS:-6}" TF_NUM_INTEROP_THREADS="${TF_NUM_INTEROP_THREADS:-2}"
"$root/venv-mww/bin/python" -m microwakeword.model_train_eval \
  --training_config="$config" \
  --train 1 \
  --restore_checkpoint 1 \
  --test_tf_nonstreaming 0 \
  --test_tflite_nonstreaming 0 \
  --test_tflite_nonstreaming_quantized 0 \
  --test_tflite_streaming 0 \
  --test_tflite_streaming_quantized 1 \
  --use_weights best_weights \
  mixednet \
  --pointwise_filters "64,64,64,64" \
  --repeat_in_block "1, 1, 1, 1" \
  --mixconv_kernel_sizes '[5], [7,11], [9,15], [23]' \
  --residual_connection "0,0,0,0" \
  --first_conv_filters 32 \
  --first_conv_kernel_size 5 \
  --stride 3
