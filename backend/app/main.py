import re
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.routes import auth as auth_routes
from app.api.routes import demands as demands_routes
from app.api.routes import insights as insights_routes
from app.core.database import check_database_connection

_REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")

_HTTP_STATUS_CODES: dict[int, str] = {
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
}

app = FastAPI(title="Engeconsult Demand Hub")
app.include_router(auth_routes.router)
app.include_router(demands_routes.router)
app.include_router(insights_routes.router)


def _resolve_request_id(request: Request) -> str:
    raw_id = request.headers.get("X-Request-ID")
    if raw_id is not None:
        candidate = raw_id.strip()
        if candidate and _REQUEST_ID_PATTERN.fullmatch(candidate):
            return candidate
    return str(uuid4())


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    request_id = _resolve_request_id(request)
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
    request_id = _resolve_request_id(request)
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


@app.get("/health")
def health() -> JSONResponse:
    if check_database_connection():
        return JSONResponse(status_code=200, content={"status": "ok", "database": "connected"})
    return JSONResponse(
        status_code=503, content={"status": "degraded", "database": "disconnected"}
    )
