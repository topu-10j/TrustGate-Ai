"""Synthetic English DLP and Document datasets.

Independence: the TEST split uses templates that never appear in TRAIN/VAL
and a different random seed, so it is not a reshuffle of the training data.
"""
import json
import random
import re
import string
from pathlib import Path

OUT = Path(__file__).parent / "data"
T = json.loads((OUT / "templates.json").read_text(encoding="utf-8"))
DLP, DOC, FILLER = T["dlp"], T["doc"], T["filler"]


def luhn_card(r):
    digits = [r.randint(0, 9) for _ in range(15)]
    total = 0
    for i, x in enumerate(reversed(digits)):
        y = x * 2 if i % 2 == 0 else x
        total += y - 9 if y > 9 else y
    return "".join(map(str, digits)) + str((10 - total % 10) % 10)


def rnd(r, n, chars=string.ascii_letters + string.digits):
    return "".join(r.choices(chars, k=n))


# placeholder name -> (generator, span type or None)
ENT = {
    "PHONE": (lambda r: "01" + r.choice("3456789") + rnd(r, 8, string.digits), "PHONE"),
    "NID": (lambda r: rnd(r, r.choice([10, 13, 17]), string.digits), "NID"),
    "EMAIL": (lambda r: rnd(r, 7, string.ascii_lowercase) + "@"
              + r.choice(["gmail.com", "yahoo.com", "corp.com.bd"]), "EMAIL"),
    "CARD": (luhn_card, "CARD"),
    "API_KEY": (lambda r: "sk-" + rnd(r, 32), "API_KEY"),
    "PASSWORD": (lambda r: rnd(r, 5, string.ascii_letters) + str(r.randint(10, 99))
                 + r.choice("!@#$%"), "PASSWORD"),
    "ORDER": (lambda r: "ORD-" + rnd(r, 6, string.digits), None),
    "YEAR": (lambda r: str(r.randint(1995, 2026)), None),
    "PRICE": (lambda r: str(r.randint(100, 99999)), None),
    "TIME": (lambda r: "%d:%s" % (r.randint(1, 12), r.choice(["00", "30"])), None),
}
PLACEHOLDER = re.compile(r"\{([A-Z_]+)\}")


def fill(template, r):
    text, spans, last = "", [], 0
    for m in PLACEHOLDER.finditer(template):
        text += template[last:m.start()]
        gen, span_type = ENT[m.group(1)]
        value = gen(r)
        if span_type:
            spans.append({"start": len(text), "end": len(text) + len(value), "type": span_type})
        text += value
        last = m.end()
    return text + template[last:], spans


def make_dlp(split, n, seed):
    r = random.Random(seed)
    labels = list(DLP[split])
    rows = []
    for i in range(n):
        label = labels[i % len(labels)]
        text, spans = fill(r.choice(DLP[split][label]), r)
        rows.append({"text": text, "label": label, "spans": spans})
    r.shuffle(rows)
    return rows


def make_doc(split, n, seed):
    r = random.Random(seed)
    labels = list(DOC[split])
    rows = []
    for i in range(n):
        label = labels[i % len(labels)]
        parts = [r.choice(DOC[split][label])] + r.sample(FILLER, r.randint(0, 2))
        r.shuffle(parts)
        rows.append({"text": " ".join(parts), "label": label})
    return rows


def dump(name, rows):
    OUT.mkdir(exist_ok=True)
    with open(OUT / (name + ".jsonl"), "w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row) + "\n")


if __name__ == "__main__":
    dump("dlp_train", make_dlp("train", 3000, 1))
    dump("dlp_val", make_dlp("train", 500, 2))    # same templates: tuning only
    dump("dlp_test", make_dlp("test", 600, 99))   # independent templates and seed
    dump("doc_train", make_doc("train", 2000, 3))
    dump("doc_val", make_doc("train", 400, 4))
    dump("doc_test", make_doc("test", 400, 98))
    print("datasets written to", OUT)
