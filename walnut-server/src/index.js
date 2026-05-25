"use strict";

const express = require("express");
const cors = require("cors");
const { compareProfiles, findBestPair } = require("./compare");
const { sanitizeProfile, EMPTY_PROFILE } = require("./validators");
const db = require("./db");

const PORT = process.env.PORT || 4000;
const AUDIO_SERVICE_URL = process.env.AUDIO_SERVICE_URL || "http://localhost:8000";

const app = express();
app.use(cors());
app.use(express.json({ limit: "5mb" }));

app.get("/", (_req, res) => {
  res.json({
    service: "walnut-server",
    version: "1.0.0",
    audio_service_url: AUDIO_SERVICE_URL,
    endpoints: [
      { method: "POST", path: "/api/compare", description: "Compare two walnut profiles" },
      { method: "POST", path: "/api/validate", description: "Validate a single profile" },
      { method: "GET", path: "/api/walnuts", description: "List all walnuts" },
      { method: "POST", path: "/api/walnuts", description: "Create a walnut" },
      { method: "GET", path: "/api/walnuts/:id", description: "Get a walnut" },
      { method: "PUT", path: "/api/walnuts/:id", description: "Update a walnut" },
      { method: "DELETE", path: "/api/walnuts/:id", description: "Delete a walnut" },
      { method: "POST", path: "/api/find-best-pair", description: "Find the best matching pair" },
      { method: "GET", path: "/api/health", description: "Health check" },
    ],
  });
});

app.get("/api/health", (_req, res) => {
  const count = db.countWalnuts();
  res.json({ status: "ok", timestamp: Date.now(), walnut_count: count });
});

app.post("/api/validate", (req, res) => {
  const raw = req.body && req.body.profile ? req.body.profile : req.body;
  const profile = sanitizeProfile(raw);
  res.json({
    valid: profile.has_signal,
    has_signal: profile.has_signal,
    profile,
  });
});

app.post("/api/compare", (req, res) => {
  const { profile_a, profile_b } = req.body || {};

  if (!profile_a || !profile_b) {
    return res.status(400).json({
      error: "Both profile_a and profile_b are required",
      received: {
        has_profile_a: Boolean(profile_a),
        has_profile_b: Boolean(profile_b),
      },
    });
  }

  try {
    const result = compareProfiles(profile_a, profile_b);
    res.json(result);
  } catch (err) {
    console.error("[walnut-server] compare error:", err.message);
    res.status(500).json({
      error: "Comparison failed",
      message: err.message,
      fallback: {
        profile_a: sanitizeProfile(profile_a),
        profile_b: sanitizeProfile(profile_b),
        overall_similarity: 0,
        verdict: "error",
        has_signal_a: false,
        has_signal_b: false,
      },
    });
  }
});

app.get("/api/walnuts", (_req, res) => {
  const walnuts = db.listWalnuts();
  res.json({ count: walnuts.length, walnuts });
});

app.get("/api/walnuts/:id", (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const walnut = db.getWalnut(id);
  if (!walnut) {
    return res.status(404).json({ error: "Walnut not found" });
  }
  res.json(walnut);
});

app.post("/api/walnuts", (req, res) => {
  const { name, profile } = req.body || {};
  if (!name || typeof name !== "string" || name.trim().length === 0) {
    return res.status(400).json({ error: "name is required" });
  }
  if (!profile || typeof profile !== "object") {
    return res.status(400).json({ error: "profile is required" });
  }
  const cleanProfile = sanitizeProfile(profile);
  const walnut = db.createWalnut(name.trim(), cleanProfile);
  res.status(201).json(walnut);
});

app.put("/api/walnuts/:id", (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const existing = db.getWalnut(id);
  if (!existing) {
    return res.status(404).json({ error: "Walnut not found" });
  }

  const { name, profile } = req.body || {};
  const cleanName = name && typeof name === "string" ? name.trim() : undefined;
  const cleanProfile = profile && typeof profile === "object"
    ? sanitizeProfile(profile)
    : undefined;

  if (cleanName === undefined && cleanProfile === undefined) {
    return res.status(400).json({ error: "Nothing to update" });
  }

  const updated = db.updateWalnut(id, cleanName, cleanProfile);
  res.json(updated);
});

app.delete("/api/walnuts/:id", (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const deleted = db.deleteWalnut(id);
  if (!deleted) {
    return res.status(404).json({ error: "Walnut not found" });
  }
  res.json({ ok: true });
});

app.post("/api/find-best-pair", (_req, res) => {
  const walnuts = db.listWalnuts();
  if (walnuts.length < 2) {
    return res.json({
      found: false,
      reason: walnuts.length === 0 ? "no_walnuts" : "only_one",
      walnut_count: walnuts.length,
      best_pair: null,
    });
  }

  const best = findBestPair(walnuts);
  if (!best) {
    return res.json({
      found: false,
      reason: "no_valid_pair",
      walnut_count: walnuts.length,
      best_pair: null,
    });
  }

  res.json({
    found: true,
    walnut_count: walnuts.length,
    best_pair: best,
  });
});

app.use((err, _req, res, _next) => {
  console.error("[walnut-server] unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, () => {
  console.log(`[walnut-server] listening on port ${PORT}`);
  console.log(`[walnut-server] audio service at ${AUDIO_SERVICE_URL}`);
});
