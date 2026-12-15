"""Custom 3-layer MLP neural network implemented from scratch in NumPy.

Initialized from random He-normal (ReLU layers) and Xavier-normal (output layer)
weights with zero pretrained parameters.
"""

from __future__ import annotations

import numpy as np


def _sigmoid(z: np.ndarray) -> np.ndarray:
    clipped = np.clip(z, -40.0, 40.0)
    return 1.0 / (1.0 + np.exp(-clipped))


class PhishingMLP:
    """Three-layer neural network: Input(86) -> Dense(64, ReLU) -> Dense(32, ReLU) -> Dense(1, Sigmoid)."""

    def __init__(
        self,
        input_dim: int = 86,
        hidden_dims: tuple[int, int] = (64, 32),
        dropout_rate: float = 0.15,
        l2_weight: float = 5e-4,
        seed: int = 42,
    ) -> None:
        self.input_dim = input_dim
        self.hidden_dims = tuple(hidden_dims)
        self.dropout_rate = dropout_rate
        self.l2_weight = l2_weight
        self.seed = seed

        rng = np.random.default_rng(seed)
        h1, h2 = self.hidden_dims

        # He normal initialization for ReLU layers; Xavier normal for Sigmoid output.
        self.params: dict[str, np.ndarray] = {
            "W1": (rng.standard_normal((input_dim, h1)) * np.sqrt(2.0 / input_dim)).astype(np.float32),
            "b1": np.zeros((1, h1), dtype=np.float32),
            "W2": (rng.standard_normal((h1, h2)) * np.sqrt(2.0 / h1)).astype(np.float32),
            "b2": np.zeros((1, h2), dtype=np.float32),
            "W3": (rng.standard_normal((h2, 1)) * np.sqrt(1.0 / h2)).astype(np.float32),
            "b3": np.zeros((1, 1), dtype=np.float32),
        }

        self._adam_m = {k: np.zeros_like(v) for k, v in self.params.items()}
        self._adam_v = {k: np.zeros_like(v) for k, v in self.params.items()}
        self._adam_t = 0

    def forward(
        self,
        x: np.ndarray,
        training: bool = False,
        rng: np.random.Generator | None = None,
    ) -> tuple[np.ndarray, dict[str, np.ndarray]]:
        z1 = x @ self.params["W1"] + self.params["b1"]
        a1 = np.maximum(0.0, z1)
        m1 = None
        if training and self.dropout_rate > 0.0:
            gen = rng or np.random.default_rng(self.seed)
            keep = 1.0 - self.dropout_rate
            m1 = (gen.random(a1.shape) < keep).astype(np.float32) / keep
            a1 = a1 * m1

        z2 = a1 @ self.params["W2"] + self.params["b2"]
        a2 = np.maximum(0.0, z2)
        m2 = None
        if training and self.dropout_rate > 0.0:
            gen = rng or np.random.default_rng(self.seed + 1)
            keep = 1.0 - self.dropout_rate
            m2 = (gen.random(a2.shape) < keep).astype(np.float32) / keep
            a2 = a2 * m2

        z3 = a2 @ self.params["W3"] + self.params["b3"]
        probs = _sigmoid(z3)
        cache = {"x": x, "z1": z1, "a1": a1, "m1": m1, "z2": z2, "a2": a2, "m2": m2, "probs": probs}
        return probs, cache

    def predict_proba(self, x: np.ndarray) -> np.ndarray:
        probs, _ = self.forward(x, training=False)
        return probs.reshape(-1)

    def train_step(
        self,
        x: np.ndarray,
        y: np.ndarray,
        lr: float = 3e-3,
        pos_weight: float = 1.0,
        rng: np.random.Generator | None = None,
    ) -> float:
        y_col = y.reshape(-1, 1).astype(np.float32)
        probs, cache = self.forward(x, training=True, rng=rng)
        eps = 1e-7
        p = np.clip(probs, eps, 1.0 - eps)

        weights = np.where(y_col > 0.5, pos_weight, 1.0).astype(np.float32)
        bce = -(weights * (y_col * np.log(p) + (1.0 - y_col) * np.log(1.0 - p))).mean()
        l2 = 0.5 * self.l2_weight * (
            float(np.sum(self.params["W1"] ** 2))
            + float(np.sum(self.params["W2"] ** 2))
            + float(np.sum(self.params["W3"] ** 2))
        )
        loss = float(bce + l2)

        n = float(x.shape[0])
        # Derivative of weighted BCE w.r.t. logit z3
        dz3 = weights * (probs - y_col) / n
        dW3 = cache["a2"].T @ dz3 + self.l2_weight * self.params["W3"]
        db3 = np.sum(dz3, axis=0, keepdims=True)

        da2 = dz3 @ self.params["W3"].T
        if cache["m2"] is not None:
            da2 = da2 * cache["m2"]
        dz2 = da2 * (cache["z2"] > 0.0)
        dW2 = cache["a1"].T @ dz2 + self.l2_weight * self.params["W2"]
        db2 = np.sum(dz2, axis=0, keepdims=True)

        da1 = dz2 @ self.params["W2"].T
        if cache["m1"] is not None:
            da1 = da1 * cache["m1"]
        dz1 = da1 * (cache["z1"] > 0.0)
        dW1 = cache["x"].T @ dz1 + self.l2_weight * self.params["W1"]
        db1 = np.sum(dz1, axis=0, keepdims=True)

        grads = {"W1": dW1, "b1": db1, "W2": dW2, "b2": db2, "W3": dW3, "b3": db3}
        self._adam_step(grads, lr=lr)
        return loss

    def _adam_step(self, grads: dict[str, np.ndarray], lr: float, beta1: float = 0.9, beta2: float = 0.999, eps: float = 1e-8) -> None:
        self._adam_t += 1
        t = self._adam_t
        for name, grad in grads.items():
            self._adam_m[name] = beta1 * self._adam_m[name] + (1.0 - beta1) * grad
            self._adam_v[name] = beta2 * self._adam_v[name] + (1.0 - beta2) * (grad * grad)
            m_hat = self._adam_m[name] / (1.0 - beta1**t)
            v_hat = self._adam_v[name] / (1.0 - beta2**t)
            self.params[name] = self.params[name] - lr * m_hat / (np.sqrt(v_hat) + eps)

    def state_dict(self) -> dict[str, np.ndarray]:
        return {k: v.copy() for k, v in self.params.items()}

    def load_state_dict(self, state: dict[str, np.ndarray]) -> None:
        for k in self.params:
            if k not in state:
                raise ValueError(f"Missing parameter {k} in model artifact")
            self.params[k] = state[k].astype(np.float32)
