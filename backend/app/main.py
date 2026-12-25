import re
import time
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.routes import auth as auth_routes
from app.api.routes import demands as demands_routes
from app.api.routes import insights as insights_routes
from app.api.routes import people as people_routes
from app.core.database import check_database_connection
from app.core.logging import configure_logging

_REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")

_HTTP_STATUS_CODES: dict[int, str] = {
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
}

http_logger = configure_logging()


def sanitize_request_id(raw_id: str | None) -> str:
    if raw_id is not None and _REQUEST_ID_PATTERN.fullmatch(raw_id):
        return raw_id
    return str(uuid4())


def _extract_raw_request_id(scope: Scope) -> str | None:
    for header_name, header_value in scope.get("headers", ()):
        if header_name.lower() == b"x-request-id":
            try:
                return header_value.decode("latin-1")
            except UnicodeDecodeError:
                return None
    return None


def _get_request_id(request: Request) -> str:
    existing = getattr(request.state, "request_id", None)
    if isinstance(existing, str) and existing:
        return existing
    request_id = sanitize_request_id(request.headers.get("X-Request-ID"))
    request.state.request_id = request_id
    return request_id


class RequestContextLoggingMiddleware:
    """Propagate sanitized X-Request-ID and emit one LGPD-safe JSON log per HTTP request."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        state = scope.setdefault("state", {})
        request_id = sanitize_request_id(_extract_raw_request_id(scope))
        state["request_id"] = request_id

        started_at = time.perf_counter()
        status_code = 500

        async def send_with_request_id(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = int(message["status"])
                headers = [
                    (name, value)
                    for name, value in message.get("headers", ())
                    if name.lower() != b"x-request-id"
                ]
                headers.append((b"x-request-id", request_id.encode("ascii")))
                message = {**message, "headers": headers}
            await send(message)

        try:
            await self.app(scope, receive, send_with_request_id)
        finally:
            duration_ms = round((time.perf_counter() - started_at) * 1000, 2)
            raw_user_id = state.get("user_id")
            raw_user_role = state.get("user_role")
            http_logger.info(
                "http_request",
                extra={
                    "event": "http_request",
                    "request_id": request_id,
                    "method": scope.get("method", ""),
                    "path": scope.get("path", ""),
                    "status_code": status_code,
                    "duration_ms": duration_ms,
                    "user_id": raw_user_id if isinstance(raw_user_id, str) else None,
                    "user_role": raw_user_role if isinstance(raw_user_role, str) else None,
                },
            )


app = FastAPI(title="Engeconsult Demand Hub")
app.add_middleware(RequestContextLoggingMiddleware)
app.include_router(auth_routes.router)
app.include_router(demands_routes.router)
app.include_router(insights_routes.router)
app.include_router(people_routes.router)


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    request_id = _get_request_id(request)
    default_code = _HTTP_STATUS_CODES.get(exc.status_code, "HTTP_ERROR")

    code = default_code
    message = "Erro na requisicao."
    details: Any = None

    if isinstance(exc.detail, dict):
        raw_code = exc.detail.get("code")
        raw_message = exc.detail.get("message")
        code = str(raw_code) if raw_code else default_code
        message = str(raw_message) if raw_message else message
        details = exc.detail.get("details")
    elif isinstance(exc.detail, str) and exc.detail:
        message = exc.detail

    headers = dict(exc.headers) if exc.headers else {}
    headers["X-Request-ID"] = request_id

    return JSONResponse(
        status_code=exc.status_code,
        content={
            "code": code,
            "message": message,
            "details": details,
            "request_id": request_id,
        },
        headers=headers,
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    request_id = _get_request_id(request)
    details = [
        {
            "loc": list(error.get("loc", ())),
            "msg": str(error.get("msg", "")),
            "type": str(error.get("type", "")),
        }
        for error in exc.errors()
    ]

    return JSONResponse(
        status_code=422,
        content={
            "code": "VALIDATION_ERROR",
            "message": "Erro de validacao nos dados enviados.",
            "details": details,
            "request_id": request_id,
        },
        headers={"X-Request-ID": request_id},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    request_id = _get_request_id(request)
    raw_user_id = getattr(request.state, "user_id", None)
    raw_user_role = getattr(request.state, "user_role", None)

    http_logger.error(
        "unhandled_exception",
        extra={
            "event": "unhandled_exception",
            "request_id": request_id,
            "method": request.method,
            "path": request.url.path,
            "exception_type": type(exc).__name__,
            "user_id": raw_user_id if isinstance(raw_user_id, str) else None,
            "user_role": raw_user_role if isinstance(raw_user_role, str) else None,
        },
    )

    return JSONResponse(
        status_code=500,
        content={
            "code": "INTERNAL_SERVER_ERROR",
            "message": "Erro interno no servidor.",
            "details": None,
            "request_id": request_id,
        },
        headers={"X-Request-ID": request_id},
    )


@app.get("/health")
def health() -> JSONResponse:
    if check_database_connection():
        return JSONResponse(status_code=200, content={"status": "ok", "database": "connected"})
    return JSONResponse(
        status_code=503, content={"status": "degraded", "database": "disconnected"}
    )
