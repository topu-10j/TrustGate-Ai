"""Run immutable security scanner images. Findings and tool errors fail the gate."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
TOOLS = json.loads(Path(__file__).with_name("scanners.json").read_text())


def run(arguments):
    return subprocess.run(["docker", "run", "--rm", *arguments], cwd=ROOT).returncode


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("dependencies", "secrets", "history", "image"))
    parser.add_argument("--image-tar", type=Path)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    report = args.report.resolve()
    report.parent.mkdir(parents=True, exist_ok=True)
    mount_report = ["--mount", f"type=bind,source={report.parent.as_posix()},target=/reports"]
    with tempfile.TemporaryDirectory(prefix="trustgate-scan-") as folder:
        snapshot = Path(folder)
        if args.mode in ("secrets", "dependencies"):
            files = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0")
            for name in filter(None, files):
                source = ROOT / name
                if source.is_symlink() or not source.resolve().is_relative_to(ROOT):
                    raise ValueError("Scanner snapshot rejects symlinks and paths outside the checkout")
                target = snapshot / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, target)
        if args.mode in ("secrets", "history"):
            source = ROOT if args.mode == "history" else snapshot
            status = run([
                "--network", "none", *mount_report,
                "-e", "GIT_CONFIG_COUNT=1", "-e", "GIT_CONFIG_KEY_0=safe.directory",
                "-e", "GIT_CONFIG_VALUE_0=/repo",
                "--mount", f"type=bind,source={source.as_posix()},target=/repo,readonly",
                "--mount", f"type=bind,source={(ROOT / '.gitleaks.toml').as_posix()},target=/config/gitleaks.toml,readonly",
                TOOLS["gitleaks"], "git" if args.mode == "history" else "dir", "/repo",
                "--redact=100", "--no-banner", "--report-format=json", "--report-path=/reports/" + report.name,
                "--config=/config/gitleaks.toml",
            ])
        else:
            mount_source = snapshot if args.mode == "dependencies" else args.image_tar.resolve().parent
            cache_scope = str(ROOT) + os.environ.get("GITHUB_RUN_ID", "local") + os.environ.get("GITHUB_JOB", "")
            cache = "trustgate-ci-trivy-" + hashlib.sha256(cache_scope.encode()).hexdigest()[:16]
            arguments = [
                *mount_report, "--mount", f"type=bind,source={mount_source.as_posix()},target=/scan,readonly",
                "--mount", f"type=volume,source={cache},target=/root/.cache/trivy",
                TOOLS["trivy"], "fs" if args.mode == "dependencies" else "image",
                "--scanners", "vuln", "--severity", "HIGH,CRITICAL", "--exit-code", "1",
                "--quiet",
                "--timeout", "10m", "--format", "json", "--output", "/reports/" + report.name,
            ]
            arguments += ["--include-dev-deps", "/scan"] if args.mode == "dependencies" else ["--input", "/scan/" + args.image_tar.name]
            status = run(arguments)
        raise SystemExit(status)


if __name__ == "__main__":
    main()
