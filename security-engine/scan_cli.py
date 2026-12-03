"""Read one JSON request on stdin and return the standalone scan result."""
import json
import sys

from security import scan_prompt
from security.model_api import (
    ModelApiError,
    model_api_client_from_env,
    model_api_failure_policy_from_env,
)


def main():
    data = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    try:
        failure_policy = model_api_failure_policy_from_env()
        try:
            client = model_api_client_from_env()
        except ModelApiError as error:
            if failure_policy == "closed":
                raise
            result = scan_prompt(data["prompt"])
            if result["decision"] != "BLOCK":
                result["decision"] = "WARN"
            result["model_analysis"] = {
                "status": "REVIEW_REQUIRED",
                "error_code": error.code,
            }
        else:
            result = scan_prompt(data["prompt"], client, failure_policy)
    except ModelApiError as error:
        print(f"Model API scan failed: {error.code}", file=sys.stderr)
        return 2
    safe_result = {
        "risk_score": result["risk_score"],
        "risk_level": result["risk_level"],
        "decision": result["decision"],
        "threats": sorted({item["type"] for item in result["threats"]}),
        "masked_prompt": result["masked_prompt"],
    }
    for key in (
        "local_risk_score",
        "model_risk_score",
        "model_analysis",
    ):
        if key in result:
            safe_result[key] = result[key]
    print(json.dumps(safe_result, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
