from __future__ import annotations

import asyncio
import copy
import json
import os
import shutil
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import Body, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from .. import __version__
from ..asr import AUDIO_EXTS, SUPPORTED_EXTS
from ..asr.whisper_backend import available_backends
from ..config import (
    KNOWN_PROVIDERS,
    data_dir,
    default_config,
    load_config,
    mask_config,
    merge_config,
    save_config,
)
from ..errors import RecordError, TeamsMinutesError
from ..pipeline import process_meeting
from ..record import RecordManager, list_input_devices, recording_available
from ..store import (
    create_meeting,
    delete_meeting,
    ensure_data_dirs,
    get_meeting,
    list_meetings,
    save_meta,
)
from .jobs import Job, JobManager


def _web_dist() -> Path | None:
    candidates: list[Path] = []
    env_dir = os.environ.get("TEAMS_MINUTES_WEB_DIST")
    if env_dir:
        candidates.append(Path(env_dir).expanduser())
    # Packaged static export (make web copies web/out here).
    candidates.append(Path(__file__).resolve().parents[1] / "web_dist")
    # Editable/dev checkout: <project>/web/out
    candidates.append(Path(__file__).resolve().parents[3] / "web" / "out")
    for candidate in candidates:
        if (candidate / "index.html").exists():
            return candidate
    return None


