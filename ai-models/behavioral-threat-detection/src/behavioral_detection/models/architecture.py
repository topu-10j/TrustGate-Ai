"""Custom Residual MLP implemented from scratch in NumPy.

Architecture: Input(10) -> Dense(32, ReLU) -> Residual-projected Dense(16, ReLU) -> Dense(1, Sigmoid).
Trained strictly from random He/Xavier initialization.
"""

from __future__ import annotations

import numpy as np


def _sigmoid(z: np.ndarray) -> np.ndarray:
    clipped = np.clip(z, -40.0, 40.0)
    return 1.0 / (1.0 + np.exp(-clipped))


class BehavioralResMLP:
    def __init__(
        self,
        input_dim: int = 10,
        hidden_dims: tuple[int, int] = (32, 16),
        l2_weight: float = 8e-4,
        seed: int = 42,
    ) -> None:
        self.input_dim = input_dim
        self.hidden_dims = tuple(hidden_dims)
        self.l2_weight = l2_weight
        self.seed = seed

        rng = np.random.default_rng(seed)
        h1, h2 = self.hidden_dims
        self.params: dict[str, np.ndarray] = {
            "W1": (rng.standard_normal((input_dim, h1)) * np.sqrt(2.0 / input_dim)).astype(np.float32),
            "b1": np.zeros((1, h1), dtype=np.float32),
            "W2": (rng.standard_normal((h1, h2)) * np.sqrt(2.0 / h1)).astype(np.float32),
            "b2": np.zeros((1, h2), dtype=np.float32),
            "W_skip": (rng.standard_normal((input_dim, h2)) * np.sqrt(1.0 / input_dim)).astype(np.float32),
            "W3": (rng.standard_normal((h2, 1)) * np.sqrt(1.0 / h2)).astype(np.float32),
            "b3": np.zeros((1, 1), dtype=np.float32),
        }
        self._adam_m = {k: np.zeros_like(v) for k, v in self.params.items()}
        self._adam_v = {k: np.zeros_like(v) for k, v in self.params.items()}
        self._adam_t = 0

    def forward(self, x: np.ndarray) -> tuple[np.ndarray, dict[str, np.ndarray]]:
        z1 = x @ self.params["W1"] + self.params["b1"]
        a1 = np.maximum(0.0, z1)
        z2 = a1 @ self.params["W2"] + self.params["b2"] + (x @ self.params["W_skip"])
        a2 = np.maximum(0.0, z2)
        z3 = a2 @ self.params["W3"] + self.params["b3"]
        probs = _sigmoid(z3)
        return probs, {"x": x, "z1": z1, "a1": a1, "z2": z2, "a2": a2, "probs": probs}

    def predict_proba(self, x: np.ndarray) -> np.ndarray:
        probs, _ = self.forward(x)
        return probs.reshape(-1)

    def train_step(self, x: np.ndarray, y: np.ndarray, lr: float = 4e-3, pos_weight: float = 2.0) -> float:
        y_col = y.reshape(-1, 1).astype(np.float32)
        probs, cache = self.forward(x)
        p = np.clip(probs, 1e-7, 1.0 - 1e-7)
        weights = np.where(y_col > 0.5, pos_weight, 1.0).astype(np.float32)
        bce = -(weights * (y_col * np.log(p) + (1.0 - y_col) * np.log(1.0 - p))).mean()
        l2 = 0.5 * self.l2_weight * sum(float(np.sum(self.params[k] ** 2)) for k in ("W1", "W2", "W_skip", "W3"))
        loss = float(bce + l2)

        n = float(x.shape[0])
        dz3 = weights * (probs - y_col) / n
        dW3 = cache["a2"].T @ dz3 + self.l2_weight * self.params["W3"]
        db3 = np.sum(dz3, axis=0, keepdims=True)

        da2 = dz3 @ self.params["W3"].T
        dz2 = da2 * (cache["z2"] > 0.0)
        dW2 = cache["a1"].T @ dz2 + self.l2_weight * self.params["W2"]
        db2 = np.sum(dz2, axis=0, keepdims=True)
        dW_skip = cache["x"].T @ dz2 + self.l2_weight * self.params["W_skip"]

        da1 = dz2 @ self.params["W2"].T
        dz1 = da1 * (cache["z1"] > 0.0)
        dW1 = cache["x"].T @ dz1 + self.l2_weight * self.params["W1"]
        db1 = np.sum(dz1, axis=0, keepdims=True)

        grads = {
            "W1": dW1, "b1": db1,
            "W2": dW2, "b2": db2,
            "W_skip": dW_skip,
            "W3": dW3, "b3": db3,
        }
        self._adam_t += 1
        t = self._adam_t
        b1, b2, eps = 0.9, 0.999, 1e-8
        for k, g in grads.items():
            self._adam_m[k] = b1 * self._adam_m[k] + (1.0 - b1) * g
            self._adam_v[k] = b2 * self._adam_v[k] + (1.0 - b2) * (g * g)
            m_hat = self._adam_m[k] / (1.0 - b1**t)
            v_hat = self._adam_v[k] / (1.0 - b2**t)
            self.params[k] = self.params[k] - lr * m_hat / (np.sqrt(v_hat) + eps)
        return loss

    def state_dict(self) -> dict[str, np.ndarray]:
        return {k: v.copy() for k, v in self.params.items()}

    def load_state_dict(self, state: dict[str, np.ndarray]) -> None:
        for k in self.params:
            if k not in state:
                raise ValueError(f"Missing parameter {k}")
            self.params[k] = state[k].astype(np.float32)
