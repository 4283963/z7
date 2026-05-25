const { sanitizeProfile, safeNonEmptyArray, EMPTY_PROFILE } = require("./src/validators");
const { compareProfiles, computeSimilarity, findBestPair } = require("./src/compare");

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (e) {
    console.error(`  ✗ ${name}: ${e.message}`);
    failed++;
  }
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg || "assertion failed");
}

function assertEq(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(msg || `expected ${expected}, got ${actual}`);
  }
}

console.log("sanitizeProfile:");

test("null input returns empty profile", () => {
  const r = sanitizeProfile(null);
  assert(r.has_signal === false);
  assert(Array.isArray(r.waveform));
  assert(r.waveform.length === 0);
});

test("undefined input returns empty profile", () => {
  const r = sanitizeProfile(undefined);
  assert(r.has_signal === false);
});

test("non-object input returns empty profile", () => {
  const r = sanitizeProfile("hello");
  assert(r.has_signal === false);
});

test("empty waveform and spectrum → no signal", () => {
  const r = sanitizeProfile({ waveform: [], spectrum: [], peak_frequency_hz: 100 });
  assert(r.has_signal === false);
});

test("waveform but no spectrum → no signal", () => {
  const r = sanitizeProfile({ waveform: [0.1, 0.2], spectrum: [], peak_frequency_hz: 100 });
  assert(r.has_signal === false);
});

test("spectrum but no waveform → no signal", () => {
  const r = sanitizeProfile({ waveform: [], spectrum: [1, 2, 3], peak_frequency_hz: 100 });
  assert(r.has_signal === false);
});

test("both arrays present and peak > 0 → has signal", () => {
  const r = sanitizeProfile({
    waveform: [0.1, 0.2, 0.3],
    spectrum: [1, 2, 3],
    peak_frequency_hz: 500,
  });
  assert(r.has_signal === true);
  assertEq(r.waveform.length, 3);
});

test("arrays present but peak is 0 → no signal", () => {
  const r = sanitizeProfile({
    waveform: [0.1, 0.2],
    spectrum: [1, 2],
    peak_frequency_hz: 0,
  });
  assert(r.has_signal === false);
});

test("waveform/spectrum are non-arrays → treated as empty", () => {
  const r = sanitizeProfile({ waveform: "abc", spectrum: 123, peak_frequency_hz: 100 });
  assert(r.has_signal === false);
  assert(r.waveform.length === 0);
  assert(r.spectrum.length === 0);
});

test("numeric fields are sanitized with fallbacks", () => {
  const r = sanitizeProfile({
    waveform: [1],
    spectrum: [1],
    peak_frequency_hz: null,
    tail_length_sec: undefined,
    hollow_score: "abc",
  });
  assertEq(r.peak_frequency_hz, 0);
  assertEq(r.tail_length_sec, 0);
  assertEq(r.hollow_score, 0);
});

test("Infinity rms_db is preserved (Python sends -Infinity for silent)", () => {
  const r = sanitizeProfile({ rms_db: -Infinity });
  assert(r.rms_db === -Infinity);
});

console.log("\ncompareProfiles:");

test("both profiles are null → no_signal_both verdict", () => {
  const r = compareProfiles(null, null);
  assertEq(r.verdict, "no_signal_both");
  assertEq(r.overall_similarity, 0);
  assert(r.has_signal_a === false);
  assert(r.has_signal_b === false);
});

test("one profile null, one valid → no_signal_one verdict", () => {
  const r = compareProfiles(null, {
    waveform: [1, 2],
    spectrum: [3, 4],
    peak_frequency_hz: 500,
  });
  assertEq(r.verdict, "no_signal_one");
  assertEq(r.overall_similarity, 0);
});

test("both profiles empty → no_signal_both verdict", () => {
  const r = compareProfiles({ waveform: [], spectrum: [] }, { waveform: [], spectrum: [] });
  assertEq(r.verdict, "no_signal_both");
});

