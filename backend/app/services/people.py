from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Person
from app.schemas.person import PersonListResponse, PersonResponse


def _escape_ilike(term: str) -> str:
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def list_people(db: Session, search: str | None = None) -> PersonListResponse:
    """List people exclusively from public.people, ordered alphabetically by full_name."""
    stmt = select(Person)
    if search is not None:
        cleaned_search = search.strip()
        if cleaned_search:
            stmt = stmt.where(
                Person.full_name.ilike(_escape_ilike(cleaned_search), escape="\\")
            )

    people = db.scalars(stmt.order_by(Person.full_name.asc(), Person.id.asc())).all()
    items = [PersonResponse.model_validate(person) for person in people]
    return PersonListResponse(items=items, total=len(items))
