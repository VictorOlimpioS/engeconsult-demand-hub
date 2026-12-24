from fastapi import FastAPI
from fastapi.responses import JSONResponse

from app.core.database import check_database_connection

app = FastAPI(title="Engeconsult Demand Hub")


@app.get("/health")
def health() -> JSONResponse:
    if check_database_connection():
        return JSONResponse(status_code=200, content={"status": "ok", "database": "connected"})
    return JSONResponse(
        status_code=503, content={"status": "degraded", "database": "disconnected"}
    )
