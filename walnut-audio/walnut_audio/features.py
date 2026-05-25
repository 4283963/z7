"""Audio feature extraction for walnut knock tests.

This module exposes pure functions used by the FastAPI HTTP service in
``app.py``.  It keeps the signal-processing logic isolated so it can be
exercised from the command line or from a notebook without spinning up a
server.

The workflow mirrors how a human collector evaluates "晃仁":
    1. Record a short microphone window while the user taps the walnut.
    2. Detect the tap onset and extract the main spectral peak
       (fundamental resonance of the hollow shell).
    3. Measure the tail length -- how long it takes the envelope to
       decay to 10% of its peak.
    4. Estimate the "hollowness" score from (peak_frequency, tail).
"""

from __future__ import annotations

from dataclasses import dataclass, asdict
from typing import List

import numpy as np
from scipy import signal
from scipy.fft import rfft, rfftfreq


DEFAULT_SAMPLE_RATE = 44_100
MIN_TAIL_DB = -20.0  # relative to peak; used for tail length measurement
TAP_MIN_DURATION_SEC = 0.05
TAP_MAX_DURATION_SEC = 3.0
ONSET_THRESHOLD_DB = -30.0  # onset detection relative to background


@dataclass
class WalnutProfile:
    """Result of analysing a single walnut knock."""

    sample_rate: int
    duration_sec: float
    peak_frequency_hz: float
    tail_length_sec: float
    rms_db: float
    hollow_score: float
    waveform: List[float]  # down-sampled to ~1 000 points for UI display
    spectrum: List[float]  # magnitudes of the positive-frequency DFT

    def to_dict(self) -> dict:
        return asdict(self)


def _hilbert_envelope(x: np.ndarray) -> np.ndarray:
    """Return the analytic-signal envelope of ``x``."""

    analytic = signal.hilbert(x - float(np.mean(x)))
    return np.abs(analytic)


def _detect_onset(envelope: np.ndarray, sample_rate: int) -> int:
    """Return the sample index where the tap begins.

    Onset is defined as the first sample whose envelope exceeds
    ``ONSET_THRESHOLD_DB`` below the global peak.  This is robust
    against low-level background hum.
    """

    if envelope.size == 0:
        return 0
    peak = float(np.max(envelope))
    if peak <= 0:
        return 0
    threshold = peak * (10 ** (ONSET_THRESHOLD_DB / 20.0))
    above = np.where(envelope >= threshold)[0]
    if above.size == 0:
        return 0
    # Walk back a tiny amount so the waveform picture includes the
    # attack ramp of the knock.
    lead_in = max(0, int(0.002 * sample_rate))
    return max(0, int(above[0]) - lead_in)


def _measure_tail(envelope: np.ndarray, sample_rate: int) -> float:
    """Seconds from peak to where envelope drops to 10% of peak."""

    if envelope.size < 2:
        return 0.0
    peak_idx = int(np.argmax(envelope))
    peak = float(envelope[peak_idx])
    if peak <= 0:
        return 0.0
    tail_threshold = peak * (10 ** (MIN_TAIL_DB / 20.0))
    tail_region = envelope[peak_idx:]
    below = np.where(tail_region <= tail_threshold)[0]
    if below.size == 0:
        tail_samples = tail_region.size
    else:
        tail_samples = int(below[0])
    return tail_samples / float(sample_rate)


def _downsample(x: np.ndarray, target: int = 1000) -> np.ndarray:
    """Drop samples to roughly ``target`` points, preserving shape."""

    if x.size <= target:
        return x.astype(np.float32)
    ratio = int(np.ceil(x.size / target))
    return x[::ratio].astype(np.float32)


def _hollow_score(peak_hz: float, tail_sec: float) -> float:
    """Heuristic hollowness estimate in [0, 1].

    Rattling walnuts (晃仁) tend to have a lower resonant peak and a
    noticeably longer ringing tail.  A dense, solid nut sounds bright
    and damped.  The formula below is a rough normalisation; calibrate
    it with a labelled dataset for production use.
    """

    freq_term = float(np.clip(1.0 - (peak_hz - 400.0) / 4000.0, 0.0, 1.0))
    tail_term = float(np.clip(tail_sec / 0.8, 0.0, 1.0))
    return float(np.clip(0.6 * freq_term + 0.4 * tail_term, 0.0, 1.0))


def analyse_waveform(samples: np.ndarray, sample_rate: int) -> WalnutProfile:
    """Turn a raw 1-D PCM array into a :class:`WalnutProfile`."""

    if samples.ndim != 1:
        samples = samples.mean(axis=1)
    samples = samples.astype(np.float64, copy=False)

    duration_sec = float(samples.size / sample_rate)
    if not (TAP_MIN_DURATION_SEC <= duration_sec <= TAP_MAX_DURATION_SEC):
        raise ValueError(
            f"Recording {duration_sec:.2f}s outside allowed range "
            f"[{TAP_MIN_DURATION_SEC}, {TAP_MAX_DURATION_SEC}]s."
        )

    # High-pass at 40 Hz removes DC / breath rumble without hurting
    # the walnut resonance band (≈ 400 Hz – 3 kHz).
    sos = signal.butter(4, 40.0 / (sample_rate / 2.0), btype="high", output="sos")
    filtered = signal.sosfiltfilt(sos, samples)

    envelope = _hilbert_envelope(filtered)
    onset = _detect_onset(envelope, sample_rate)
    tail = _measure_tail(envelope[onset:], sample_rate)

    # Spectrum is computed on the whole (filtered) signal so the UI
    # shows the full frequency picture, but we search the peak only
    # inside the walnut band.
    spectrum_mag = np.abs(rfft(filtered))
    freqs = rfftfreq(filtered.size, d=1.0 / sample_rate)
    band_mask = (freqs >= 200.0) & (freqs <= 6000.0)
    if np.any(band_mask):
        peak_idx = int(np.argmax(spectrum_mag[band_mask]))
        peak_hz = float(freqs[band_mask][peak_idx])
    else:
        peak_hz = 0.0

    rms = float(np.sqrt(np.mean(filtered ** 2)))
    rms_db = float(20.0 * np.log10(max(rms, 1e-12)))

    profile = WalnutProfile(
        sample_rate=int(sample_rate),
        duration_sec=float(duration_sec),
        peak_frequency_hz=peak_hz,
        tail_length_sec=float(tail),
        rms_db=rms_db,
        hollow_score=_hollow_score(peak_hz, tail),
        waveform=_downsample(filtered, 1000).tolist(),
        spectrum=_downsample(spectrum_mag.astype(np.float32), 512).tolist(),
    )
    return profile


def analyse_file(path: str) -> WalnutProfile:
    """Convenience helper for local testing."""

    import soundfile as sf  # local import so the server stays lean

    data, sr = sf.read(path, dtype="float64", always_2d=False)
    return analyse_waveform(data, sr)
