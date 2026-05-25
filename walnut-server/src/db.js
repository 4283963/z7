"use strict";

const path = require("path");
const Database = require("better-sqlite3");

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "..", "walnuts.db");

let db;

function getDb() {
  if (db) return db;
  db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS walnuts (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL,
      created_at  INTEGER NOT NULL,
      profile     TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_walnuts_created ON walnuts(created_at DESC);
  `);
  return db;
}

function rowToWalnut(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    created_at: row.created_at,
    profile: JSON.parse(row.profile),
  };
}

function listWalnuts() {
  const d = getDb();
  const rows = d.prepare("SELECT * FROM walnuts ORDER BY created_at DESC").all();
  return rows.map(rowToWalnut);
}

function getWalnut(id) {
  const d = getDb();
  const row = d.prepare("SELECT * FROM walnuts WHERE id = ?").get(id);
  return rowToWalnut(row);
}

function createWalnut(name, profile) {
  const d = getDb();
  const now = Date.now();
  const info = d
    .prepare("INSERT INTO walnuts (name, created_at, profile) VALUES (?, ?, ?)")
    .run(name, now, JSON.stringify(profile));
  return getWalnut(info.lastInsertRowid);
}

function updateWalnut(id, name, profile) {
  const d = getDb();
  if (name !== undefined && profile !== undefined) {
    d.prepare("UPDATE walnuts SET name = ?, profile = ? WHERE id = ?")
      .run(name, JSON.stringify(profile), id);
  } else if (name !== undefined) {
    d.prepare("UPDATE walnuts SET name = ? WHERE id = ?").run(name, id);
  } else if (profile !== undefined) {
    d.prepare("UPDATE walnuts SET profile = ? WHERE id = ?").run(JSON.stringify(profile), id);
  }
  return getWalnut(id);
}

function deleteWalnut(id) {
  const d = getDb();
  const info = d.prepare("DELETE FROM walnuts WHERE id = ?").run(id);
  return info.changes > 0;
}

function countWalnuts() {
  const d = getDb();
  const row = d.prepare("SELECT COUNT(*) AS c FROM walnuts").get();
  return row.c;
}

module.exports = {
  getDb,
  listWalnuts,
  getWalnut,
  createWalnut,
  updateWalnut,
  deleteWalnut,
  countWalnuts,
};
