"""FastAPI service for walnut knock audio analysis."""

from __future__ import annotations

import io
import time
from typing import List, Optional

import numpy as np
import soundfile as sf
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from walnut_audio.features import (
    DEFAULT_SAMPLE_RATE,
    TAP_MAX_DURATION_SEC,
    TAP_MIN_DURATION_SEC,
    analyse_waveform,
)

app = FastAPI(
    title="walnut-audio",
    description="Audio feature extraction for walnut knock tests",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class RecordRequest(BaseModel):
    duration_sec: float = Field(
        default=1.0,
        ge=TAP_MIN_DURATION_SEC,
        le=TAP_MAX_DURATION_SEC,
        description="Recording window length in seconds",
    )
    sample_rate: int = Field(default=DEFAULT_SAMPLE_RATE, ge=8000, le=96000)


class AnalyseRequest(BaseModel):
    samples: List[float]
    sample_rate: int = Field(default=DEFAULT_SAMPLE_RATE, ge=8000, le=96000)


@app.get("/")
async def root():
    return {
        "service": "walnut-audio",
        "version": "1.0.0",
        "endpoints": [
            {"method": "POST", "path": "/api/record", "description": "Record from microphone and analyse"},
            {"method": "POST", "path": "/api/analyse", "description": "Analyse a raw PCM sample array"},
            {"method": "POST", "path": "/api/analyse-file", "description": "Analyse an uploaded audio file"},
            {"method": "GET", "path": "/api/health", "description": "Health check"},
        ],
    }


@app.get("/api/health")
async def health():
    return {"status": "ok", "timestamp": time.time()}


@app.post("/api/record")
async def record_and_analyse(req: RecordRequest):
    """Record a short microphone snippet and return its feature profile."""
    try:
        import sounddevice as sd
    except ImportError:
        raise HTTPException(status_code=500, detail="sounddevice not installed on this host")

    try:
        recording = sd.rec(
            int(req.duration_sec * req.sample_rate),
            samplerate=req.sample_rate,
            channels=1,
            dtype="float64",
        )
        sd.wait()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Recording failed: {exc}")

    samples = recording.flatten()
    if not np.any(samples):
        return {
            "has_signal": False,
            "reason": "silent_recording",
            "sample_rate": req.sample_rate,
            "duration_sec": req.duration_sec,
            "peak_frequency_hz": 0,
            "tail_length_sec": 0,
            "rms_db": -float("inf"),
            "hollow_score": 0,
            "waveform": [],
            "spectrum": [],
        }

    profile = analyse_waveform(samples, req.sample_rate)
    result = profile.to_dict()
    result["has_signal"] = True
    return result


@app.post("/api/analyse")
async def analyse_raw_samples(req: AnalyseRequest):
    """Accept a list of float samples and return feature analysis."""
    if not req.samples:
        return {
            "has_signal": False,
            "reason": "empty_samples",
            "sample_rate": req.sample_rate,
            "duration_sec": 0,
            "peak_frequency_hz": 0,
            "tail_length_sec": 0,
            "rms_db": -float("inf"),
            "hollow_score": 0,
            "waveform": [],
            "spectrum": [],
        }

    samples = np.array(req.samples, dtype=np.float64)
    if not np.any(samples):
        return {
            "has_signal": False,
            "reason": "silent_recording",
            "sample_rate": req.sample_rate,
            "duration_sec": 0,
            "peak_frequency_hz": 0,
            "tail_length_sec": 0,
            "rms_db": -float("inf"),
            "hollow_score": 0,
            "waveform": [],
            "spectrum": [],
        }

    profile = analyse_waveform(samples, req.sample_rate)
    result = profile.to_dict()
    result["has_signal"] = True
    return result


@app.post("/api/analyse-file")
async def analyse_uploaded_file(file: UploadFile = File(...)):
    """Accept an audio file upload and return feature analysis."""
    content = await file.read()
    if not content:
        return {
            "has_signal": False,
            "reason": "empty_file",
            "sample_rate": 0,
            "duration_sec": 0,
            "peak_frequency_hz": 0,
            "tail_length_sec": 0,
            "rms_db": -float("inf"),
            "hollow_score": 0,
            "waveform": [],
            "spectrum": [],
        }

    try:
        data, sr = sf.read(io.BytesIO(content), dtype="float64", always_2d=False)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Cannot decode audio: {exc}")

    if data.ndim > 1:
        data = data.mean(axis=1)

    if data.size == 0 or not np.any(data):
        return {
            "has_signal": False,
            "reason": "silent_file",
            "sample_rate": sr,
            "duration_sec": 0,
            "peak_frequency_hz": 0,
            "tail_length_sec": 0,
            "rms_db": -float("inf"),
            "hollow_score": 0,
            "waveform": [],
            "spectrum": [],
        }

    profile = analyse_waveform(data, sr)
    result = profile.to_dict()
    result["has_signal"] = True
    return result
