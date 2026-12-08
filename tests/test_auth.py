"""Authentication tests."""

from fastapi.testclient import TestClient


def test_register_login_and_me(client: TestClient):
    reg = client.post(
        "/api/auth/register",
        json={"username": "SureshAvu", "display_name": "SureshAvu", "password": "mypassword"},
    )
    assert reg.status_code == 201
    data = reg.json()
    assert data["user"]["username"] == "sureshavu"
    assert data["access_token"]

    # Duplicate registration fails with 409
    dup = client.post(
        "/api/auth/register",
        json={"username": "sureshavu", "password": "otherpassword"},
    )
    assert dup.status_code == 409

    # Wrong password rejected
    bad_login = client.post(
        "/api/auth/login",
        json={"username": "sureshavu", "password": "wrong"},
    )
    assert bad_login.status_code == 401

    # Valid login succeeds
    login = client.post(
        "/api/auth/login",
        json={"username": "SureshAvu", "password": "mypassword"},
    )
    assert login.status_code == 200
    token = login.json()["access_token"]

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["display_name"] == "SureshAvu"


def test_demo_login(client: TestClient):
    resp = client.post("/api/auth/demo")
    assert resp.status_code == 200
    body = resp.json()
    assert body["user"]["username"] == "operator"
    assert body["access_token"]
