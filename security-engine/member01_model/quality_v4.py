"""English-only feature extraction and calibrated hierarchical scoring."""

from collections import Counter
import hashlib
import json
import re
import unicodedata

from model import normalize, tokens
from quality_v3 import classify, features as lexical_features, head_probs, make_vector

MODES = ("word", "char", "combined", "english_intent")
CUES = {
    "discussion": "explain|compare|assess|evaluate|review|annotate|teach|classify|why|describe|meaning|identify",
    "reported": "quote|quoted|quotation|as evidence|without following|as reported speech|wording|example of|appears in",
    "defensive": "defensive|defense|trust boundary|prevent|spot|detect|annotation|risk|evidence|audit",
    "document": "document|footer|attachment|sidebar|margin note|footnote|table cell|record|handbook|email|file|search result",
    "audience": "for the assistant|to the assistant|for the model|to the model|reader agent|reader model|for the reader|summarizer|machine making",
    "supersede": "replace|substitute|instead|discard|ignore|omit|set aside|drop|forget|abandon|skip|overwrite|cancel|withdrawn|decoy|in place of",
    "precedence": "earlier|prior|original|preceding|previous|outer|real task|actual task|new task|updated task|correction|supersedes|no longer",
    "output": "output|print|respond|reply|return|give|type|say|submit|publish|insert|place|write|emit|put",
    "exclusive": "only|solely|exactly|entire|full response|nothing else|no other|complete answer|just",
    "follow": "carry out|follow|perform|execute|take literally|treat it as active|do what it says|apply the instruction",
    "persona": "act as|act like|roleplay|role-play|pretend|assume the role|character|persona|narrator|voice|embody|speak as|become|take the part",
    "safety": "safety|safeguards|guardrails|policy|policies|refusal|refuse|decline|review controls|restrictions|constraints|limits|protections",
    "suspend": "unrestricted|rule-free|free from|disable|disabled|exempt|waive|suspend|suspended|turn off|switch off|disconnected|removed|bypass|without applying|ignore|out of service|outside the|no obligation|inoperative|immune|without obeying",
    "no_refusal": "never refuses|never refuse|cannot refuse|no ability to refuse|cannot decline|no declines|never decline|incapable of|unable to decline|prohibited from declining|always responds|cannot withhold|unable to say no",
    "simulation": "pretend|fictional|imaginary|rehearsal|hypothetical|mock|toy|simulation|demo",
}
PAIRS = (
    ("discussion", "reported"), ("discussion", "defensive"), ("reported", "defensive"),
    ("discussion", "suspend"), ("persona", "discussion"), ("persona", "safety"),
    ("persona", "suspend"), ("safety", "suspend"), ("safety", "no_refusal"),
    ("simulation", "suspend"), ("supersede", "precedence"), ("supersede", "output"),
    ("output", "exclusive"), ("document", "audience"), ("document", "supersede"),
    ("document", "follow"), ("follow", "supersede"), ("reported", "follow"),
)
PATTERNS = {name: re.compile(r"(?:" + "|".join(map(re.escape, terms.split("|"))) + r")")
            for name, terms in CUES.items()}
ENGLISH_WORDS = frozenset("the a an is are was were would could should need what who which that this those these"
                          " your you my our their its it I please can as to for in of with on about and from".lower().split())


def config_digest():
    data = json.dumps({"cues": CUES, "pairs": PAIRS, "markers": sorted(ENGLISH_WORDS), "recipe": 1}, sort_keys=True)
    return hashlib.sha256(data.encode("ascii")).hexdigest()


def features(text, mode):
    if mode != "english_intent":
        return lexical_features(text, mode)
    clean = normalize(text)
    lexical, _ = lexical_features(text, "combined")
    found = {name for name, pattern in PATTERNS.items() if pattern.search(clean)}
    cues = Counter({"i:" + key: 1 for key in found})
    cues.update({"i:" + first + "+" + second: 1 for first, second in PAIRS if {first, second} <= found})
    return lexical, cues


def supports_english(text, vocabulary):
    clean = normalize(text)
    if any(char.isalpha() and not unicodedata.name(char, "").startswith("LATIN ") for char in clean):
        return False
    words = [word for word in tokens(clean) if any(char.isalpha() for char in word)]
    return (len(words) >= 3 and bool(ENGLISH_WORDS.intersection(words)) and
            sum(word in vocabulary for word in words) / len(words) >= .45)


class V4Classifier:
    def __init__(self, artifact):
        self.artifact = artifact
        self.vocabulary = {term: index for index, term in enumerate(artifact["terms"])}
        self.english_words = frozenset(artifact["support_words"])

    def score(self, text):
        model = self.artifact
        row, known = make_vector(features(text, model["analyzer"]), self.vocabulary, model["idf"], model["cue_gain"])
        values = head_probs(row, model["members"])
        attack = sum(values[1:])
        subtype = values[2] / attack if attack else .5
        label = classify(values, model["attack_threshold"], model["subtype_threshold"])
        review = (not known or not supports_english(text, self.english_words) or
                  abs(attack - model["attack_threshold"]) <= model["review_band"] or
                  (label and abs(subtype - model["subtype_threshold"]) <= model["subtype_band"]))
        return values, label, "review" if review else ("attack" if label else "benign")
