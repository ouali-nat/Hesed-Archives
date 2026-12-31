#!/usr/bin/env python3
"""Force the initial native Android status bar to black with light icons."""
import re
import sys
from pathlib import Path

root = Path(sys.argv[1])
style_pattern = re.compile(
    r'(<style\b[^>]*\bname=["\'](AppTheme\.NoActionBar|AppTheme\.NoActionBarLaunch)["\'][^>]*>)(.*?)(</style>)',
    re.S,
)
targets = {
    "android:statusBarColor": "#000000",
    "android:windowLightStatusBar": "false",
}
found = set()

def update(match: re.Match) -> str:
    opening, name, body, closing = match.groups()
    found.add(name)
    for item, value in targets.items():
        item_pattern = re.compile(
            r'<item\s+name=["\']' + re.escape(item) + r'["\']>.*?</item>',
            re.S,
        )
        replacement = f'<item name="{item}">{value}</item>'
        if item_pattern.search(body):
            body = item_pattern.sub(replacement, body)
        else:
            body += "\n        " + replacement
    return opening + body + closing

for file in root.glob("values*/*.xml"):
    original = file.read_text(encoding="utf-8")
    updated = style_pattern.sub(update, original)
    if updated != original:
        file.write_text(updated, encoding="utf-8")

if "AppTheme.NoActionBar" not in found:
    raise SystemExit("Le thème Android principal AppTheme.NoActionBar est introuvable.")
if "AppTheme.NoActionBarLaunch" not in found:
    raise SystemExit("Le thème de lancement AppTheme.NoActionBarLaunch est introuvable.")

print("Thèmes Android principal et de lancement : barre noire, icônes claires.")
