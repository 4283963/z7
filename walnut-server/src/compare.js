"use strict";

const { sanitizeProfile, safeNonEmptyArray, EMPTY_PROFILE } = require("./validators");

function euclideanDistance(arrA, arrB) {
  const a = safeNonEmptyArray(arrA);
  const b = safeNonEmptyArray(arrB);

  if (a.length === 0 || b.length === 0) {
    return null;
  }

  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const diff = (Number(a[i]) || 0) - (Number(b[i]) || 0);
    sum += diff * diff;
  }
  return Math.sqrt(sum / len);
}

function cosineSimilarity(arrA, arrB) {
  const a = safeNonEmptyArray(arrA);
  const b = safeNonEmptyArray(arrB);

  if (a.length === 0 || b.length === 0) {
    return null;
  }

  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = Number(a[i]) || 0;
    const vb = Number(b[i]) || 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) {
    return null;
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function frequencyMatch(profileA, profileB) {
  if (!profileA.has_signal || !profileB.has_signal) {
    return null;
  }
  const fa = profileA.peak_frequency_hz;
  const fb = profileB.peak_frequency_hz;
  if (fa <= 0 || fb <= 0) {
    return null;
  }
  const diff = Math.abs(fa - fb);
  const avg = (fa + fb) / 2;
  return Math.max(0, 1 - diff / avg);
}

function tailMatch(profileA, profileB) {
  if (!profileA.has_signal || !profileB.has_signal) {
    return null;
  }
  const ta = profileA.tail_length_sec;
  const tb = profileB.tail_length_sec;
  if (ta <= 0 || tb <= 0) {
    return null;
  }
  const diff = Math.abs(ta - tb);
  const avg = (ta + tb) / 2;
  return Math.max(0, 1 - diff / avg);
}

function hollowScoreDiff(profileA, profileB) {
  if (!profileA.has_signal || !profileB.has_signal) {
    return null;
  }
  return Math.abs(profileA.hollow_score - profileB.hollow_score);
}

function compareProfiles(rawA, rawB) {
  const profileA = sanitizeProfile(rawA);
  const profileB = sanitizeProfile(rawB);

  const bothHaveSignal = profileA.has_signal && profileB.has_signal;
  const neitherHasSignal = !profileA.has_signal && !profileB.has_signal;

  const metrics = {
    waveform_distance: euclideanDistance(profileA.waveform, profileB.waveform),
    waveform_similarity: cosineSimilarity(profileA.waveform, profileB.waveform),
    spectrum_similarity: cosineSimilarity(profileA.spectrum, profileB.spectrum),
    frequency_match: frequencyMatch(profileA, profileB),
    tail_match: tailMatch(profileA, profileB),
    hollow_score_diff: hollowScoreDiff(profileA, profileB),
  };

  let overallSimilarity = 0;
  let verdict = "no_signal";

  if (bothHaveSignal) {
    let weightedSum = 0;
    let weightSum = 0;
    if (metrics.spectrum_similarity !== null) {
      weightedSum += metrics.spectrum_similarity * 0.35;
      weightSum += 0.35;
    }
    if (metrics.waveform_similarity !== null) {
      weightedSum += metrics.waveform_similarity * 0.2;
      weightSum += 0.2;
    }
    if (metrics.frequency_match !== null) {
      weightedSum += metrics.frequency_match * 0.25;
      weightSum += 0.25;
    }
    if (metrics.tail_match !== null) {
      weightedSum += metrics.tail_match * 0.2;
      weightSum += 0.2;
    }
    overallSimilarity = weightSum > 0 ? weightedSum / weightSum : 0;

    if (overallSimilarity >= 0.8) {
      verdict = "match_high";
    } else if (overallSimilarity >= 0.6) {
      verdict = "match_medium";
    } else if (overallSimilarity >= 0.4) {
      verdict = "match_low";
    } else {
      verdict = "no_match";
    }
  } else if (neitherHasSignal) {
    verdict = "no_signal_both";
  } else {
    verdict = "no_signal_one";
  }

  return {
    profile_a: profileA,
    profile_b: profileB,
    metrics,
    overall_similarity: overallSimilarity,
    verdict,
    has_signal_a: profileA.has_signal,
    has_signal_b: profileB.has_signal,
    timestamp: Date.now(),
  };
}

function computeSimilarity(rawA, rawB) {
  const profileA = sanitizeProfile(rawA);
  const profileB = sanitizeProfile(rawB);

  if (!profileA.has_signal || !profileB.has_signal) {
    return {
      score: 0,
      has_signal_a: profileA.has_signal,
      has_signal_b: profileB.has_signal,
    };
  }

  const metrics = {
    waveform_similarity: cosineSimilarity(profileA.waveform, profileB.waveform),
    spectrum_similarity: cosineSimilarity(profileA.spectrum, profileB.spectrum),
    frequency_match: frequencyMatch(profileA, profileB),
    tail_match: tailMatch(profileA, profileB),
  };

  let weightedSum = 0;
  let weightSum = 0;
  if (metrics.spectrum_similarity !== null) {
    weightedSum += metrics.spectrum_similarity * 0.35;
    weightSum += 0.35;
  }
  if (metrics.waveform_similarity !== null) {
    weightedSum += metrics.waveform_similarity * 0.2;
    weightSum += 0.2;
  }
  if (metrics.frequency_match !== null) {
    weightedSum += metrics.frequency_match * 0.25;
    weightSum += 0.25;
  }
  if (metrics.tail_match !== null) {
    weightedSum += metrics.tail_match * 0.2;
    weightSum += 0.2;
  }

  const score = weightSum > 0 ? weightedSum / weightSum : 0;
  return {
    score,
    metrics,
    has_signal_a: true,
    has_signal_b: true,
  };
}

function findBestPair(walnuts) {
  if (!Array.isArray(walnuts) || walnuts.length < 2) {
    return null;
  }

  let best = null;

  for (let i = 0; i < walnuts.length; i++) {
    for (let j = i + 1; j < walnuts.length; j++) {
      const a = walnuts[i];
      const b = walnuts[j];
      if (!a.profile || !b.profile) continue;

      const result = computeSimilarity(a.profile, b.profile);
      if (result.score <= 0) continue;

      if (!best || result.score > best.score) {
        best = {
          walnut_a: { id: a.id, name: a.name },
          walnut_b: { id: b.id, name: b.name },
          score: result.score,
          metrics: result.metrics || null,
        };
      }
    }
  }

  return best;
}

module.exports = {
  compareProfiles,
  computeSimilarity,
  findBestPair,
  euclideanDistance,
  cosineSimilarity,
};
