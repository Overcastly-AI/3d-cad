#!/usr/bin/env python3
"""American English in everything people read (founder, 2026-12-25).

The app said "colour", "aluminium", "centre" and "storey" to a user who writes
color, aluminum, center and story. This fails on a British spelling in:

  1. every string and JSX text of the web app and the design package
     (scripts/ts-strings.mjs extracts them with the TypeScript parser);
  2. every string the Python packages and services can print, and the
     docstrings of ``packages/loft-script``, which are its public reference;
  3. the summaries and descriptions of the generated API contracts, which is
     where a wire model's docstring reaches a reader;
  4. the prose of the Markdown docs, outside code blocks, code spans and links.

Not read, on purpose: code comments and internal docstrings, tests, goldens,
migrations, scripts, third-party notices and license texts.

A stored key keeps its spelling for good (``aluminium_6061``), so a word is
skipped where it is part of a name and not of a sentence: joined to ``_`` or a
digit, inside camelCase, or in a string that is one lowercase token
(``edge_to_centre``, ``drawing-centre-mark``, ``centre``). What is left and
still right as it is goes in ``scripts/spelling-allowlist.json``: path -> the
exact words that file may use, with the reason. An entry that no longer
matches anything fails as stale, so the list only shrinks.

The word table holds only spellings that are wrong in American English. Words
both use (gauge, timber, towards, disc) are not in it.

    python3 scripts/check-spelling.py
    python3 scripts/check-spelling.py --self-test   # prove it can fail
"""

from __future__ import annotations

import contextlib
import io
import json
import re
import subprocess
import sys
import tempfile
import tokenize
from collections.abc import Iterable, Iterator
from pathlib import Path
from typing import NamedTuple, cast

REPO_ROOT = Path(__file__).resolve().parent.parent
ALLOWLIST_REL = "scripts/spelling-allowlist.json"
EXTRACTOR = REPO_ROOT / "scripts" / "ts-strings.mjs"

#: The least each surface yields today is far above this; a broken filter or
#: extractor that yields nothing must not read as a clean tree.
MIN_TEXTS = {"web": 5000, "python": 5000, "contract": 1000, "docs": 1000}

#: British -> American, matched anywhere in a lowercased word ("recoloured").
#: Longer spellings come first where one contains another.
_PARTS: tuple[tuple[str, str], ...] = (
    ("aluminium", "aluminum"),
    ("colour", "color"),
    ("behaviour", "behavior"),
    ("neighbour", "neighbor"),
    ("favour", "favor"),
    ("flavour", "flavor"),
    ("honour", "honor"),
    ("harbour", "harbor"),
    ("labour", "labor"),
    ("vapour", "vapor"),
    ("armour", "armor"),
    ("rigour", "rigor"),
    ("centreline", "centerline"),
    ("centring", "centering"),
    ("centred", "centered"),
    ("centre", "center"),
    ("fibre", "fiber"),
    ("theatre", "theater"),
    ("calibre", "caliber"),
    ("manoeuvred", "maneuvered"),
    ("manoeuvre", "maneuver"),
    ("mitred", "mitered"),
    ("mitre", "miter"),
    ("mitring", "mitering"),
    ("metre", "meter"),
    ("litre", "liter"),
    ("storeys", "stories"),
    ("storey", "story"),
    ("licence", "license"),
    ("defence", "defense"),
    ("offence", "offense"),
    ("catalogued", "cataloged"),
    ("cataloguing", "cataloging"),
    ("catalogue", "catalog"),
    ("analogue", "analog"),
    ("artefact", "artifact"),
    ("mould", "mold"),
    ("draught", "draft"),
    ("sulph", "sulf"),
    ("plough", "plow"),
    ("anticlockwise", "counterclockwise"),
    ("sceptic", "skeptic"),
    ("acknowledgement", "acknowledgment"),
    ("judgement", "judgment"),
    ("aeroplane", "airplane"),
    ("aerofoil", "airfoil"),
    ("skilful", "skillful"),
)

#: British -> American, whole words.
_WORDS: dict[str, str] = {
    "grey": "gray",
    "greys": "grays",
    "greyed": "grayed",
    "greying": "graying",
    "greyer": "grayer",
    "tyre": "tire",
    "tyres": "tires",
    "kerb": "curb",
    "kerbs": "curbs",
    "cheque": "check",
    "cheques": "checks",
    "programme": "program",
    "programmes": "programs",
    "ageing": "aging",
    "whilst": "while",
    "amongst": "among",
    "learnt": "learned",
    "spelt": "spelled",
    "spoilt": "spoiled",
    "fulfil": "fulfill",
    "fulfils": "fulfills",
    "enrol": "enroll",
    "instalment": "installment",
    "practise": "practice",
    "practised": "practiced",
    "practising": "practicing",
    "jewellery": "jewelry",
}

