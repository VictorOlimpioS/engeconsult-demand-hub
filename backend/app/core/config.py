from functools import lru_cache

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore")

    database_url: str

    # Seed credentials come exclusively from the environment (no hardcoded defaults).
    seed_admin_user: str | None = None
    seed_admin_password: SecretStr | None = None
    seed_viewer_user: str | None = None
    seed_viewer_password: SecretStr | None = None

    # Portal extraction settings (required only when --source web is used).
    portal_base_url: str | None = None
    portal_username: str | None = None
    portal_password: SecretStr | None = None
    portal_timeout_seconds: float = 15.0
    portal_max_retries: int = 3
    portal_backoff_base_seconds: float = 1.0

    # JWT authentication settings (validated at token issue/decode time).
    jwt_secret_key: SecretStr | None = None
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
