import logging

from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_engine
from app.core.security import hash_password
from app.models import Area, User

logger = logging.getLogger(__name__)

CANONICAL_AREAS: tuple[tuple[str, str], ...] = (
    ("TI", "TI"),
    ("SEGURANCA", "Segurança"),
    ("BANCO_DE_DADOS", "Banco de Dados"),
    ("DESENVOLVIMENTO", "Desenvolvimento"),
    ("INFRAESTRUTURA", "Infraestrutura"),
)


def _seed_users(settings: Settings) -> list[tuple[str | None, SecretStr | None, str]]:
    return [
        (settings.seed_admin_user, settings.seed_admin_password, "admin"),
        (settings.seed_viewer_user, settings.seed_viewer_password, "viewer"),
    ]


def run_seed(session: Session, settings: Settings) -> None:
    """Idempotently ensure the 5 canonical areas and the admin/viewer users."""
    for code, name in CANONICAL_AREAS:
        statement = insert(Area).values(code=code, name=name)
        session.execute(statement.on_conflict_do_nothing(index_elements=["code"]))

    for username, password, role in _seed_users(settings):
        if not username or not password:
            raise RuntimeError(
                f"Seed credentials for role '{role}' are missing "
                "(set SEED_*_USER and SEED_*_PASSWORD in the environment)."
            )
        existing = session.scalar(select(User.id).where(User.username == username))
        if existing is not None:
            continue
        session.execute(
            insert(User)
            .values(
                username=username,
                password_hash=hash_password(password.get_secret_value()),
                role=role,
            )
            .on_conflict_do_nothing(index_elements=["username"])
        )

    session.commit()


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    with Session(get_engine()) as session:
        run_seed(session, get_settings())
    logger.info("Seed completed (areas and users ensured)")


if __name__ == "__main__":
    main()
