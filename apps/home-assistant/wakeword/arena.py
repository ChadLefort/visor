"""Find the smallest TFLite Micro tensor arena a model loads and runs in, for its manifest.

ESPHome's micro_wake_word allocates `tensor_arena_size` bytes and fails to load a model that needs
more. tflite-micro's Python runtime only ships Linux x86_64 wheels, so run this in a container:

    docker run --rm --platform linux/amd64 -v "$PWD:/w" -w /w python:3.11-slim \
      sh -c 'pip install -q tflite-micro==0.dev20261111173224 && python -I arena.py hey_visor.tflite'

Its arena also holds the streaming state variables, which ESPHome keeps in a separate arena, so
the result is an upper bound.
"""

import sys

import numpy as np
from tflite_micro.python.tflite_micro import runtime


def runs(model: bytes, arena_size: int) -> bool:
    try:
        interpreter = runtime.Interpreter.from_bytes(model, arena_size=arena_size)
        details = interpreter.get_input_details(0)
        interpreter.set_input(np.zeros(details["shape"], dtype=details["dtype"]), 0)
        interpreter.invoke()
    except RuntimeError:
        return False
    return True


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    model = open(sys.argv[1], "rb").read()
    low, high = 1024, 1024 * 1024
    if not runs(model, high):
        sys.exit("the model does not run even in a 1 MB arena")
    while high - low > 16:
        middle = (low + high) // 2
        if runs(model, middle):
            high = middle
        else:
            low = middle
    print(f"{sys.argv[1]}: {len(model)} bytes, runs in a {high} byte arena")


if __name__ == "__main__":
    main()
