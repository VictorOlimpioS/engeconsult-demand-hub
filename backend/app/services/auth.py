from functools import lru_cache

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password, verify_password
from app.models import User


@lru_cache(maxsize=1)
def _get_dummy_password_hash() -> str:
    # Constant-work Argon2id hash used to equalize timing when a username does not exist.
    return hash_password("dummy-password-for-timing-equalization")


def authenticate_user(db: Session, username: str, password: str) -> User | None:
    """Authenticate an active user by username and password; returns None on any failure."""
    user = db.scalar(select(User).where(User.username == username))
    if user is None:
        verify_password(password, _get_dummy_password_hash())
        return None

    password_matches = verify_password(password, user.password_hash)
    if not password_matches or not user.is_active:
        return None

    return user