#: Verbs that double the L in British English only.
_DOUBLED_L = re.compile(
    r"^(.*(?:model|label|cancel|travel|level|signal|total|dial|channel|tunnel"
    r"|bevel|chisel|pencil|marshal|equal|counsel|swivel|unravel|shovel|fuel"
    r"|panel|initial|funnel|parcel))l(ed|ing|er|ers|able)$"
)

#: "is" after a vowel is another word (noise, raise), so a consonant is asked.
_ISE = re.compile(r"^(.{2,}[^aeiou])is(e|ed|es|er|ers|ing|able|ation|ations|ational)$")
_YSE = re.compile(r"^(.*(?:anal|paral|catal|hydrol|electrol))ys(e|ed|er|ers|ing)$")
#: Words that end this way in American English too.
_ISE_KEPT = re.compile(
    r"advertis|advis|aris|chastis|chemis|circumcis|compris|compromis|concis"
    r"|demis|devis|enterpris|excis|exercis|expertis|franchis|improvis|incis"
    r"|merchandis|mortis|paradis|precis|premis|promis|repris|revis|supervis"
    r"|surmis|surpris|televis|treatis|sunris|wis(?:e|er|ing)$"
)

#: "studs on centres" is one phrase in American framing: "on center".
_PHRASES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b([Oo]n) (?:centre|center)s\b"), r"\1 center"),
    (re.compile(r"\b([Pp])er cent\b"), r"\1ercent"),
)


def _match_case(source: str, target: str) -> str:
    if source.isupper():
        return target.upper()
    return target[:1].upper() + target[1:] if source[:1].isupper() else target


def american(word: str) -> str | None:
    """The American spelling of one word, or None when it already is."""
    low = word.lower()
    out = _WORDS.get(low)
    if out is None:
        out = low
        for british, target in _PARTS:
            out = out.replace(british, target)
        out = _DOUBLED_L.sub(r"\1\2", out)
        out = _YSE.sub(r"\1yz\2", out)
        if not _ISE_KEPT.search(out):
            out = _ISE.sub(r"\1iz\2", out)
    return None if out == low else _match_case(word, out)


#: A word on its own: not joined to a digit or `_`, which make it a name.
_WORD = re.compile(r"(?<![A-Za-z0-9_])[A-Za-z]+(?![A-Za-z0-9_])")
_CAMEL = re.compile(r"[a-z][A-Z]")
#: A whole string that is one key, id, path or selector: no space, no capital.
_KEY = re.compile(r"[^\sA-Z]*")
#: Names inside prose: a URL, an HTML name attribute, a bracketed selector, an
#: ALL-CAPS-WITH-HYPHENS id, a path or file name.
_NAMES = re.compile(
    r"https?://\S+|\b(?:data-[\w-]+|id|class|href)=[\"'][^\"']*[\"']"
    r"|\[[^\]\s]*=[^\]]*\]|\b[A-Z0-9]+(?:-[A-Z0-9]+)+\b"
    r"|(?:[\w.-]+/)+[\w.-]+|\b[\w-]+\.(?:py|tsx?|mjs|sh|md|json|png|step|stl|loft)\b"
)


def british(text: str) -> Iterator[tuple[int, int, str]]:
    """``(start, end, American)`` for every British spelling in a text."""
    if _KEY.fullmatch(text.strip("\"'`")):
        return
    masked = _NAMES.sub(lambda m: " " * len(m.group()), text)
    taken = -1
    spans: list[tuple[int, int, str]] = []
    for pattern, target in _PHRASES:
        for m in pattern.finditer(masked):
            if m.expand(target) != m.group():
                spans.append((m.start(), m.end(), m.expand(target)))
    phrases = list(spans)
    for m in _WORD.finditer(masked):
        if _CAMEL.search(m.group()):
            continue
        if any(a <= m.start() < b for a, b, _ in phrases):
            continue
        better = american(m.group())
        if better is not None:
            spans.append((m.start(), m.end(), better))
    for span in sorted(spans):
        if span[0] > taken:
            taken = span[1]
            yield span


class Text(NamedTuple):
    """One text a person can read, where its source starts, and its surface."""

    path: str
    line: int
    text: str
    surface: str


