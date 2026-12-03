"""Stable public interface for Member 1's backend integration."""

from security.security_engine import analyze_prompt
from security.security_engine import ModelApiAnalyzer
from security.sensitive_data import mask_sensitive_data

__all__ = ["scan_prompt", "mask_sensitive_data"]


def scan_prompt(
    prompt: str,
    model_api_client: ModelApiAnalyzer | None = None,
    model_api_failure_policy: str = "closed",
) -> dict[str, object]:
    """Scan a prompt and return risk, threats, decision, and masked text."""
    return analyze_prompt(prompt, model_api_client, model_api_failure_policy)