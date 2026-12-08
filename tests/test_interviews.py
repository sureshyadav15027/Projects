"""Interview session CRUD, document upload, search, export, and isolation tests."""

from io import BytesIO

from docx import Document
from fastapi.testclient import TestClient

from tests.conftest import register_and_headers


def test_interview_lifecycle_and_validation(client: TestClient):
    headers = register_and_headers(client, "operator1")

    # Invalid round fails validation
    bad = client.post(
        "/api/interviews",
        headers=headers,
        json={
            "full_name": "Mahammad",
            "attended_by": "SureshAvu",
            "company": "Yupp",
            "interview_round": "INVALID",
        },
    )
    assert bad.status_code == 422

    # Valid interview creation
    created = client.post(
        "/api/interviews",
        headers=headers,
        json={
            "full_name": "Mahammad",
            "attended_by": "SureshAvu",
            "company": "Yupp",
            "interview_round": "L1",
        },
    )
    assert created.status_code == 201
    session = created.json()
    sid = session["id"]
    assert session["full_name"] == "Mahammad"
    assert session["interview_round"] == "L1"

    # Update transcript & duration
    patched = client.patch(
        f"/api/interviews/{sid}",
        headers=headers,
        json={"transcript": "Explain Python GIL and asyncio.", "duration_seconds": 45},
    )
    assert patched.status_code == 200
    assert patched.json()["duration_seconds"] == 45
    assert "GIL" in patched.json()["transcript"]

    # Upload TXT document
    txt_upload = client.post(
        f"/api/interviews/{sid}/documents",
        headers=headers,
        files={"file": ("resume.txt", b"Senior Python Backend Developer with FastAPI and SQL.", "text/plain")},
    )
    assert txt_upload.status_code == 201
    doc_id = txt_upload.json()["id"]

    # Upload DOCX document
    docx_buf = BytesIO()
    doc = Document()
    doc.add_paragraph("Built distributed microservices handling 10k RPS.")
    doc.save(docx_buf)
    docx_upload = client.post(
        f"/api/interviews/{sid}/documents",
        headers=headers,
        files={
            "file": (
                "notes.docx",
                docx_buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert docx_upload.status_code == 201

    # Search history
    listed = client.get("/api/interviews?q=Yupp", headers=headers)
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert listed.json()[0]["document_count"] == 2

    # Export .txt
    exported = client.get(f"/api/interviews/{sid}/export", headers=headers)
    assert exported.status_code == 200
    assert "Mahammad" in exported.text
    assert "Explain Python GIL" in exported.text

    # Delete a document
    del_doc = client.delete(f"/api/interviews/{sid}/documents/{doc_id}", headers=headers)
    assert del_doc.status_code == 204

    # Cross-user isolation check
    other_headers = register_and_headers(client, "operator2")
    forbidden = client.get(f"/api/interviews/{sid}", headers=other_headers)
    assert forbidden.status_code == 404

    # Delete interview
    deleted = client.delete(f"/api/interviews/{sid}", headers=headers)
    assert deleted.status_code == 204
    assert client.get(f"/api/interviews/{sid}", headers=headers).status_code == 404