def tracked(root: Path, *patterns: str) -> list[str]:
    out = subprocess.run(
        ["git", "ls-files", "-z", "--", *patterns],
        cwd=root,
        check=True,
        capture_output=True,
    ).stdout.decode()
    return [rel for rel in out.split("\0") if rel and (root / rel).is_file()]


# --- web -------------------------------------------------------------------

_WEB_TEST = re.compile(r"\.test\.tsx?$|(^|/)test/|(^|/)fixtures/")


def web_texts(root: Path) -> list[Text]:
    paths = [
        rel
        for rel in tracked(root, "apps/web/src", "packages/design/src")
        if rel.endswith((".ts", ".tsx")) and not _WEB_TEST.search(rel)
    ]
    done = subprocess.run(
        ["node", str(EXTRACTOR)],
        cwd=root,
        input="\n".join(paths),
        check=True,
        capture_output=True,
        text=True,
    )
    rows = (json.loads(line) for line in done.stdout.splitlines())
    return [Text(path, line, text, "web") for path, line, text in rows]


# --- python ----------------------------------------------------------------

_LAYOUT = (tokenize.NEWLINE, tokenize.NL, tokenize.INDENT, tokenize.DEDENT)
_SILENT = (*_LAYOUT, tokenize.COMMENT, tokenize.ENCODING)
_FSTRING_MIDDLE = getattr(tokenize, "FSTRING_MIDDLE", -1)


def python_strings(source: str, *, docstrings: bool) -> Iterator[tuple[int, str]]:
    """``(line, text)`` of every string literal; docstrings only when asked."""
    before = tokenize.NEWLINE
    for token in tokenize.generate_tokens(io.StringIO(source).readline):
        if token.type == tokenize.STRING:
            if docstrings or before != tokenize.NEWLINE:
                yield token.start[0], token.string
        elif token.type == _FSTRING_MIDDLE:
            yield token.start[0], token.string
        if token.type not in _SILENT:
            before = token.type
        elif token.type == tokenize.NEWLINE:
            before = tokenize.NEWLINE


def python_texts(root: Path) -> list[Text]:
    out: list[Text] = []
    for rel in tracked(root, "packages/*/src/*.py", "services/*/src/*.py"):
        public = rel.startswith("packages/loft-script/")
        source = (root / rel).read_text()
        for line, text in python_strings(source, docstrings=public):
            out.append(Text(rel, line, text, "python"))
    return out


# --- contracts --------------------------------------------------------------


def _described(node: object, at: str) -> Iterator[tuple[str, str]]:
    if isinstance(node, dict):
        for key, value in cast("dict[str, object]", node).items():
            if key in ("description", "summary") and isinstance(value, str):
                yield f"{at}/{key}", value
            else:
                yield from _described(value, f"{at}/{key}")
    elif isinstance(node, list):
        for i, value in enumerate(cast("list[object]", node)):
            yield from _described(value, f"{at}/{i}")


def contract_texts(root: Path) -> list[Text]:
    return [
        Text(f"{rel}#{at}", 0, text, "contract")
        for rel in tracked(root, "packages/contracts/*.json")
        for at, text in _described(json.loads((root / rel).read_text()), "")
    ]


# --- docs -------------------------------------------------------------------

#: Legal texts and upstream's own words, and the instructions agents run on.
_NOT_OUR_PROSE = ("vendor/", "deploy/licenses/", ".claude/", "CLAUDE.md")
#: Code blocks, code spans, link and image targets, HTML comments.
_MARKUP = re.compile(
    r"^ *(```|~~~).*?^ *\1[^\n]*$|(`+)(?!`).+?(?<!`)\2(?!`)|\]\([^)]*\)|<!--.*?-->",
    re.S | re.M,
)


def prose(markdown: str) -> str:
    """The Markdown with everything that is not prose blanked, offsets kept."""
    return _MARKUP.sub(lambda m: re.sub(r"[^\n]", " ", m.group()), markdown)


def doc_texts(root: Path) -> list[Text]:
    out: list[Text] = []
    for rel in tracked(root, "*.md"):
        if not rel.startswith(_NOT_OUR_PROSE):
            lines = prose((root / rel).read_text()).splitlines()
            out += [Text(rel, n, t, "docs") for n, t in enumerate(lines, 1) if t]
    return out


# --- the check --------------------------------------------------------------


class Allowed(NamedTuple):
    words: frozenset[str]
    reason: str


