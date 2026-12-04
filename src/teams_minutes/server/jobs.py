from __future__ import annotations

import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Callable

ProgressUpdate = Callable[[str, float, str], None]
JobFunction = Callable[[ProgressUpdate], None]


class Job:
    def __init__(self, meeting_id: str | None):
        self.id = uuid.uuid4().hex[:12]
        self.meeting_id = meeting_id
        self.stage = "排队中"
        self.progress = 0.0
        self.message = ""
        self.done = False
        self.error: str | None = None
        self.created_at = time.time()

    def snapshot(self) -> dict:
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "stage": self.stage,
            "progress": round(self.progress, 3),
            "message": self.message,
            "done": self.done,
            "error": self.error,
        }


class JobManager:
    def __init__(self, max_workers: int = 2):
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()
        self._executor = ThreadPoolExecutor(
            max_workers=max_workers, thread_name_prefix="teams-minutes-job"
        )

    def submit(self, meeting_id: str | None, fn: JobFunction) -> Job:
        job = Job(meeting_id)
        with self._lock:
            self._jobs[job.id] = job

        def update(stage: str, fraction: float, message: str = "") -> None:
            if stage:
                job.stage = stage
            job.progress = fraction
            if message:
                job.message = message

        def run() -> None:
            try:
                fn(update)
            except Exception as exc:  # noqa: BLE001 - surfaced to the client
                job.error = str(exc)
            finally:
                job.done = True
                if not job.error:
                    job.stage = "完成"
                    job.progress = 1.0

        self._executor.submit(run)
        return job

    def get(self, job_id: str) -> Job | None:
        with self._lock:
            return self._jobs.get(job_id)
