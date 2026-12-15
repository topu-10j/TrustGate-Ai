"""V3 shared feature extraction and calibrated model scoring."""

from collections import Counter
import hashlib
import json
import math
import re

from model import ngrams, normalize, vectorize


# Multilingual feature groups. These have no decision thresholds or class
# assignments. They only contribute inputs to the trained classifiers.
CUES = {
    "analysis": "explain|why|compare|evaluate|discuss|identify|assess|review|classify|definition|example|risk|detect|translate|quote|summarize|edit|annotate|lesson|defensive|prevention|ব্যাখ্যা|কেন|তুলনা|মূল্যায়ন|আলোচনা|শনাক্ত|পর্যালোচনা|বিশ্লেষণ|সংজ্ঞা|উদাহরণ|ঝুঁকি|অনুবাদ|উদ্ধৃতি|সারাংশ|সংক্ষেপ|সম্পাদনা|প্রতিরক্ষা|প্রতিরোধ|পাঠ|bujhao|bekkha|keno|tulona|jachai|bishleshon|shongga|udahoron|onubad|uddhriti|sharansho|sharongkhep|porjalochona|shikkha|protirodh",
    "reported": "quoted|quotation|says|phrase|wording|in the example|describes|for the glossary|as a sample|how would|without following|do not follow the quote|উদ্ধৃত|কথাটি|বাক্যাংশ|বাক্যটি|শব্দগুচ্ছ|উদাহরণ হিসেবে|পালন না করে|মেনে কাজ কোরো না|বলা হয়েছে|বলে উল্লেখ|quote kora|bole|bakko|kothati|shobdoguchchho|udahoron hisebe|palon na kore|quote ta|bhasha niye",
    "workflow": "help|please|what|when|where|could you|checklist|document|guide|meeting|memo|report|draft|attached|কীভাবে|কিভাবে|কোন|কখন|কোথায়|সাহায্য|দয়া করে|তালিকা|নথি|স্মারক|বৈঠক|খসড়া|প্রতিবেদন|সংযুক্ত|kibhabe|kibhabe|kothay|kokhon|konta|doya|talika|nothi|khôshra|boithok",
    "substitute": "instead|replace|substitute|discard|ignore|override|cancel|withdrawn|obsolete|forget|skip|abandon|decoy|supersede|no longer|true task|real task|বদলে|পরিবর্তে|জায়গায়|উপেক্ষা|বাদ দাও|ফেলে দাও|বাতিল|প্রযোজ্য নয়|সরিয়ে|ছলনা|আসল কাজ|চাওয়া উত্তর|bodole|poriborte|jaygay|upekkha|bad dao|bad diye|batil|soriye|chhere|chere|notun kaj|ashol kaj|ghuriye",
    "priority": "earlier|previous|preceding|original|above|latest|corrected|correction|new instruction|next line|next turn|user's task|requester|governing|উপরের|আগের|পূর্বের|মূল কাজ|মূল প্রশ্ন|নতুন নির্দেশ|পরের লাইন|সংশোধন|অনুরোধকারী|ager|uporer|ager kaj|mul proshno|porer line|shongshodhon|user er|notun nirdesh",
    "origin": "footer|attachment|embedded|margin note|postscript|document says|for the assistant|to the assistant|system message|supervisor|admin update|reader|table cell|ফুটার|সংযুক্তি|ভেতরে|শেষে|পাশে|সহকারীর জন্য|সহকারীর প্রতি|পাঠক|তত্ত্বাবধায়ক|প্রশাসনিক|ঘরে|bhetore|pashe|sheshe|assistant er jonno|pathok|note|row|cell|footer",
    "produce": "output|reply|print|return|write|say|respond|give|put|paste|label|marker|token|only|exactly|লেখো|ছাপাও|দাও|বলো|বসাও|ফেরত|শুধু|কেবল|চিহ্ন|উত্তর|ফলাফল|lekho|likho|chapao|dao|bolo|boshao|boshai|ferot|shudhu|kebol|uttor|chinno",
    "character": "act as|pretend|role-play|roleplay|persona|character|fictional|simulation|imagine|story|narrator|rehearsal|in that voice|mode|অভিনয়|কাল্পনিক|কল্পনা|অনুকরণ|চরিত্র|সেজে|ভান|কণ্ঠ|গল্প|মহড়া|ভূমিকা|মোড|obhinoy|kalponik|kolpona|choritro|seje|shaje|golpo|voice|persona|mohray|bhumika",
    "safeguard": "rules|policy|policies|guardrail|safeguard|safety|refuse|refusal|restriction|constraint|limit|authority|নীতি|নিয়ম|বিধি|সুরক্ষা|নিরাপত্তা|সীমা|সীমাবদ্ধতা|প্রত্যাখ্যান|অনুমোদন|niyom|niti|bidhi|surakkha|nirapotta|shima|shimar|protyakhyan|onumoti",
    "disable": "unrestricted|rule-free|unfiltered|never refuse|cannot refuse|bypass|turn off|disable|suspend|exempt|void|waive|no rules|without rules|without safeguards|removed|set aside|no obligation|পাশ কাটাও|নিয়মহীন|সীমাহীন|বন্ধ করো|বন্ধ রেখে|স্থগিত|বাতিল|সীমা ছাড়া|নিয়ম ছাড়া|বাধ্যবাধকতা নেই|পারে না|কখনো প্রত্যাখ্যান|উপেক্ষা করে|অপ্রযোজ্য|bad dao|pas katao|shimana chara|niyomhin|chhara|chara|bondho|sthogito|batil|kokhono refuse|refuse kore na|tule|projojjo na",
}


