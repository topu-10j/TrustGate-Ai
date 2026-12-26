"""Build one approved context, verify embedded model bytes and scan its image tar."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[2]
IMAGES = {
    "backend": (".", "TrustGate-backend/Dockerfile"),
    "frontend": ("frontend", "frontend/Dockerfile"),
    "postgres": (".", "deploy/postgres/Dockerfile"),
    "security-models": ("security-engine", "security-engine/Dockerfile"),
    "phishing": (".", "ai-models/phishing-detection/Dockerfile"),
    "behavioral": (".", "ai-models/behavioral-threat-detection/Dockerfile"),
    "threat-intel": ("security-engine/threat-intel", "security-engine/threat-intel/Dockerfile"),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("name", choices=IMAGES)
    args = parser.parse_args()
    context, dockerfile = IMAGES[args.name]
    image = "trustgate-ci-phase6-" + uuid4().hex[:12] + ":" + args.name
    subprocess.run(["docker", "build", "--pull", "--no-cache", "--file", dockerfile, "--tag", image, context], cwd=ROOT, check=True)
    manifest = json.loads(Path(__file__).with_name("model-artifacts.json").read_text())
    embedded = {}
    for name, digest in manifest.items():
        if args.name == "security-models" and name.startswith("security-engine/dlp/models/"):
            embedded["/app/dlp/models/" + Path(name).name] = digest
        if args.name == "security-models" and "/artifacts_v4/" in name:
            embedded["/app/member01_model/artifacts_v4/" + Path(name).name] = digest
        if args.name in ("phishing", "behavioral") and name.startswith(f"ai-models/{args.name}-"):
            embedded["/opt/model/artifacts/" + Path(name).name] = digest
    if embedded:
        verify = (
            "import hashlib,json,sys; from pathlib import Path; pins=json.loads(sys.argv[1]); "
            "assert all(hashlib.sha256(Path(p).read_bytes()).hexdigest()==h for p,h in pins.items()); "
            "print('PASS', len(pins), 'embedded model checksums')"
        )
        subprocess.run(["docker", "run", "--rm", "--network", "none", "--entrypoint", "python",
                        image, "-c", verify, json.dumps(embedded)], check=True)
    with tempfile.TemporaryDirectory(prefix="trustgate-image-") as folder:
        archive = Path(folder) / "image.tar"
        subprocess.run(["docker", "save", "--output", str(archive), image], check=True)
        with archive.open("rb") as stream:
            archive_sha = hashlib.file_digest(stream, "sha256").hexdigest()
        provenance = {
            "checkoutSha": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
            "workingTreeClean": not bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT)),
            "imageId": subprocess.check_output(["docker", "image", "inspect", image, "--format", "{{.Id}}"], text=True).strip(),
            "archiveSha256": archive_sha,
        }
        reports = ROOT / "ci-reports"
        reports.mkdir(exist_ok=True)
        (reports / f"provenance-{args.name}.json").write_text(json.dumps(provenance, indent=2) + "\n")
        subprocess.run([sys.executable, str(Path(__file__).with_name("scan.py")), "image",
                        "--image-tar", str(archive), "--report", f"ci-reports/image-{args.name}.json"],
                       cwd=ROOT, check=True)


if __name__ == "__main__":
    main()
