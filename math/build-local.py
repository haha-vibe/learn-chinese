#!/usr/bin/env python3
"""Validate math/terms.json and regenerate math/terms.js from it.

terms.json is the source of truth: edit that, then run this script.
terms.js is the same data wrapped as a classic script, because browsers block
fetch() of a JSON file on file:// but do allow <script src>. It is what lets
math.html load its data by itself when opened with a double-click.

    python3 math/build-local.py           # validate + write terms.js
    python3 math/build-local.py --check   # validate + fail if terms.js is stale
"""
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC, OUT = HERE / "terms.json", HERE / "terms.js"
HAN = re.compile(r"[一-鿿]")  # same range as isHan in the pages
COMMANDS = {"frac": 2, "sqrt": 1, "root": 2, "bar": 1, "vec": 1, "cases": 2, "text": 1}
REQUIRED = ("id", "en", "zh", "pinyin", "us", "cn", "descEn", "descZh")


def check_pinyin(where, zh, pinyin, errors):
    han, syllables = len(HAN.findall(zh)), len(pinyin.split())
    if han != syllables:
        errors.append(f"{where}: {zh} has {han} characters but {syllables} pinyin syllables")


def check_eq(where, eq, errors):
    depth = 0
    for ch in eq:
        depth += (ch == "{") - (ch == "}")
        if depth < 0:
            break
    if depth:
        errors.append(f"{where}: unbalanced braces in {eq!r}")
    for cmd in re.findall(r"([a-z]{2,})\{", re.sub(r"text\{[^}]*\}", "", eq)):
        if cmd not in COMMANDS:
            errors.append(f"{where}: unknown command {cmd!r} in {eq!r}")


def validate(data):
    errors, seen = [], set()
    for group in data["groups"]:
        for t in group["terms"]:
            where = f'{group["id"]}/{t.get("id", "?")}'
            missing = [k for k in REQUIRED if t.get(k) in (None, "")]
            if missing:
                errors.append(f"{where}: missing {', '.join(missing)}")
                continue
            if t["id"] in seen:
                errors.append(f"{where}: duplicate id")
            seen.add(t["id"])
            check_pinyin(where, t["zh"], t["pinyin"], errors)
            for zh, pinyin in t.get("zhAlt", []):
                check_pinyin(where, zh, pinyin, errors)
            for system in ("us", "cn"):
                if t[system] not in (0, 4, 5, 6, 7, 8, 9, 10):
                    errors.append(f"{where}: bad {system} grade {t[system]!r}")
            if set(t.get("course", [])) - {"pre", "alg", "geo"}:
                errors.append(f"{where}: bad course {t['course']!r}")
            for eq in t.get("eq", []):
                check_eq(where, eq, errors)
    return errors, len(seen)


def main():
    raw = SRC.read_text(encoding="utf-8")
    errors, count = validate(json.loads(raw))
    if errors:
        sys.exit("terms.json has problems:\n  " + "\n  ".join(errors))
    js = ("// Generated from terms.json by build-local.py. Do not edit.\n"
          "window.MATH_TERMS = " + raw.strip() + ";\n")
    if "--check" in sys.argv[1:]:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != js:
            sys.exit("terms.js is stale: run python3 math/build-local.py")
        print(f"ok: {count} terms, terms.js is up to date")
    else:
        OUT.write_text(js, encoding="utf-8")
        print(f"ok: {count} terms, wrote {OUT.name}")


if __name__ == "__main__":
    main()
