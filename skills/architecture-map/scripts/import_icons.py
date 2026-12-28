#!/usr/bin/env python3
"""Use Microsoft's official product icons instead of the neutral ones.

This project does not ship Microsoft's product icons. Download the packages yourself, after
reading and accepting the icon terms on each page:

  Power Platform  https://learn.microsoft.com/power-platform/guidance/icons
  Azure           https://learn.microsoft.com/azure/architecture/icons/
  Microsoft Entra https://learn.microsoft.com/entra/architecture/architecture-icons

Then run:  python3 import_icons.py <download.zip> [<download.zip> ...]

The icons land in assets/icons-microsoft/ (ignored by git). build.py prefers them automatically.
"""
import json, sys, zipfile
from pathlib import Path

ASSETS = Path(__file__).resolve().parent.parent / "assets"
TARGET = ASSETS / "icons-microsoft"


def main():
    if len(sys.argv) < 2 or sys.argv[1] in ("-h", "--help"): sys.exit(__doc__)
    names = json.loads((ASSETS / "icons/microsoft-names.json").read_text(encoding="utf-8"))
    TARGET.mkdir(exist_ok=True)
    for path in sys.argv[1:]:
        found = 0
        with zipfile.ZipFile(path) as z:
            files = [n for n in z.namelist() if n.lower().endswith(".svg")]
            for icon, wanted in names.items():
                # Azure puts a number in front of the name, so compare the end of the file name.
                hit = next((n for n in files if n.rsplit("/", 1)[-1].endswith(wanted)), None)
                if hit: (TARGET / f"{icon}.svg").write_bytes(z.read(hit)); found += 1
        print(f"{Path(path).name}: {found} icons")
    missing = [n for n in names if not (TARGET / f"{n}.svg").exists()]
    if missing: print("Still neutral:", ", ".join(missing))


if __name__ == "__main__": main()
