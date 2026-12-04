"use client";

import { useEffect, useRef, useState } from "react";
import {
  formatClock,
  getDevices,
  getRecordStatus,
  startRecording,
  stopRecording,
  type DeviceInfo,
} from "@/lib/api";
import JobProgress from "./JobProgress";

interface Props {
  recordAvailable: boolean;
  onDone: () => void;
}

export default function RecordCard({ recordAvailable, onDone }: Props) {
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [deviceIndex, setDeviceIndex] = useState("");
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [starting, setStarting] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const deviceRef = useRef("");

  useEffect(() => {
    deviceRef.current = deviceIndex;
  }, [deviceIndex]);

  useEffect(() => {
    if (!recordAvailable) {
      return;
    }
    void loadDevices();
    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordAvailable]);

  async function loadDevices() {
    try {
      const result = await getDevices();
      setDevices(result.devices);
      setDeviceError(result.available ? null : result.error ?? "录音不可用");
      if (result.devices.length > 0 && !deviceRef.current) {
        setDeviceIndex(String(result.devices[0].index));
      }
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : String(err));
    }
  }

  async function toggle() {
    setError(null);
    if (!recording) {
      setStarting(true);
      try {
        await startRecording(deviceIndex ? Number(deviceIndex) : null);
        setRecording(true);
        setElapsed(0);
        timerRef.current = window.setInterval(() => {
          void getRecordStatus()
            .then((status) => setElapsed(status.elapsed_s))
            .catch(() => {
              /* transient */
            });
        }, 1000);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setStarting(false);
      }
      return;
    }

    try {
      const result = await stopRecording();
      setJobId(result.job_id);
      setRecording(false);
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section className="card">
      <h2>录制会议</h2>
      <p className="note">
        抓取系统音频或麦克风。抓系统声音需安装 BlackHole 虚拟声卡（见 README）。
      </p>
      {!recordAvailable ? (
        <div className="banner info">
          未安装录音依赖：<code>uv pip install -e &apos;.[record]&apos;</code>
        </div>
      ) : (
        <>
          <div className="form-row">
            <label htmlFor="record-device">输入设备</label>
            <div className="device-row">
              <select
                id="record-device"
                className="input"
                value={deviceIndex}
                onChange={(event) => setDeviceIndex(event.target.value)}
                disabled={recording}
              >
                {devices.length === 0 ? <option value="">无可用设备</option> : null}
                {devices.map((device) => (
                  <option key={device.index} value={device.index}>
                    {device.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn ghost"
                onClick={() => void loadDevices()}
                disabled={recording}
              >
                刷新
              </button>
            </div>
          </div>
          {deviceError ? <div className="banner error">{deviceError}</div> : null}
          <div className="record-controls">
            <button
              type="button"
              className={`btn ${recording ? "secondary" : "danger"}`}
              onClick={() => void toggle()}
              disabled={starting || devices.length === 0}
            >
              {recording ? "■ 停止并生成纪要" : "● 开始录音"}
            </button>
            {recording ? (
              <span className="record-status">
                <span className="record-dot" />
                录音中 {formatClock(elapsed)}
              </span>
            ) : null}
          </div>
        </>
      )}
      {error ? <div className="banner error">{error}</div> : null}
      {jobId ? <JobProgress jobId={jobId} onDone={onDone} /> : null}
    </section>
  );
}
