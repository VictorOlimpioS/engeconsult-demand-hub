from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models import User
from app.schemas.person import PersonListResponse
from app.services.people import list_people

router = APIRouter(prefix="/api/v1/people", tags=["people"])


@router.get("", response_model=PersonListResponse)
def list_people_route(
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
    search: Annotated[str | None, Query(max_length=200)] = None,
) -> PersonListResponse:
    return list_people(db, search=search)