def create_app() -> FastAPI:
    state: dict[str, Any] = {"cfg": load_config()}
    ensure_data_dirs(state["cfg"])
    jobs = JobManager()
    recorder = RecordManager()

    app = FastAPI(title="teams-minutes", version=__version__)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:8765",
            "http://127.0.0.1:8765",
        ],
        allow_origin_regex=r"http://(localhost|127\.0\.0\.1):\d+",
        allow_methods=["*"],
        allow_headers=["*"],
    )
    # Compress static assets and JSON responses. Starlette's middleware skips
    # text/event-stream, so the SSE job progress stream is unaffected.
    app.add_middleware(GZipMiddleware, minimum_size=1024)

    def submit_process(directory: Path, source: Path) -> Job:
        cfg_copy = copy.deepcopy(state["cfg"])

        def work(update):  # type: ignore[no-untyped-def]
            process_meeting(
                directory,
                source,
                cfg_copy,
                progress=lambda stage, fraction, message="": update(
                    stage, fraction, message
                ),
            )

        return jobs.submit(directory.name, work)

    # ---------------------------------------------------------------- health
    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {
            "ok": True,
            "version": __version__,
            "data_dir": str(data_dir(state["cfg"])),
            "web_built": _web_dist() is not None,
            "ffmpeg": bool(shutil.which("ffmpeg")),
            "asr_backends": available_backends(),
            "record_available": recording_available(),
        }

    # ---------------------------------------------------------------- config
    @app.get("/api/config")
    def get_config() -> dict[str, Any]:
        return mask_config(state["cfg"])

    @app.put("/api/config")
    def update_config(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
        updates: dict[str, Any] = {}
        if isinstance(payload.get("llm"), dict):
            llm_update = dict(payload["llm"])
            provider = llm_update.get("provider")
            if provider and provider not in KNOWN_PROVIDERS:
                raise HTTPException(400, f"未知的 provider：{provider}")
            updates["llm"] = llm_update
        if isinstance(payload.get("providers"), dict):
            allowed = set(default_config()["providers"].keys())
            providers: dict[str, Any] = {}
            for name, values in payload["providers"].items():
                if name not in allowed or not isinstance(values, dict):
                    continue
                clean = {
                    key: value
                    for key, value in values.items()
                    if key in ("model", "base_url", "api_key", "api_key_env")
                }
                if clean.get("api_key") in (None, "", "***"):
                    clean.pop("api_key", None)
                providers[name] = clean
            updates["providers"] = providers
        if isinstance(payload.get("asr"), dict):
            updates["asr"] = {
                key: value
                for key, value in payload["asr"].items()
                if key in ("backend", "model", "language", "initial_prompt")
            }
        if isinstance(payload.get("paths"), dict):
            value = str(payload["paths"].get("data_dir") or "").strip()
            if not value:
                raise HTTPException(400, "data_dir 不能为空")
            updates["paths"] = {"data_dir": value}

        new_cfg = merge_config(state["cfg"], updates)
        try:
            ensure_data_dirs(new_cfg)
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(400, f"无法使用数据目录：{exc}") from exc
        save_config(new_cfg)
        state["cfg"] = new_cfg
        return mask_config(new_cfg)

    # ------------------------------------------------------------- meetings
    @app.get("/api/meetings")
    def meetings(q: str = "") -> list[dict[str, Any]]:
        return list_meetings(state["cfg"], q)

    @app.get("/api/meetings/{meeting_id}")
    def meeting_detail(meeting_id: str) -> dict[str, Any]:
        try:
            return get_meeting(state["cfg"], meeting_id)
        except TeamsMinutesError as exc:
            raise HTTPException(404, str(exc)) from exc

    @app.put("/api/meetings/{meeting_id}/minutes")
    def meeting_save_minutes(
        meeting_id: str, payload: dict[str, Any] = Body(...)
    ) -> dict[str, Any]:
        content = payload.get("content")
        if not isinstance(content, str):
            raise HTTPException(400, "content 必须是字符串")
        try:
            meeting = get_meeting(state["cfg"], meeting_id)
        except TeamsMinutesError as exc:
            raise HTTPException(404, str(exc)) from exc
        directory = data_dir(state["cfg"]) / "meetings" / meeting["meta"]["id"]
        (directory / "minutes.md").write_text(content, encoding="utf-8")
        return {"ok": True}

    @app.delete("/api/meetings/{meeting_id}")
    def meeting_delete(meeting_id: str) -> dict[str, Any]:
        try:
            delete_meeting(state["cfg"], meeting_id)
        except TeamsMinutesError as exc:
            raise HTTPException(404, str(exc)) from exc
        return {"ok": True}

    @app.post("/api/upload")
    async def upload(
        file: UploadFile = File(...), title: str = Form("")
    ) -> dict[str, Any]:
        filename = Path(file.filename or "meeting").name
        ext = Path(filename).suffix.lower()
        if ext not in SUPPORTED_EXTS:
            supported = ", ".join(sorted(SUPPORTED_EXTS))
            raise HTTPException(400, f"不支持的文件类型 {ext or '(无扩展名)'}。支持：{supported}")
        root = ensure_data_dirs(state["cfg"])
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        tmp_path = root / "uploads" / f"{stamp}-{filename}"
        with tmp_path.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                out.write(chunk)
        source_kind = "audio" if ext in AUDIO_EXTS else ext.lstrip(".")
        directory, meta = create_meeting(
            state["cfg"],
            title=title or Path(filename).stem,
            source_name=filename,
            source_kind=source_kind,
        )
        final_path = directory / f"input{ext}"
        shutil.move(str(tmp_path), final_path)
        meta["source_path"] = final_path.name
        save_meta(directory, meta)
        job = submit_process(directory, final_path)
        return {"meeting_id": meta["id"], "job_id": job.id}

    # ---------------------------------------------------------------- jobs
    @app.get("/api/jobs/{job_id}/events")
    async def job_events(job_id: str) -> StreamingResponse:
        async def generate():  # type: ignore[no-untyped-def]
            while True:
                job = jobs.get(job_id)
                if job is None:
                    yield f"data: {json.dumps({'error': '任务不存在', 'done': True}, ensure_ascii=False)}\n\n"
                    return
                yield f"data: {json.dumps(job.snapshot(), ensure_ascii=False)}\n\n"
                if job.done:
                    return
                await asyncio.sleep(0.4)

        return StreamingResponse(
            generate(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    # -------------------------------------------------------------- devices
    @app.get("/api/devices")
    def devices() -> dict[str, Any]:
        try:
            return {"available": True, "devices": list_input_devices()}
        except RecordError as exc:
            return {"available": False, "devices": [], "error": str(exc)}

    # ------------------------------------------------------------- recording
    @app.post("/api/record/start")
    def record_start(payload: dict[str, Any] | None = Body(default=None)) -> dict[str, Any]:
        payload = payload or {}
        device = payload.get("device")
        root = ensure_data_dirs(state["cfg"])
        out_path = root / "uploads" / f"recording-{datetime.now().strftime('%Y%m%d-%H%M%S')}.wav"
        try:
            recorder.start(out_path, device=int(device) if device is not None else None)
        except RecordError as exc:
            raise HTTPException(400, str(exc)) from exc
        return {"ok": True}

    @app.get("/api/record/status")
    def record_status() -> dict[str, Any]:
        status = recorder.status()
        return {
            "recording": status.recording,
            "elapsed_s": round(status.elapsed_s, 1),
            "device": status.device,
        }

    @app.post("/api/record/stop")
    def record_stop() -> dict[str, Any]:
        try:
            audio_path = recorder.stop()
        except RecordError as exc:
            raise HTTPException(400, str(exc)) from exc
        directory, meta = create_meeting(
            state["cfg"],
            title=f"录音 {datetime.now().strftime('%Y-%m-%d %H:%M')}",
            source_name=audio_path.name,
            source_kind="audio",
        )
        final_path = directory / "input.wav"
        shutil.move(str(audio_path), final_path)
        meta["source_path"] = final_path.name
        save_meta(directory, meta)
        job = submit_process(directory, final_path)
        return {"meeting_id": meta["id"], "job_id": job.id}

    # ------------------------------------------------------------ static UI
    dist = _web_dist()
    if dist is not None:
        index_file = dist / "index.html"

        @app.exception_handler(StarletteHTTPException)
        async def spa_fallback(request, exc):  # type: ignore[no-untyped-def]
            if exc.status_code == 404 and not request.url.path.startswith("/api"):
                return FileResponse(index_file)
            return JSONResponse({"detail": exc.detail}, status_code=exc.status_code)

        app.mount("/", StaticFiles(directory=str(dist), html=True), name="web")
    else:

        @app.get("/", include_in_schema=False)
        def web_placeholder() -> JSONResponse:
            return JSONResponse(
                {
                    "web_built": False,
                    "message": (
                        "Web 界面尚未构建。请执行 "
                        "`npm --prefix web install && npm --prefix web run build && make web`，"
                        "或直接使用 CLI。"
                    ),
                }
            )

    return app
