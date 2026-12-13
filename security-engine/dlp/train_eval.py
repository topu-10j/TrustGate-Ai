import json
import sys
from pathlib import Path

import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, classification_report, confusion_matrix,
                             precision_recall_fscore_support)
from sklearn.pipeline import make_pipeline

D = Path(__file__).parent / "data"
M = Path(__file__).parent / "models"
R = Path(__file__).parent / "reports"


def load(name):
    rows = [json.loads(line) for line in open(D / (name + ".jsonl"), encoding="utf-8")]
    return [r["text"] for r in rows], [r["label"] for r in rows]


def run(task):  # task: "dlp" or "doc"
    Xtr, ytr = load(task + "_train")
    Xva, yva = load(task + "_val")
    Xte, yte = load(task + "_test")
    pipe = make_pipeline(
        TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5), sublinear_tf=True, min_df=2),
        LogisticRegression(max_iter=2000, class_weight="balanced"))
    pipe.fit(Xtr, ytr)
    M.mkdir(exist_ok=True)
    R.mkdir(exist_ok=True)
    joblib.dump(pipe, M / (task + "_model.joblib"))

    out = {}
    for split, X, y in [("val", Xva, yva), ("test", Xte, yte)]:
        pred = pipe.predict(X)
        p, r, f, _ = precision_recall_fscore_support(y, pred, average="macro", zero_division=0)
        out[split] = {"accuracy": accuracy_score(y, pred), "precision_macro": p,
                      "recall_macro": r, "f1_macro": f}
    labels = sorted(set(ytr))
    pred = pipe.predict(Xte)
    out["labels"] = labels
    out["confusion_matrix_test"] = confusion_matrix(yte, pred, labels=labels).tolist()
    out["report_test"] = classification_report(yte, pred, labels=labels, output_dict=True,
                                               zero_division=0)

    (R / (task + "_metrics.json")).write_text(json.dumps(out, indent=2))
    print("== %s (independent test) ==" % task.upper())
    print(classification_report(yte, pred, labels=labels, zero_division=0))
    print("Confusion matrix (rows=true, cols=pred):", labels)
    for row in out["confusion_matrix_test"]:
        print(row)
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        from sklearn.metrics import ConfusionMatrixDisplay
        fig, ax = plt.subplots(figsize=(6, 5))
        ConfusionMatrixDisplay(confusion_matrix(yte, pred, labels=labels),
                               display_labels=labels).plot(ax=ax, xticks_rotation=30)
        fig.tight_layout()
        fig.savefig(R / (task + "_confusion_matrix.png"), dpi=150)
    except ImportError:
        print("matplotlib not installed; PNG skipped")


if __name__ == "__main__":
    for t in (sys.argv[1:] or ["dlp", "doc"]):
        run(t)
