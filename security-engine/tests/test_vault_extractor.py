"""Security regression tests for security-engine/extract_vault.py."""
import json
import pathlib
import subprocess
import sys
import zipfile

import pytest

EXTRACTOR = pathlib.Path(__file__).resolve().parent.parent / "extract_vault.py"


def _run_extractor(path, mime_type):
    return subprocess.run(
        [sys.executable, "-B", str(EXTRACTOR), str(path), mime_type],
        capture_output=True,
        text=True,
        timeout=10,
    )


def _write_zip(path, entries):
    with zipfile.ZipFile(path, "w") as zf:
        for name, data in entries:
            zf.writestr(name, data)


def test_extracts_valid_text_and_bounds_length(tmp_path):
    target = tmp_path / "synthetic.txt"
    target.write_text("Synthetic Vault note " * 4000, encoding="utf-8")
    proc = _run_extractor(target, "text/plain")
    assert proc.returncode == 0
    payload = json.loads(proc.stdout)
    assert len(payload["text"]) == 48000


def test_rejects_zip_slip_and_backslash_entries(tmp_path):
    sys.path.insert(0, str(EXTRACTOR.parent))
    import extract_vault

    assert extract_vault._safe_zip_member("word\\evil.xml") is False
    assert extract_vault._safe_zip_member("..\\evil.xml") is False
    assert extract_vault._safe_zip_member("word/document.xml") is True

    for bad_name in ("../evil.xml", "/etc/passwd"):
        target = tmp_path / "bad.docx"
        _write_zip(
            target,
            [
                ("word/document.xml", b'<w:document xmlns:w="urn:test"><w:t>ok</w:t></w:document>'),
                (bad_name, b"bad"),
            ],
        )
        proc = _run_extractor(
            target,
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        assert proc.returncode == 2, bad_name
        assert proc.stdout.strip() == '{"error":"unreadable"}'


def test_rejects_macro_enabled_office_container(tmp_path):
    target = tmp_path / "macro.docx"
    _write_zip(
        target,
        [
            ("word/document.xml", b'<w:document xmlns:w="urn:test"><w:t>hello</w:t></w:document>'),
            ("word/vbaProject.bin", b"synthetic-macro"),
        ],
    )
    proc = _run_extractor(
        target,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert proc.returncode == 2
    assert proc.stdout.strip() == '{"error":"unreadable"}'


def test_rejects_corrupt_and_duplicate_zip_docx(tmp_path):
    corrupt = tmp_path / "corrupt.docx"
    corrupt.write_bytes(b"PK\x03\x04not-a-valid-zip")
    proc = _run_extractor(
        corrupt,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert proc.returncode == 2
    assert proc.stdout.strip() == '{"error":"unreadable"}'

    dup = tmp_path / "dup.docx"
    _write_zip(
        dup,
        [
            ("word/document.xml", b'<w:document xmlns:w="urn:test"><w:t>a</w:t></w:document>'),
            ("word/document.xml", b'<w:document xmlns:w="urn:test"><w:t>b</w:t></w:document>'),
        ],
    )
    proc2 = _run_extractor(
        dup,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert proc2.returncode == 2
    assert proc2.stdout.strip() == '{"error":"unreadable"}'


def test_defusedxml_blocks_entity_expansion_as_unreadable(tmp_path):
    pytest.importorskip("defusedxml")
    target = tmp_path / "xxe.docx"
    xml = (
        b'<?xml version="1.0"?>'
        b'<!DOCTYPE foo [<!ENTITY lol "lol">]>'
        b'<w:document xmlns:w="urn:test"><w:t>&lol;</w:t></w:document>'
    )
    _write_zip(target, [("word/document.xml", xml)])
    proc = _run_extractor(
        target,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert proc.returncode == 2
    assert proc.stdout.strip() == '{"error":"unreadable"}'


def test_extracts_safe_docx_when_defusedxml_present(tmp_path):
    pytest.importorskip("defusedxml")
    target = tmp_path / "clean.docx"
    xml = b'<w:document xmlns:w="urn:test"><w:t>Approved policy text.</w:t></w:document>'
    _write_zip(target, [("word/document.xml", xml)])
    proc = _run_extractor(
        target,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert proc.returncode == 0
    assert json.loads(proc.stdout) == {"text": "Approved policy text."}
