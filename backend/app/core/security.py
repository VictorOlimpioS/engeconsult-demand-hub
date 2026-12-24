from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import jwt
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher

from app.core.config import Settings

ALLOWED_JWT_ALGORITHMS: frozenset[str] = frozenset({"HS256"})
REQUIRED_JWT_CLAIMS: tuple[str, ...] = ("sub", "role", "exp")

_password_hash = PasswordHash((Argon2Hasher(),))


def hash_password(password: str) -> str:
    """Return an Argon2id hash with a random salt."""
    return _password_hash.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Return True when the password matches the Argon2id hash."""
    return _password_hash.verify(password, password_hash)


def _validate_jwt_settings(settings: Settings) -> tuple[str, str, int]:
    if settings.jwt_secret_key is None:
        raise ValueError("JWT_SECRET_KEY must be configured")

    secret = settings.jwt_secret_key.get_secret_value()
    if not secret.strip():
        raise ValueError("JWT_SECRET_KEY must not be empty")

    if settings.jwt_algorithm not in ALLOWED_JWT_ALGORITHMS:
        raise ValueError("JWT_ALGORITHM is not in the allowed list")

    if settings.jwt_expire_minutes <= 0:
        raise ValueError("JWT_EXPIRE_MINUTES must be greater than zero")

    return secret, settings.jwt_algorithm, settings.jwt_expire_minutes


def create_access_token(user_id: UUID, role: str, settings: Settings) -> tuple[str, int]:
    """Issue a signed JWT access token and return (token, expires_in_seconds)."""
    secret, algorithm, expire_minutes = _validate_jwt_settings(settings)
    expires_in = expire_minutes * 60
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "role": role,
        "iat": now,
        "exp": now + timedelta(seconds=expires_in),
    }
    token = jwt.encode(payload, secret, algorithm=algorithm)
    return token, expires_in


def decode_access_token(token: str, settings: Settings) -> dict[str, Any]:
    """Verify signature, algorithm allowlist, expiration and required claims."""
    secret, algorithm, _ = _validate_jwt_settings(settings)
    return jwt.decode(
        token,
        secret,
        algorithms=[algorithm],
        options={"require": list(REQUIRED_JWT_CLAIMS)},
    )
