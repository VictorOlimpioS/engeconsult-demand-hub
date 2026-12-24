from collections.abc import Callable
from typing import Annotated
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import decode_access_token
from app.models import User

_bearer_scheme = HTTPBearer(auto_error=False)


def _unauthorized_exception() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Token de autenticacao ausente, invalido ou expirado.",
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_scheme)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> User:
    """Validate Bearer JWT and return the active User loaded from PostgreSQL."""
    if (
        credentials is None
        or credentials.scheme.lower() != "bearer"
        or not credentials.credentials
    ):
        raise _unauthorized_exception()

    try:
        claims = decode_access_token(credentials.credentials, settings)
    except jwt.InvalidTokenError:
        raise _unauthorized_exception() from None

    raw_sub = claims.get("sub")
    if not isinstance(raw_sub, str):
        raise _unauthorized_exception()

    try:
        user_id = UUID(raw_sub)
    except ValueError:
        raise _unauthorized_exception() from None

    user = db.scalar(select(User).where(User.id == user_id))
    if user is None or not user.is_active:
        raise _unauthorized_exception()

    request.state.user_id = str(user.id)
    request.state.user_role = user.role
    return user


def require_roles(*allowed_roles: str) -> Callable[..., User]:
    """Build a FastAPI dependency that enforces RBAC against the persisted user.role."""
    normalized_roles = frozenset(role.strip() for role in allowed_roles if role.strip())
    if not normalized_roles:
        raise ValueError("require_roles requires at least one non-empty role")

    def _verify_role(current_user: Annotated[User, Depends(get_current_user)]) -> User:
        if current_user.role not in normalized_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Permissao insuficiente para esta operacao.",
            )
        return current_user

    return _verify_role
