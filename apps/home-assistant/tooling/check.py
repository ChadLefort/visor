"""Checks the integration parses and its JSON files load, without writing bytecode."""

import ast
import json
import sys
from pathlib import Path

folder = Path(sys.argv[1])

for path in sorted(folder.rglob("*.py")):
    ast.parse(path.read_text(), str(path))

loaded = {path: json.loads(path.read_text()) for path in sorted(folder.rglob("*.json"))}

# Home Assistant shows translations/en.json; strings.json is its source and must match.
if loaded[folder / "strings.json"] != loaded[folder / "translations" / "en.json"]:
    sys.exit("strings.json and translations/en.json differ.")

print(f"{folder} parses.")
