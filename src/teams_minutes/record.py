from __future__ import annotations

import importlib.util
import threading
import time
import wave
from dataclasses import dataclass
from pathlib import Path

from .errors import RecordError

_INSTALL_HINT = (
    "未安装录音依赖：uv pip install -e '.[record]'"
    "（macOS 若提示 PortAudio 错误，先执行 brew install portaudio）"
)


def recording_available() -> bool:
    return (
        importlib.util.find_spec("sounddevice") is not None
        and importlib.util.find_spec("numpy") is not None
    )


def list_input_devices() -> list[dict]:
    if not recording_available():
        raise RecordError(_INSTALL_HINT)
    import sounddevice as sd  # type: ignore[import-not-found]

    devices: list[dict] = []
    for index, info in enumerate(sd.query_devices()):
        channels = int(info.get("max_input_channels", 0))
        if channels > 0:
            devices.append(
                {"index": index, "name": info["name"], "channels": channels}
            )
    return devices


@dataclass
class RecordStatus:
    recording: bool
    elapsed_s: float = 0.0
    device: str | None = None


class Recorder:
    """Capture mono audio to a WAV file in a background thread.

    Prefers 16 kHz but falls back to the device's native sample rate when the
    device rejects it (BlackHole / aggregate devices usually only accept
    44.1/48 kHz); ffmpeg resamples to 16 kHz before transcription. All input
    channels are downmixed to mono, so an aggregate device (loopback + mic)
    records both the meeting audio and the local speaker.
    """

    def __init__(
        self,
        out_path: Path,
        *,
        device: int | None = None,
        samplerate: int = 16000,
    ):
        if not recording_available():
            raise RecordError(_INSTALL_HINT)
        self.out_path = Path(out_path)
        self.device = device
        self.samplerate = samplerate
        self.channels = 1
        self._stream = None
        self._wave = None
        self._thread: threading.Thread | None = None
        self._stop = threading.Event()
        self._started_at: float | None = None

    @property
    def elapsed(self) -> float:
        if not self._started_at:
            return 0.0
        return time.time() - self._started_at

    def start(self) -> None:
        if self._thread is not None:
            raise RecordError("录音已在进行中")
        import sounddevice as sd  # type: ignore[import-not-found]

        info = sd.query_devices(self.device, kind="input")
        self.channels = max(1, int(info["max_input_channels"]))
        try:
            sd.check_input_settings(
                device=self.device,
                channels=self.channels,
                samplerate=self.samplerate,
                dtype="int16",
            )
        except Exception:
            self.samplerate = int(round(float(info["default_samplerate"])))

        self.out_path.parent.mkdir(parents=True, exist_ok=True)
        try:
            self._stream = sd.InputStream(
                samplerate=self.samplerate,
                channels=self.channels,
                dtype="int16",
                device=self.device,
            )
            self._stream.start()
        except Exception as exc:
            raise RecordError(f"无法打开录音设备：{exc}") from exc
        self._wave = wave.open(str(self.out_path), "wb")
        self._wave.setnchannels(1)
        self._wave.setsampwidth(2)
        self._wave.setframerate(self.samplerate)
        self._stop.clear()
        self._started_at = time.time()
        self._thread = threading.Thread(
            target=self._run, name="teams-minutes-recorder", daemon=True
        )
        self._thread.start()

    def _run(self) -> None:
        assert self._stream is not None and self._wave is not None
        import numpy as np  # type: ignore[import-not-found]

        try:
            while not self._stop.is_set():
                data, _overflowed = self._stream.read(1024)
                if data.shape[1] > 1:
                    # 聚合设备（BlackHole + 麦克风）等多声道输入下混为单声道
                    data = (
                        data.astype(np.int32).mean(axis=1).astype(np.int16).reshape(-1, 1)
                    )
                self._wave.writeframes(data.tobytes())
        except Exception:
            self._stop.set()

    def stop(self) -> Path:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=5)
        if self._stream is not None:
            try:
                self._stream.stop()
                self._stream.close()
            except Exception:
                pass
        if self._wave is not None:
            self._wave.close()
        self._thread = None
        self._stream = None
        self._wave = None
        return self.out_path


class RecordManager:
    """Single active recording, used by the local web server."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._recorder: Recorder | None = None
        self._device_name: str | None = None

    def start(self, out_path: Path, device: int | None = None) -> None:
        with self._lock:
            if self._recorder is not None:
                raise RecordError("录音已在进行中")
            recorder = Recorder(out_path, device=device)
            recorder.start()
            self._recorder = recorder
            try:
                devices = list_input_devices()
                name = next(
                    (item["name"] for item in devices if item["index"] == device),
                    None,
                )
            except Exception:
                name = None
            self._device_name = name or ("系统默认输入" if device is None else str(device))

    def stop(self) -> Path:
        with self._lock:
            if self._recorder is None:
                raise RecordError("当前没有进行中的录音")
            path = self._recorder.stop()
            self._recorder = None
            self._device_name = None
            return path

    def status(self) -> RecordStatus:
        with self._lock:
            recorder = self._recorder
            return RecordStatus(
                recording=recorder is not None,
                elapsed_s=recorder.elapsed if recorder else 0.0,
                device=self._device_name if recorder else None,
            )