test("both valid profiles → computes similarity", () => {
  const profile = {
    waveform: [0.1, 0.2, 0.15, 0.05, -0.1],
    spectrum: [10, 50, 120, 80, 30, 10],
    peak_frequency_hz: 650,
    tail_length_sec: 0.35,
    hollow_score: 0.72,
    sample_rate: 44100,
    duration_sec: 1.0,
    rms_db: -18.5,
  };
  const r = compareProfiles(profile, { ...profile, peak_frequency_hz: 640 });
  assert(r.verdict.startsWith("match_"));
  assert(r.overall_similarity > 0);
  assert(r.has_signal_a === true);
  assert(r.has_signal_b === true);
  assert(r.metrics.frequency_match !== null);
  assert(r.metrics.tail_match !== null);
  assert(r.metrics.spectrum_similarity !== null);
});

test("identical profiles → high match", () => {
  const profile = {
    waveform: [0.1, 0.2, 0.15],
    spectrum: [10, 50, 120, 80, 30],
    peak_frequency_hz: 650,
    tail_length_sec: 0.35,
    hollow_score: 0.72,
    sample_rate: 44100,
    duration_sec: 1.0,
    rms_db: -18.5,
  };
  const r = compareProfiles(profile, profile);
  assertEq(r.verdict, "match_high");
  assert(r.metrics.waveform_similarity > 0.99);
  assert(r.metrics.spectrum_similarity > 0.99);
  assertEq(r.metrics.frequency_match, 1);
  assertEq(r.metrics.tail_match, 1);
});

console.log("\nfindBestPair:");

test("empty list → null", () => {
  const r = findBestPair([]);
  assert(r === null);
});

test("single walnut → null", () => {
  const r = findBestPair([{ id: 1, name: "A", profile: {} }]);
  assert(r === null);
});

test("two walnuts with no signal → no valid pair", () => {
  const r = findBestPair([
    { id: 1, name: "A", profile: { waveform: [], spectrum: [] } },
    { id: 2, name: "B", profile: { waveform: [], spectrum: [] } },
  ]);
  assert(r === null);
});

test("finds the best pair among 3 walnuts", () => {
  const baseProfile = {
    waveform: [0.1, 0.2, 0.15, 0.05, -0.1, 0.05, 0.1],
    spectrum: [10, 50, 120, 80, 30, 10, 5],
    peak_frequency_hz: 650,
    tail_length_sec: 0.35,
    hollow_score: 0.72,
    sample_rate: 44100,
    duration_sec: 1.0,
    rms_db: -18.5,
  };
  const similarProfile = { ...baseProfile, peak_frequency_hz: 640 };
  const differentProfile = {
    ...baseProfile,
    peak_frequency_hz: 2000,
    tail_length_sec: 0.05,
    waveform: [-0.5, 0.3, -0.2, 0.4, -0.3, 0.1, -0.1],
    spectrum: [100, 10, 5, 3, 2, 1, 0],
  };
  const r = findBestPair([
    { id: 1, name: "南疆石", profile: baseProfile },
    { id: 2, name: "四座楼", profile: similarProfile },
    { id: 3, name: "苹果园", profile: differentProfile },
  ]);
  assert(r !== null);
  assert(r.walnut_a.id === 1 || r.walnut_b.id === 1);
  assert(r.walnut_a.id === 2 || r.walnut_b.id === 2);
  assert(r.score > 0);
  assert(r.metrics !== null);
});

test("computeSimilarity with identical profiles → score ≈ 1", () => {
  const profile = {
    waveform: [0.1, 0.2, 0.15],
    spectrum: [10, 50, 120, 80, 30],
    peak_frequency_hz: 650,
    tail_length_sec: 0.35,
    hollow_score: 0.72,
    sample_rate: 44100,
    duration_sec: 1.0,
    rms_db: -18.5,
  };
  const r = computeSimilarity(profile, profile);
  assert(r.score > 0.99);
  assert(r.has_signal_a === true);
  assert(r.has_signal_b === true);
});

test("computeSimilarity with one empty profile → score 0", () => {
  const profile = {
    waveform: [0.1, 0.2],
    spectrum: [10, 50],
    peak_frequency_hz: 650,
    tail_length_sec: 0.35,
  };
  const empty = { waveform: [], spectrum: [] };
  const r = computeSimilarity(profile, empty);
  assertEq(r.score, 0);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
