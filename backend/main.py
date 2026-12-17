"""Web API for the Incident Memory Agent.

The browser only talks to this server. API keys stay here, in .env.

Run from the project folder:
    uvicorn backend.main:app --port 8000
"""

from __future__ import annotations

import json
import logging
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import agent

log = logging.getLogger("incident-memory")

app = FastAPI(title="Incident Memory Agent", docs_url=None, redoc_url=None, openapi_url=None)


# ---------- errors: always a short, safe message; never keys or stack traces ----------

@app.exception_handler(agent.UserFacingError)
async def user_error_handler(_: Request, exc: agent.UserFacingError):
    return JSONResponse(status_code=exc.status, content={"detail": str(exc)})


@app.exception_handler(Exception)
async def unexpected_error_handler(_: Request, exc: Exception):
    log.error("Unexpected error: %s", agent.redact(f"{type(exc).__name__}: {exc}"))
    return JSONResponse(status_code=500, content={"detail": "Something went wrong on the server. Please try again."})


# ---------- request bodies ----------

class DiagnoseIn(BaseModel):
    error: str = Field(default="", max_length=50_000)
    memory_on: bool = True


class StepResult(BaseModel):
    index: int = Field(ge=0, le=50)
    result: Literal["worked", "failed"]


class FeedbackIn(BaseModel):
    diagnosis_id: str = Field(max_length=64)
    worked: bool | None = None
    steps: list[StepResult] = Field(default_factory=list, max_length=50)


class TeachIn(BaseModel):
    problem: str = Field(default="", max_length=5000)
    worked: str = Field(default="", max_length=5000)
    failed: str = Field(default="", max_length=5000)


# ---------- API ----------
# Endpoints are plain `def`, so FastAPI runs them on worker threads; the
# Hindsight and Groq SDK calls are blocking.

@app.get("/api/status")
def status():
    missing = agent.missing_settings()
    counts = None if missing else agent.count_memory_documents()
    return {"missing": missing, "bank": agent.BANK_ID, "model": agent.MODEL, "counts": counts}


@app.get("/api/memories")
def memories():
    if agent.missing_settings():
        return {"memories": []}
    index = agent.list_memory_index()
    if index is None:
        raise agent.UserFacingError("Could not read the memory bank from Hindsight.", 502)
    return {"memories": index}


@app.post("/api/load-samples")
def load_samples():
    agent.require_settings()
    saved, already = agent.load_sample_incidents()
    return {"saved": saved, "already": already}


@app.post("/api/diagnose")
def diagnose(body: DiagnoseIn):
    return agent.diagnose(body.error, body.memory_on)


def _ndjson(events):
    """Stream events as one JSON object per line. Errors become a final
    {"stage": "error"} line with a safe message, never a stack trace."""
    def gen():
        try:
            for event in events:
                yield json.dumps(event) + "\n"
        except agent.UserFacingError as exc:
            yield json.dumps({"stage": "error", "status": exc.status, "detail": str(exc)}) + "\n"
        except Exception as exc:
            log.error("Stream error: %s", agent.redact(f"{type(exc).__name__}: {exc}"))
            yield json.dumps({"stage": "error", "status": 500, "detail": "Something went wrong on the server. Please try again."}) + "\n"
    return StreamingResponse(gen(), media_type="application/x-ndjson", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


def _checked(make_events, *args):
    # Validate before streaming starts, so bad input still gets a normal 400/503.
    agent._prepare(args[0])
    return _ndjson(make_events(*args))


@app.post("/api/diagnose/stream")
def diagnose_stream(body: DiagnoseIn):
    return _checked(agent.diagnose_events, body.error, body.memory_on)


@app.post("/api/compare/stream")
def compare_stream(body: DiagnoseIn):
    return _checked(agent.compare_events, body.error)


@app.post("/api/feedback")
def feedback(body: FeedbackIn):
    steps = {s.index: s.result for s in body.steps}
    if body.worked is None and not steps:
        raise agent.UserFacingError("Mark at least one step as worked or failed.", 400)
    agent.require_settings()
    memory_id, already = agent.record_feedback(body.diagnosis_id, body.worked, steps or None)
    return {"memory_id": memory_id, "already_saved": already}


@app.delete("/api/memories/{memory_id}")
def forget(memory_id: str):
    if len(memory_id) > 64:
        raise agent.UserFacingError("Unknown memory.", 404)
    return {"forgotten": agent.forget_memory(memory_id)}


@app.post("/api/reset")
def reset():
    return agent.reset_demo()


@app.post("/api/teach")
def teach(body: TeachIn):
    if not body.problem.strip():
        raise agent.UserFacingError("Please describe the problem.", 400)
    if not (body.worked.strip() or body.failed.strip()):
        raise agent.UserFacingError("Please fill in what worked, what failed, or both.", 400)
    agent.require_settings()
    return {"memory_id": agent.save_teaching(body.problem, body.worked, body.failed)}


# ---------- serve the built React app (frontend/dist), if it exists ----------

DIST = agent.ROOT_DIR / "frontend" / "dist"

if DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "Not found"})
        file = (DIST / path).resolve()
        if path and file.is_file() and DIST.resolve() in file.parents:
            return FileResponse(file)
        return FileResponse(DIST / "index.html")
else:
    @app.get("/", include_in_schema=False)
    def no_frontend():
        return JSONResponse({
            "message": "API is running. Build the frontend (cd frontend && npm install && npm run build) "
                       "or run it in dev mode with npm run dev."
        })
