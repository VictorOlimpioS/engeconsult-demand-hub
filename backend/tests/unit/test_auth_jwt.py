from datetime import UTC, datetime, timedelta
from uuid import uuid4

import jwt
import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.core.security import create_access_token, decode_access_token

TEST_SECRET = "test-jwt-secret-key-with-at-least-32-bytes"
OTHER_SECRET = "other-jwt-secret-key-with-at-least-32-bytes"


def _make_settings(
    *,
    secret: str | None = TEST_SECRET,
    algorithm: str = "HS256",
    expire_minutes: int = 60,
) -> Settings:
    return Settings(
        database_url="postgresql+psycopg://user:pass@localhost:5432/testdb",
        jwt_secret_key=SecretStr(secret) if secret is not None else None,
        jwt_algorithm=algorithm,
        jwt_expire_minutes=expire_minutes,
    )


def test_settings_allows_missing_jwt_secret_for_non_auth_flows() -> None:
    settings = _make_settings(secret=None)

    assert settings.jwt_secret_key is None
    assert settings.jwt_algorithm == "HS256"
    assert settings.jwt_expire_minutes == 60


def test_create_and_decode_valid_access_token() -> None:
    settings = _make_settings(expire_minutes=45)
    user_id = uuid4()

    token, expires_in = create_access_token(user_id=user_id, role="admin", settings=settings)
    claims = decode_access_token(token, settings)

    assert isinstance(token, str)
    assert expires_in == 45 * 60
    assert claims["sub"] == str(user_id)
    assert claims["role"] == "admin"
    assert isinstance(claims["iat"], int)
    assert isinstance(claims["exp"], int)
    assert claims["exp"] - claims["iat"] == expires_in


def test_decode_rejects_expired_token() -> None:
    settings = _make_settings()
    now = datetime.now(UTC)
    expired_token = jwt.encode(
        {
            "sub": str(uuid4()),
            "role": "viewer",
            "iat": now - timedelta(minutes=10),
            "exp": now - timedelta(seconds=1),
        },
        TEST_SECRET,
        algorithm="HS256",
    )

    with pytest.raises(jwt.ExpiredSignatureError):
        decode_access_token(expired_token, settings)


def test_decode_rejects_tampered_signature() -> None:
    settings = _make_settings()
    token, _ = create_access_token(user_id=uuid4(), role="admin", settings=settings)
    header, payload, signature = token.split(".")
    tampered_char = "A" if signature[0] != "A" else "B"
    tampered_token = f"{header}.{payload}.{tampered_char}{signature[1:]}"

    with pytest.raises(jwt.InvalidSignatureError):
        decode_access_token(tampered_token, settings)


def test_decode_rejects_wrong_secret() -> None:
    issuer_settings = _make_settings(secret=TEST_SECRET)
    verifier_settings = _make_settings(secret=OTHER_SECRET)
    token, _ = create_access_token(user_id=uuid4(), role="viewer", settings=issuer_settings)

    with pytest.raises(jwt.InvalidSignatureError):
        decode_access_token(token, verifier_settings)


def test_decode_rejects_alg_none_token() -> None:
    settings = _make_settings()
    now = datetime.now(UTC)
    unsigned_token = jwt.encode(
        {
            "sub": str(uuid4()),
            "role": "admin",
            "iat": now,
            "exp": now + timedelta(minutes=15),
        },
        key="",
        algorithm="none",
    )

    with pytest.raises(jwt.InvalidAlgorithmError):
        decode_access_token(unsigned_token, settings)


@pytest.mark.parametrize("algorithm", ["none", "HS384", "HS512", "RS256"])
def test_rejects_algorithm_outside_allowlist(algorithm: str) -> None:
    settings = _make_settings(algorithm=algorithm)

    with pytest.raises(ValueError, match="JWT_ALGORITHM"):
        create_access_token(user_id=uuid4(), role="admin", settings=settings)

    with pytest.raises(ValueError, match="JWT_ALGORITHM"):
        decode_access_token("header.payload.sig", settings)


@pytest.mark.parametrize("missing_claim", ["sub", "role", "exp"])
def test_decode_rejects_missing_required_claim(missing_claim: str) -> None:
    settings = _make_settings()
    now = datetime.now(UTC)
    payload: dict[str, object] = {
        "sub": str(uuid4()),
        "role": "admin",
        "iat": now,
        "exp": now + timedelta(minutes=15),
    }
    del payload[missing_claim]
    token = jwt.encode(payload, TEST_SECRET, algorithm="HS256")

    with pytest.raises(jwt.MissingRequiredClaimError):
        decode_access_token(token, settings)


@pytest.mark.parametrize("secret", [None, "", "   "])
def test_rejects_missing_or_blank_jwt_secret(secret: str | None) -> None:
    settings = _make_settings(secret=secret)

    with pytest.raises(ValueError, match="JWT_SECRET_KEY"):
        create_access_token(user_id=uuid4(), role="admin", settings=settings)

    with pytest.raises(ValueError, match="JWT_SECRET_KEY"):
        decode_access_token("header.payload.sig", settings)


@pytest.mark.parametrize("expire_minutes", [0, -1, -60])
def test_rejects_non_positive_expire_minutes(expire_minutes: int) -> None:
    settings = _make_settings(expire_minutes=expire_minutes)

    with pytest.raises(ValueError, match="JWT_EXPIRE_MINUTES"):
        create_access_token(user_id=uuid4(), role="admin", settings=settings)

    with pytest.raises(ValueError, match="JWT_EXPIRE_MINUTES"):
        decode_access_token("header.payload.sig", settings)
