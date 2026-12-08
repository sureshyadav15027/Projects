"""Document parsing utilities for uploaded resumes, job descriptions, and notes."""

from io import BytesIO
from pathlib import Path

import pymupdf
from docx import Document


SUPPORTED_EXTENSIONS = {".pdf", ".docx", ".txt", ".md"}


def extract_document_text(filename: str, raw_bytes: bytes) -> tuple[str, str]:
    """Extract clean text and normalized file type from PDF, DOCX, TXT, or MD bytes."""
    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        raise ValueError("Unsupported file type. Please upload PDF, DOCX, TXT, or MD.")

    if not raw_bytes:
        raise ValueError("Uploaded file is empty.")

    if ext == ".pdf":
        text = _extract_pdf(raw_bytes)
    elif ext == ".docx":
        text = _extract_docx(raw_bytes)
    else:
        text = raw_bytes.decode("utf-8", errors="replace")

    cleaned = _normalize_text(text)
    if not cleaned:
        raise ValueError("No readable text could be extracted from the uploaded document.")

    return cleaned, ext.lstrip(".")


def _extract_pdf(raw_bytes: bytes) -> str:
    doc = pymupdf.open(stream=raw_bytes, filetype="pdf")
    try:
        pages = [page.get_text("text") for page in doc]
    finally:
        doc.close()
    return "\n\n".join(p.strip() for p in pages if p.strip())


def _extract_docx(raw_bytes: bytes) -> str:
    doc = Document(BytesIO(raw_bytes))
    parts: list[str] = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
    for table in doc.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
            if cells:
                parts.append(" | ".join(cells))
    return "\n".join(parts)


def _normalize_text(text: str) -> str:
    lines = [line.rstrip() for line in text.replace("\r\n", "\n").splitlines()]
    compact: list[str] = []
    blank_run = 0
    for line in lines:
        if not line.strip():
            blank_run += 1
            if blank_run <= 1:
                compact.append("")
        else:
            blank_run = 0
            compact.append(line.strip())
    return "\n".join(compact).strip()
