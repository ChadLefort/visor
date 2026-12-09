"""Checks the integration parses, its JSON files load and its constants match Visor's voice
contract, without writing bytecode."""

import ast
import json
import sys
from pathlib import Path

directory = Path(sys.argv[1])
contract_path = (
    Path(__file__).resolve().parents[3]
    / "packages/shared/src/integrations/home-assistant-voice.fixtures.json"
)

trees = {path: ast.parse(path.read_text(), str(path)) for path in sorted(directory.rglob("*.py"))}

for path in sorted(directory.rglob("*.json")):
    json.loads(path.read_text())

constants = {
    node.targets[0].id: ast.literal_eval(node.value)
    for node in trees[directory / "const.py"].body
    if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)
}
contract = json.loads(contract_path.read_text())

if constants["VOICE_PATH"] != contract["voicePath"]:
    sys.exit(f"VOICE_PATH in const.py differs from {contract_path}.")

if constants["VOICE_KEY_PREFIX"] != contract["keyPrefix"]:
    sys.exit(f"VOICE_KEY_PREFIX in const.py differs from {contract_path}.")

if constants["TIMEOUT_SECONDS"] <= contract["replyWithinSeconds"]:
    sys.exit(f"TIMEOUT_SECONDS must outlast Visor's {contract['replyWithinSeconds']} second reply.")

fingerprint = next(
    node.value.args[0].value
    for node in trees[directory / "api.py"].body
    if isinstance(node, ast.Assign)
    and isinstance(node.targets[0], ast.Name)
    and node.targets[0].id == "FINGERPRINT"
)

if fingerprint != contract["fingerprintPattern"]:
    sys.exit(f"FINGERPRINT in api.py differs from {contract_path}.")

print(f"{directory} parses.")
