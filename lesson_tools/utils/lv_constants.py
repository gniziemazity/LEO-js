import re

try:
    from zoneinfo import ZoneInfo
    FINLAND_TZ = ZoneInfo("Europe/Helsinki")
except ImportError:
    try:
        import pytz
        FINLAND_TZ = pytz.timezone("Europe/Helsinki")
    except ImportError:
        FINLAND_TZ = None

ANCHOR_RE      = re.compile(r"⚓([^⚓]*)⚓")
PAGE_LINES     = 20

CURSOR_MOVES: dict = {
    "←": "insert-1c",   "→": "insert+1c",
    "↑": "insert-1l",   "↓": "insert+1l",
    "◄": "insert linestart", "►": "insert lineend",
    "▲": f"insert-{PAGE_LINES}l", "▼": f"insert+{PAGE_LINES}l",
}

SHIFT_CURSOR_MOVES: dict = {
    "⇑": "insert-1l",   "⇓": "insert+1l",
    "⇐": "insert linestart", "⇒": "insert lineend",
}

CHAR_REPLACEMENTS: dict = {"↩": "\n", "\n": "\n", "―": "\t", "\t": "\t"}

DELETE_LINE_CHAR   = "⛔"
BACKSPACE_CHARS    = frozenset({"⌫", "↢"})
DELETE_FWRD_CHARS  = frozenset({"⌦"})

IGNORED_CHARS: frozenset = frozenset(
    ["💾", "🔁", "Ö", "ö", "Ș", "ñ", "ω", "Ț", "é", "🅴"]
)

PAUSE_CHAR = "🕛"

CONTROL_GLYPHS: frozenset = frozenset(
    c for c in (
        set(CURSOR_MOVES) | set(SHIFT_CURSOR_MOVES) | set(CHAR_REPLACEMENTS)
        | set(BACKSPACE_CHARS) | set(DELETE_FWRD_CHARS)
        | {DELETE_LINE_CHAR, PAUSE_CHAR} | set(IGNORED_CHARS)
    )
    if not c.isspace() and not c.isalpha()
)


_OWN_INDENT_RE = re.compile(r"\n[ \t]+\S")


def is_literal_code_insert(text: str) -> bool:
    t = text or ""
    if any(ch in CONTROL_GLYPHS for ch in t):
        return False
    return bool(_OWN_INDENT_RE.search(t))

CODE_INSERT_MS_PER_CHAR = 10

def split_code_with_anchors(code: str) -> list:
    result = []
    last = 0
    for m in ANCHOR_RE.finditer(code):
        if m.start() > last:
            result.append(("text", code[last: m.start()]))
        result.append(("anchor", f"⚓{m.group(1)}⚓"))
        last = m.end()
    if last < len(code):
        result.append(("text", code[last:]))
    return result