def load_allowlist(path: Path) -> dict[str, Allowed]:
    raw = cast("dict[str, dict[str, object]]", json.loads(path.read_text()))
    out: dict[str, Allowed] = {}
    for rel, entry in raw["files"].items():
        fields = cast("dict[str, object]", entry)
        words, reason = fields.get("words"), fields.get("reason")
        if not isinstance(words, list) or not words or not reason:
            raise ValueError(f"{path}: {rel} needs `words` and a `reason`")
        listed = frozenset(str(w) for w in cast("list[object]", words))
        out[rel] = Allowed(listed, str(reason))
    return out


def check(texts: Iterable[Text], allowed: dict[str, Allowed]) -> list[str]:
    """Every British spelling not allowed, then every allowance nobody uses."""
    problems: list[str] = []
    used: set[tuple[str, str]] = set()
    for item in texts:
        for start, end, better in british(item.text):
            word = item.text[start:end]
            if item.path in allowed and word in allowed[item.path].words:
                used.add((item.path, word))
                continue
            line = item.line + item.text.count("\n", 0, start)
            around = " ".join(item.text[max(0, start - 30) : end + 30].split())
            problems.append(
                f"{item.path}:{line}: {word!r} is {better!r} in American "
                f"English (...{around}...)"
            )
    for rel, entry in sorted(allowed.items()):
        for word in sorted(entry.words):
            if (rel, word) not in used:
                problems.append(f"{ALLOWLIST_REL}: {rel} no longer uses {word!r}")
    return problems


def run(root: Path) -> int:
    texts = [
        *web_texts(root),
        *python_texts(root),
        *contract_texts(root),
        *doc_texts(root),
    ]
    counts = {surface: 0 for surface in MIN_TEXTS}
    for item in texts:
        counts[item.surface] += 1
    for surface, floor in MIN_TEXTS.items():
        if counts[surface] < floor:
            print(
                f"check-spelling: only {counts[surface]} {surface} texts found "
                f"(floor {floor}); the extraction is broken, refusing to pass"
            )
            return 1
    allowed = load_allowlist(root / ALLOWLIST_REL)
    problems = check(texts, allowed)
    for line in problems:
        print(f"FAIL {line}")
    if problems:
        print(
            f"check-spelling: {len(problems)} problem(s). A stored key or a quote "
            f"that must stay goes in {ALLOWLIST_REL} with its reason."
        )
        return 1
    found = ", ".join(f"{n} {surface}" for surface, n in counts.items())
    print(f"check-spelling: ok, {found} texts, {len(allowed)} file(s) allowlisted")
    return 0


# --- self-test --------------------------------------------------------------

#: text -> what it should say; the same text means "leave it alone".
_CASES: tuple[tuple[str, str], ...] = (
    ('"Body colour"', '"Body color"'),
    ('"Centre of mass"', '"Center of mass"'),
    ('"DIMENSIONS ARE IN MILLIMETRES"', '"DIMENSIONS ARE IN MILLIMETERS"'),
    ("Aluminium 6061, grey", "Aluminum 6061, gray"),
    ("centred, mitred, catalogued", "centered, mitered, cataloged"),
    ("modelled, labelling, cancelled", "modeled, labeling, canceled"),
    ("It normalises, analysed", "It normalizes, analyzed"),
    ("an optimisation", "an optimization"),
    ("the storey below, two storeys", "the story below, two stories"),
    ("16 in on centres", "16 in on center"),
    ("5 per cent", "5 percent"),
    ("the hole-centre dimension", "the hole-center dimension"),
    # American already, or right in both.
    ("Otherwise revise, exercise, advise", "Otherwise revise, exercise, advise"),
    ("precise noise promised, raised", "precise noise promised, raised"),
    ("mortised timber, gauge, dialog", "mortised timber, gauge, dialog"),
    ("controlled, installed, cancellation", "controlled, installed, cancellation"),
    ("clockwise and counterclockwise", "clockwise and counterclockwise"),
    # Names, not prose.
    ("the `circle_centre` or aluminium_6061", "the `circle_centre` or aluminium_6061"),
    ('"drawing-centre-mark"', '"drawing-centre-mark"'),
    ('"centre"', '"centre"'),
    ('a <g data-testid="centre-mark">', 'a <g data-testid="centre-mark">'),
    ("see bodyColours and QA-CENTRE-MARKS", "see bodyColours and QA-CENTRE-MARKS"),
    ("see docs/colour/notes and colours.py", "see docs/colour/notes and colours.py"),
    ("at https://example.org/colour now", "at https://example.org/colour now"),
)

