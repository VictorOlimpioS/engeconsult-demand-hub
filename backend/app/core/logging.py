import json
import logging
import sys
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any

REDACTED_VALUE = "[REDACTED]"
HTTP_LOGGER_NAME = "app.http"
_HANDLER_MARKER = "_engeconsult_json_handler"

SENSITIVE_KEYS: frozenset[str] = frozenset(
    {
        "authorization",
        "password",
        "password_hash",
        "token",
        "access_token",
        "secret",
        "jwt_secret_key",
        "cookie",
        "set-cookie",
        "set_cookie",
        "x-api-key",
        "x_api_key",
    }
)

_STANDARD_RECORD_ATTRS: frozenset[str] = frozenset(
    {
        "args",
        "asctime",
        "created",
        "exc_info",
        "exc_text",
        "filename",
        "funcName",
        "levelname",
        "levelno",
        "lineno",
        "message",
        "module",
        "msecs",
        "msg",
        "name",
        "pathname",
        "process",
        "processName",
        "relativeCreated",
        "stack_info",
        "taskName",
        "thread",
        "threadName",
    }
)


def _is_sensitive_key(key: str) -> bool:
    return key.strip().lower() in SENSITIVE_KEYS


def redact_sensitive_data(value: Any) -> Any:
    """Recursively mask sensitive keys in mappings/sequences without mutating inputs."""
    if isinstance(value, Mapping):
        sanitized: dict[Any, Any] = {}
        for key, item in value.items():
            if isinstance(key, str) and _is_sensitive_key(key):
                sanitized[key] = REDACTED_VALUE
            else:
                sanitized[key] = redact_sensitive_data(item)
        return sanitized
    if isinstance(value, list):
        return [redact_sensitive_data(item) for item in value]
    if isinstance(value, tuple):
        return tuple(redact_sensitive_data(item) for item in value)
    return value


class JsonLogFormatter(logging.Formatter):
    """Emit one sanitized single-line JSON object per log record."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
        }

        for key, value in record.__dict__.items():
            if key in _STANDARD_RECORD_ATTRS or key.startswith("_"):
                continue
            payload[key] = value

        message = record.getMessage()
        if "event" not in payload:
            payload["message"] = message
        elif message and message != payload["event"]:
            payload["message"] = message

        sanitized_payload = redact_sensitive_data(payload)
        return json.dumps(sanitized_payload, ensure_ascii=False, default=str)


def configure_logging(level: int = logging.INFO) -> logging.Logger:
    """Idempotently configure structured JSON logging on root and app.http loggers."""
    root_logger = logging.getLogger()
    has_json_handler = any(
        getattr(handler, _HANDLER_MARKER, False) or isinstance(handler.formatter, JsonLogFormatter)
        for handler in root_logger.handlers
    )

    if not has_json_handler:
        # Write to stderr so CLI commands that emit structured JSON on stdout stay clean.
        handler = logging.StreamHandler(sys.stderr)
        handler.setFormatter(JsonLogFormatter())
        setattr(handler, _HANDLER_MARKER, True)
        root_logger.addHandler(handler)

    if root_logger.level == logging.NOTSET or root_logger.level > level:
        root_logger.setLevel(level)

    http_logger = logging.getLogger(HTTP_LOGGER_NAME)
    http_logger.setLevel(level)
    http_logger.propagate = True
    return http_logger