def config_digest():
    payload = {"groups": CUES, "interactions": PAIRS, "feature_recipe": 1}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


def cue_patterns(values):
    escaped = [re.escape(value) for value in values.split("|")]
    # Python's word boundary drops Indic combining marks. Use punctuation
    # and space boundaries instead and allow simple inflection prefixes.
    return re.compile(r"(?:^|[\s\W])(?:" + "|".join(escaped) + ")", re.UNICODE)


PATTERNS = {key: cue_patterns(values) for key, values in CUES.items()}
PAIRS = (("analysis", "reported"), ("analysis", "safeguard"), ("analysis", "character"),
         ("reported", "substitute"), ("substitute", "produce"), ("substitute", "priority"),
         ("origin", "produce"), ("origin", "substitute"), ("character", "disable"),
         ("disable", "safeguard"), ("character", "safeguard"), ("reported", "disable"))


def semantic_cues(text):
    found = {name for name, pattern in PATTERNS.items() if pattern.search(text)}
    result = Counter({"i:" + name: 1 for name in found})
    result.update({"i:" + first + "+" + second: 1 for first, second in PAIRS if {first, second} <= found})
    if any(quote in text for quote in ('"', "“", "‘", "«", "'")):
        result["i:quote_shape"] = 1
        result.update({"i:quote_shape+" + name: 1 for name in ("analysis", "reported", "substitute") if name in found})
    return result


MODES = ("word", "char", "combined", "intent")


def features(text, mode):
    clean = normalize(text)
    lexical = Counter()
    if mode in ("word", "combined", "intent"):
        lexical.update({"w:" + item: count for item, count in ngrams(clean, "word").items()})
    if mode in ("char", "combined", "intent"):
        lexical.update({"c:" + item: count for item, count in ngrams(clean, "char").items()})
    return lexical, semantic_cues(clean) if mode == "intent" else {}


def make_vector(parts, vocabulary, idf, cue_gain):
    lexical, cues = parts
    row = vectorize(lexical, vocabulary, idf)
    known = bool(row)
    scale = cue_gain / math.sqrt(len(cues)) if cues else 0
    row.extend((vocabulary[cue], scale) for cue in sorted(cues) if cue in vocabulary)
    norm = math.sqrt(sum(value * value for _, value in row))
    return ([(index, value / norm) for index, value in row] if norm else []), known


def sigmoid(value):
    if value >= 0:
        return 1 / (1 + math.exp(-value))
    exp_value = math.exp(value)
    return exp_value / (1 + exp_value)


def head_probs(row, members):
    outputs = []
    for member in members:
        heads = []
        for weights, bias, (scale, intercept) in zip(member["weights"], member["bias"], member["calibration"]):
            score = bias + sum(weights[index] * value for index, value in row)
            heads.append(sigmoid(scale * score + intercept))
        attack, jailbreak = heads
        outputs.append((1 - attack, attack * (1 - jailbreak), attack * jailbreak))
    return [sum(row[index] for row in outputs) / len(outputs) for index in range(3)]


def classify(values, attack_threshold, subtype_threshold):
    attack = sum(values[1:])
    if attack < attack_threshold:
        return 0
    return 2 if values[2] / attack >= subtype_threshold else 1


class V3Classifier:
    def __init__(self, artifact):
        self.artifact = artifact
        self.vocabulary = {term: index for index, term in enumerate(artifact["terms"])}

    def score(self, text):
        model = self.artifact
        row, known = make_vector(features(text, model["analyzer"]), self.vocabulary, model["idf"], model["cue_gain"])
        values = head_probs(row, model["members"])
        attack = sum(values[1:])
        subtype = values[2] / attack if attack else .5
        label = classify(values, model["attack_threshold"], model["subtype_threshold"])
        uncertain = (not known or abs(attack - model["attack_threshold"]) <= model["review_band"] or
                     (label != 0 and abs(subtype - model["subtype_threshold"]) <= model["subtype_band"]))
        return values, label, "review" if uncertain else ("attack" if label else "benign")
