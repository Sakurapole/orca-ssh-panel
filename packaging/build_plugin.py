#!/usr/bin/env python3
"""Build the self-contained Orca adapter bundle."""
from __future__ import annotations
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "orca-plugin.json"
OUTPUT = ROOT / "dist" / "orca-ssh-resource-panel-0.1.0.zip"

def build(output: Path = OUTPUT) -> Path:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    files = [MANIFEST.name, *manifest["files"]]
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        for relative in files:
            path = ROOT / relative
            if not path.is_file():
                raise FileNotFoundError(path)
            archive.write(path, relative)
    return output

if __name__ == "__main__":
    print(build())
