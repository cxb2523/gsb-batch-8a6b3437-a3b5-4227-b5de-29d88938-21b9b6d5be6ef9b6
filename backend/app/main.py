"""Bounded, stateless reconstruction API for the experimental workspace."""

import asyncio
import base64
import io
import os
import threading
import time
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, RedirectResponse
from . import diagnostics
from starlette.concurrency import run_in_threadpool

from .baseline import MAX_BYTES
from .layout import Layout

job_lock = threading.Lock()
# Rendering is lighter than OCR but still CPU work; cap how many run at once.
render_slots = asyncio.Semaphore(2)
# Layouts carry embedded images (a cleaned background can be ~1.5 MB of base64).
RENDER_MAX_BYTES = 12 * 1024 * 1024

app = FastAPI(title="ScreenWeave API", version="0.1.0")
origins = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.middleware("http")
async def measure_requests(request: Request, call_next):
    if request.url.path not in {"/reconstruct", "/render", "/extract-text"} or request.method != "POST":
        return await call_next(request)
    start, status = time.monotonic(), 500
    try:
        response = await call_next(request)
        status = response.status_code
        return response
    finally:
        diagnostics.record(status, time.monotonic() - start)


@app.get("/", include_in_schema=False)
def dashboard_redirect():
    return RedirectResponse("/dashboard")


@app.get("/dashboard", response_class=HTMLResponse, include_in_schema=False)
def dashboard():
    return HTMLResponse((Path(__file__).parent / "dashboard.html").read_text(encoding="utf-8-sig"))


@app.get("/status")
def service_status():
    return diagnostics.snapshot(job_lock.locked())


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "screenweave-api"}


def validated(layout: dict) -> dict:
    """Return a layout exactly as /render would accept it, so the first edit never fails."""
    return Layout.model_validate(layout).model_dump(exclude_none=True)


def process_image(payload: bytes) -> dict:
    from reconstruct import reconstruct
    return package_layout(validated(reconstruct(payload)))


EXPORTS = ('html', 'react', 'tailwind', 'vue', 'svelte', 'next')


def export_files(kind: str, layout: dict, document: str, css: str) -> dict:
    """Every file of one export, keyed by its path in the project."""
    from react_export import react_files
    from framework_export import FRAMEWORKS, project_files
    if kind == 'html':
        return {'index.html': document, 'styles.css': css}
    if kind in FRAMEWORKS:
        return project_files(kind, layout, css)
    return react_files(layout, css, tailwind=kind == 'tailwind')


def package_layout(layout: dict, include_exports: bool = True, only: str | None = None, as_files: bool = False) -> dict:
    """Page HTML/CSS plus code exports: zipped, every kind or just `only`; or, with `as_files`, one kind as plain files."""
    from reconstruct import export

    from app.darkmode import dark_colours

    document, css = export(layout)
    if not include_exports:
        # Live editor previews only need the page; zip files are built when the user exports.
        # The editor shows the worked-out dark colours, so the user can see and override them.
        return {"layout": layout, "html": document, "css": css, "exports": {},
                **({"dark": dark_colours(layout)} if layout.get("dark_mode") else {})}
    if as_files:
        # For opening the project in an online editor such as StackBlitz.
        return {"layout": layout, "html": document, "css": css, "files": export_files(only or 'react', layout, document, css)}
    exports = {}
    for kind in (only,) if only else EXPORTS:
        archive_bytes = io.BytesIO()
        with ZipFile(archive_bytes, "w", ZIP_DEFLATED) as archive:
            for name, content in sorted(export_files(kind, layout, document, css).items()):
                archive.writestr(name, content)
        exports[kind] = base64.b64encode(archive_bytes.getvalue()).decode("ascii")
    return {"layout": layout, "html": document, "css": css, "exports": exports}


@app.post('/render')
async def render_layout(request: Request, exports: bool = True, only: str | None = None, files: bool = False) -> dict:
    from pydantic import ValidationError
    if only is not None and only not in EXPORTS:
        raise HTTPException(422, 'Unknown export type.')
    payload = bytearray()
    async for chunk in request.stream():
        if len(payload) + len(chunk) > RENDER_MAX_BYTES:
            raise HTTPException(413, 'Layout is too large.')
        payload.extend(chunk)
    try:
        layout = Layout.model_validate_json(bytes(payload)).model_dump(exclude_none=True)
    except ValidationError as exc:
        raise HTTPException(422, 'Invalid layout properties. Check sizes, colors, and element IDs.') from exc
    async with render_slots:
        return await run_in_threadpool(package_layout, layout, exports, only, files)


@app.post("/reconstruct")
async def reconstruct_image(request: Request) -> dict:
    if not job_lock.acquire(blocking=False):
        raise HTTPException(429, "Another screenshot is being processed. Try again shortly.")
    try:
        payload = bytearray()
        async for chunk in request.stream():
            if len(payload) + len(chunk) > MAX_BYTES:
                raise HTTPException(413, "Please upload an image smaller than 5 MiB.")
            payload.extend(chunk)
        try:
            return await run_in_threadpool(process_image, bytes(payload))
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
    finally:
        job_lock.release()


@app.post('/extract-text')
async def extract_image_text(request: Request):
    from .text_extraction import extract_text
    if not job_lock.acquire(blocking=False):
        raise HTTPException(429, 'Another screenshot is being processed. Try again shortly.')
    try:
        payload=bytearray()
        async for chunk in request.stream():
            if len(payload)+len(chunk)>MAX_BYTES:
                raise HTTPException(413, 'Please upload an image smaller than 5 MiB.')
            payload.extend(chunk)
        try:
            layout=await run_in_threadpool(extract_text,bytes(payload))
            return await run_in_threadpool(package_layout,validated(layout))
        except ValueError as exc:
            raise HTTPException(422,str(exc)) from exc
    finally:
        job_lock.release()
