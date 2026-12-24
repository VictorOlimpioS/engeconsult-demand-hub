import logging
from collections.abc import Generator
from functools import lru_cache

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings

logger = logging.getLogger(__name__)

SessionLocal = sessionmaker(autocommit=False, autoflush=False)


@lru_cache
def get_engine() -> Engine:
    return create_engine(get_settings().database_url, pool_pre_ping=True)


def get_db() -> Generator[Session, None, None]:
    """Yield a SQLAlchemy session bound to the shared engine and always close it."""
    db = SessionLocal(bind=get_engine())
    try:
        yield db
    finally:
        db.close()


def check_database_connection() -> bool:
    """Return True when `SELECT 1` succeeds; never raises or leaks details."""
    try:
        with get_engine().connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError:
        logger.warning("Database connectivity check failed")
        return False
    return True
