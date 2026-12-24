import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError

from app import main
from app.core import database


@pytest.fixture
def client() -> TestClient:
    return TestClient(main.app)


def test_health_returns_200_when_database_is_up(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(main, "check_database_connection", lambda: True)

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "connected"}


def test_health_returns_503_when_database_is_down(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(main, "check_database_connection", lambda: False)

    response = client.get("/health")

    assert response.status_code == 503
    assert response.json() == {"status": "degraded", "database": "disconnected"}



def test_check_database_connection_returns_false_on_sqlalchemy_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FailingConnection:
        def __enter__(self) -> "FailingConnection":
            return self

        def __exit__(self, *exc_info: object) -> None:
            return None

        def execute(self, *args: object, **kwargs: object) -> None:
            raise SQLAlchemyError("select 1 failed")

    class FakeEngine:
        def connect(self) -> FailingConnection:
            return FailingConnection()

    monkeypatch.setattr(database, "get_engine", lambda: FakeEngine())

    assert database.check_database_connection() is False
