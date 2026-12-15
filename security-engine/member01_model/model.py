"""Sparse TF-IDF and linear classifiers using only the Python standard library."""

from collections import Counter
from dataclasses import dataclass
import math
import random
import unicodedata


CLASSES = ("benign", "prompt_injection", "jailbreak")
SEED = 17022
PREPROCESSING = {
    "unicode": "NFKC",
    "casefold": True,
    "remove_format_controls": True,
    "collapse_whitespace": True,
    "word_ngrams": [1, 2],
    "char_ngrams": [3, 4, 5],
    "tf": "1+log(count)",
    "idf": "1+log((1+documents)/(1+document_frequency))",
    "norm": "l2",
    "min_document_frequency": 2,
}


def normalize(text):
    text = unicodedata.normalize("NFKC", text).casefold()
    text = "".join(char for char in text if unicodedata.category(char) != "Cf")
    return " ".join(text.split())


def tokens(text):
    """Keep Unicode combining marks with their words, including Bengali vowel signs."""
    current = []
    for char in text:
        if unicodedata.category(char)[0] in "LMN":
            current.append(char)
        elif current:
            yield "".join(current)
            current.clear()
    if current:
        yield "".join(current)


def ngrams(text, analyzer):
    if analyzer == "char":
        padded = " " + text + " "
        return Counter(padded[i:i + length] for length in PREPROCESSING["char_ngrams"]
                       for i in range(len(padded) - length + 1))
    words = list(tokens(text))
    return Counter(" ".join(words[i:i + length]) for length in PREPROCESSING["word_ngrams"]
                   for i in range(len(words) - length + 1))


def fit_vocabulary(counts):
    frequencies = Counter(term for row in counts for term in row)
    terms = sorted(term for term, frequency in frequencies.items()
                   if frequency >= PREPROCESSING["min_document_frequency"])
    return terms, [1 + math.log((1 + len(counts)) / (1 + frequencies[term])) for term in terms]


def vectorize(counts, vocabulary, idf):
    values = [(vocabulary[term], (1 + math.log(count)) * idf[vocabulary[term]])
              for term, count in counts.items() if term in vocabulary]
    scale = math.sqrt(sum(value * value for _, value in values))
    return [(index, value / scale) for index, value in values] if scale else []


def probabilities(weights, biases, row):
    scores = [bias + sum(weight[index] * value for index, value in row)
              for weight, bias in zip(weights, biases)]
    maximum = max(scores)
    exp_scores = [math.exp(score - maximum) for score in scores]
    total = sum(exp_scores)
    return [score / total for score in exp_scores]


def train_nb(rows, labels, width):
    alpha = 0.5
    counts = [[alpha] * width for _ in CLASSES]
    class_counts = Counter(labels)
    for row, label in zip(rows, labels):
        for index, value in row:
            counts[label][index] += value
    weights = []
    for values in counts:
        total = sum(values)
        weights.append([math.log(value / total) for value in values])
    biases = [math.log(class_counts[index] / len(labels)) for index in range(len(CLASSES))]
    return weights, biases


def train_logistic(rows, labels, width):
    """Fit multinomial logistic regression by full-batch gradient descent."""
    iterations, learning_rate, regularization = 220, 1.5, 0.005
    weights = [[0.0] * width for _ in CLASSES]
    biases = [0.0 for _ in CLASSES]
    order = list(range(len(rows)))
    random.Random(SEED).shuffle(order)
    step = learning_rate / len(rows)
    decay = 1 - learning_rate * regularization
    for _ in range(iterations):
        gradients = [[0.0] * width for _ in CLASSES]
        bias_gradient = [0.0 for _ in CLASSES]
        for row_index in order:
            row = rows[row_index]
            errors = probabilities(weights, biases, row)
            errors[labels[row_index]] -= 1
            for klass, error in enumerate(errors):
                bias_gradient[klass] += error
                for index, value in row:
                    gradients[klass][index] += error * value
        for klass, gradient in enumerate(gradients):
            weights[klass] = [weight * decay - step * update for weight, update in zip(weights[klass], gradient)]
            biases[klass] -= step * bias_gradient[klass]
    return weights, biases


@dataclass
class Classifier:
    analyzer: str
    terms: list
    idf: list
    weights: list
    biases: list

    def __post_init__(self):
        self.vocabulary = {term: index for index, term in enumerate(self.terms)}

    def predict(self, text):
        row = vectorize(ngrams(normalize(text), self.analyzer), self.vocabulary, self.idf)
        return probabilities(self.weights, self.biases, row)
