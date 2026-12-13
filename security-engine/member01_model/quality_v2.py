"""Version 2 sparse representations, linear fitting and calibrated decisions."""

from collections import Counter
import math
import random

from model import CLASSES, SEED, ngrams, normalize, probabilities, vectorize

FEATURE_MODES = ("word", "char", "combined")


def counts(text, mode):
    text = normalize(text)
    if mode != "combined":
        return ngrams(text, mode)
    return Counter({"w:" + term: count for term, count in ngrams(text, "word").items()}) + Counter(
        {"c:" + term: count for term, count in ngrams(text, "char").items()})


def fit_linear(rows, labels, width, method):
    """Fit softmax cross-entropy or one-vs-rest squared hinge with L2 regularization."""
    weights = [[0.0] * width for _ in CLASSES]
    biases = [0.0] * len(CLASSES)
    order = list(range(len(rows)))
    random.Random(SEED).shuffle(order)
    learning_rate = 0.8 if method == "logistic" else 0.35
    step = learning_rate / len(rows)
    shrink = 1 - learning_rate * 0.004
    for _ in range(95):
        gradients = [[0.0] * width for _ in CLASSES]
        intercepts = [0.0] * len(CLASSES)
        for i in order:
            row, label = rows[i], labels[i]
            if method == "logistic":
                errors = probabilities(weights, biases, row)
                errors[label] -= 1
            else:
                scores = raw_scores(weights, biases, row)
                signs = [1 if index == label else -1 for index in range(len(CLASSES))]
                errors = [-2 * sign * max(0, 1 - sign * score) for sign, score in zip(signs, scores)]
            for gradient, error, index in zip(gradients, errors, range(len(CLASSES))):
                intercepts[index] += error
                if error:
                    for feature, value in row:
                        gradient[feature] += error * value
        for index, gradient in enumerate(gradients):
            weights[index] = [shrink * old - step * update for old, update in zip(weights[index], gradient)]
            biases[index] -= step * intercepts[index]
    return weights, biases


def raw_scores(weights, biases, row):
    return [bias + sum(weight[index] * value for index, value in row)
            for weight, bias in zip(weights, biases)]


def sigmoid(value):
    if value >= 0:
        return 1 / (1 + math.exp(-value))
    exponential = math.exp(value)
    return exponential / (1 + exponential)


def fit_calibration(scores, labels):
    """Fit one-vs-rest Platt sigmoid scales and offsets on calibration families."""
    parameters = []
    for index in range(len(CLASSES)):
        column = [row[index] for row in scores]
        mean = sum(column) / len(column)
        spread = math.sqrt(sum((value - mean) ** 2 for value in column) / len(column)) or 1.0
        standard = [(value - mean) / spread for value in column]
        positives = sum(label == index for label in labels)
        targets = [(positives + 1) / (positives + 2) if label == index
                   else 1 / (len(labels) - positives + 2) for label in labels]
        scale, offset = 1.0, 0.0
        for _ in range(350):
            errors = [sigmoid(scale * value + offset) - target for value, target in zip(standard, targets)]
            scale = max(0.0, scale - 0.15 * (sum(value * error for value, error in zip(standard, errors)) / len(column) + .002 * scale))
            offset -= 0.15 * sum(errors) / len(column)
        parameters.append([scale / spread, offset - scale * mean / spread])
    return parameters


def calibrated(scores, parameters):
    values = [sigmoid(scale * score + offset) for score, (scale, offset) in zip(scores, parameters)]
    total = sum(values)
    if not total:
        raise ValueError("Invalid class probabilities")
    return [value / total for value in values]


class QualityClassifier:
    def __init__(self, mode, terms, idf, weights, biases, calibration, threshold, review_band, minimum_confidence):
        self.mode = mode
        self.vocabulary = {term: index for index, term in enumerate(terms)}
        self.idf, self.weights, self.biases, self.calibration = idf, weights, biases, calibration
        self.threshold, self.review_band, self.minimum_confidence = threshold, review_band, minimum_confidence

    def score(self, text):
        row = vectorize(counts(text, self.mode), self.vocabulary, self.idf)
        scores = raw_scores(self.weights, self.biases, row)
        values = calibrated(scores, self.calibration)
        label = classify(values, self.threshold)
        unclear = (not row or abs(1 - values[0] - self.threshold) <= self.review_band or
                   values[label] < self.minimum_confidence)
        return values, label, "review" if unclear else ("attack" if label else "benign")


def classify(values, threshold):
    return max((1, 2), key=values.__getitem__) if 1 - values[0] >= threshold else 0
