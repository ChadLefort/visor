"""Checks the integration parses and its JSON files load, without writing bytecode."""

import ast
import json
import sys
from pathlib import Path

directory = Path(sys.argv[1])

for path in sorted(directory.rglob("*.py")):
    ast.parse(path.read_text(), str(path))

loaded = {path: json.loads(path.read_text()) for path in sorted(directory.rglob("*.json"))}

# Home Assistant shows translations/en.json; strings.json is its source and must match.
if loaded[directory / "strings.json"] != loaded[directory / "translations" / "en.json"]:
    sys.exit("strings.json and translations/en.json differ.")

print(f"{directory} parses.")
