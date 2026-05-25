"use strict";

const EMPTY_PROFILE = Object.freeze({
  sample_rate: 0,
  duration_sec: 0,
  peak_frequency_hz: 0,
  tail_length_sec: 0,
  rms_db: -Infinity,
  hollow_score: 0,
  waveform: [],
  spectrum: [],
  has_signal: false,
});

function isNonEmptyArray(value) {
  return Array.isArray(value) && value.length > 0;
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function safeNumber(value, fallback) {
  return isFiniteNumber(value) ? value : fallback;
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function safeNonEmptyArray(value) {
  return isNonEmptyArray(value) ? value : [];
}

function sanitizeProfile(raw) {
  if (!raw || typeof raw !== "object") {
    return { ...EMPTY_PROFILE };
  }

  const waveform = safeNonEmptyArray(raw.waveform);
  const spectrum = safeNonEmptyArray(raw.spectrum);
  const hasSignal = waveform.length > 0 && spectrum.length > 0;

  return {
    sample_rate: safeNumber(raw.sample_rate, 0),
    duration_sec: safeNumber(raw.duration_sec, 0),
    peak_frequency_hz: safeNumber(raw.peak_frequency_hz, 0),
    tail_length_sec: safeNumber(raw.tail_length_sec, 0),
    rms_db: safeNumber(raw.rms_db, -Infinity),
    hollow_score: safeNumber(raw.hollow_score, 0),
    waveform,
    spectrum,
    has_signal: hasSignal && raw.peak_frequency_hz > 0,
  };
}

module.exports = {
  EMPTY_PROFILE,
  isNonEmptyArray,
  isFiniteNumber,
  safeNumber,
  safeArray,
  safeNonEmptyArray,
  sanitizeProfile,
};