_WEB_SAMPLE = """\
import { a } from "./the colour file";
// a comment about colour
type T = "a colour type";
const label = "Body colour";
const near = `centre at ${x} millimetres`;
export const V = () => (
  <p data-testid="a colour id" title="Grey one">
    {/* a colour comment */}
    The aluminium part
  </p>
);
"""

_PYTHON_SAMPLE = '''\
"""A module about colour."""
# a comment about colour
def f(x: int) -> str:
    """Internal colour docstring."""
    return "Pick a colour" + f"the centre is {x} millimetres away"
'''

_DOC_SAMPLE = """\
# The colour of a part

A `colour value` and [the centre](./centre page.md).

```bash
echo the colour
```

Plain grey.
"""


def corrected(text: str) -> str:
    for start, end, better in reversed(list(british(text))):
        text = text[:start] + better + text[end:]
    return text


def _tree(root: Path, files: dict[str, str]) -> None:
    for rel, text in files.items():
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_text(text)
    subprocess.run(["git", "init", "-q", "--template="], cwd=root, check=True)
    subprocess.run(["git", "add", "."], cwd=root, check=True)


def self_test() -> int:
    failed = 0

    def expect(name: str, got: object, want: object) -> None:
        nonlocal failed
        ok = got == want
        failed += not ok
        print(f"{'ok  ' if ok else 'FAIL'} {name}" + ("" if ok else f": {got!r}"))

    for text, want in _CASES:
        expect(text, corrected(text), want)

    contract = {
        "paths": {"/colour": {"summary": "Body colour"}},
        "title": "Face Centre",
        "enum": ["aluminium"],
    }
    files = {
        "apps/web/src/a.tsx": _WEB_SAMPLE,
        "apps/web/src/a.test.tsx": _WEB_SAMPLE,
        "services/geometry/src/geometry/a.py": _PYTHON_SAMPLE,
        "services/geometry/tests/test_a.py": _PYTHON_SAMPLE,
        "packages/loft-script/src/loft/a.py": _PYTHON_SAMPLE,
        "packages/contracts/a.openapi.json": json.dumps(contract),
        "docs/a.md": _DOC_SAMPLE,
        "deploy/licenses/a.md": _DOC_SAMPLE,
    }
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _tree(root, files)
        texts = [
            *web_texts(root),
            *python_texts(root),
            *contract_texts(root),
            *doc_texts(root),
        ]
        found = [
            f"{line.split(': ')[0]} {line.split(': ')[1].split()[0]}"
            for line in check(texts, {})
        ]
        expect(
            "each surface yields its prose and nothing else",
            found,
            [
                "apps/web/src/a.tsx:4 'colour'",
                "apps/web/src/a.tsx:5 'centre'",
                "apps/web/src/a.tsx:5 'millimetres'",
                "apps/web/src/a.tsx:7 'Grey'",
                "apps/web/src/a.tsx:9 'aluminium'",
                "packages/loft-script/src/loft/a.py:1 'colour'",
                "packages/loft-script/src/loft/a.py:4 'colour'",
                "packages/loft-script/src/loft/a.py:5 'colour'",
                "packages/loft-script/src/loft/a.py:5 'centre'",
                "packages/loft-script/src/loft/a.py:5 'millimetres'",
                "services/geometry/src/geometry/a.py:5 'colour'",
                "services/geometry/src/geometry/a.py:5 'centre'",
                "services/geometry/src/geometry/a.py:5 'millimetres'",
                "packages/contracts/a.openapi.json#/paths//colour/summary:0 'colour'",
                "docs/a.md:1 'colour'",
                "docs/a.md:3 'centre'",
                "docs/a.md:9 'grey'",
            ],
        )
        with contextlib.redirect_stdout(io.StringIO()):
            nearly_empty = run(root)
        expect("a tree under the floors is refused", nearly_empty, 1)

    one = [Text("a.md", 1, "The colour.", "docs")]
    allow = {"a.md": Allowed(frozenset({"colour"}), "a quote")}
    expect("an allowed word passes", check(one, allow), [])
    expect("an unused allowance fails", len(check([], allow)), 1)
    expect(
        "an allowance is per file", len(check([one[0]._replace(path="b")], allow)), 2
    )

    if failed:
        print(f"\ncheck-spelling: self-test FAILED ({failed} case(s))")
        return 1
    print("\ncheck-spelling: self-test passed")
    return 0


def main(argv: list[str]) -> int:
    return self_test() if "--self-test" in argv else run(REPO_ROOT)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
