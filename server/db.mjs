import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeMenu } from './menu.mjs';

const MAX_NAME = 300;
const MAX_ROWS = 5000;

export function openDb(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS cooked (
      week TEXT NOT NULL,
      file TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (week, file)
    );
    CREATE TABLE IF NOT EXISTS pref (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS menu (
      week TEXT PRIMARY KEY,
      files TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS push_subscription (
      endpoint TEXT PRIMARY KEY,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS announced_menu (
      week TEXT PRIMARY KEY,
      announced_at TEXT NOT NULL
    );
  `);
  return db;
}

function validName(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_NAME && !/[\u0000/\\]/.test(value);
}

function assertCookedRow(row) {
  if (!row || !validName(row.week) || !validName(row.file)) {
    throw new Error('week and file are required');
  }
}

function now() {
  return new Date().toISOString();
}

function readMenus(db) {
  return db
    .prepare('SELECT week, files FROM menu ORDER BY week')
    .all()
    .map((row) => {
      let files = [];
      const details = {};
      try {
        const parsed = JSON.parse(row.files);
        const list = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.files) ? parsed.files : [];
        files = list.filter((name) => typeof name === 'string' && name.length > 0);
        const extra = parsed && !Array.isArray(parsed) ? parsed.details : null;
        if (extra && typeof extra === 'object') {
          for (const [file, detail] of Object.entries(extra)) {
            if (typeof detail === 'string' && detail.trim() && files.includes(file)) details[file] = detail.trim();
          }
        }
      } catch {
        files = [];
      }
      const menu = { week: row.week, files };
      if (Object.keys(details).length) menu.details = details;
      return menu;
    })
    .filter((row) => row.files.length > 0);
}

export function readState(db) {
  const cooked = db.prepare('SELECT week, file FROM cooked ORDER BY week, file').all();
  const show = db.prepare('SELECT value FROM pref WHERE key = ?').get('showCooked');
  return {
    cooked,
    showCooked: show ? show.value === '1' : null,
    menus: readMenus(db)
  };
}

/** Replace one week's preview menu. An empty file list removes it. */
export function setMenu(db, body) {
  const menu = normalizeMenu(body);
  if (menu.files.length === 0) {
    db.prepare('DELETE FROM menu WHERE week = ?').run(menu.week);
  } else {
    db.prepare(
      `INSERT INTO menu (week, files, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(week) DO UPDATE SET files = excluded.files, updated_at = excluded.updated_at`
    ).run(
      menu.week,
      JSON.stringify(menu.details ? { files: menu.files, details: menu.details } : menu.files),
      now()
    );
  }
  return readState(db);
}

export function setCooked(db, week, files, cooked) {
  if (!validName(week)) throw new Error('week is required');
  if (!Array.isArray(files) || files.length === 0 || files.length > 50) throw new Error('files are required');
  if (typeof cooked !== 'boolean') throw new Error('cooked must be a boolean');
  files.forEach((file) => {
    if (!validName(file)) throw new Error('file is required');
  });
  const insert = db.prepare(
    'INSERT INTO cooked (week, file, updated_at) VALUES (?, ?, ?) ON CONFLICT(week, file) DO UPDATE SET updated_at = excluded.updated_at'
  );
  const remove = db.prepare('DELETE FROM cooked WHERE week = ? AND file = ?');
  const stamp = now();
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const file of files) {
      if (cooked) insert.run(week, file, stamp);
      else remove.run(week, file);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function setShowCooked(db, showCooked) {
  if (typeof showCooked !== 'boolean') throw new Error('showCooked must be a boolean');
  db.prepare(
    'INSERT INTO pref (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run('showCooked', showCooked ? '1' : '0');
}

/** Insert cooked rows from any phone. Never deletes; uncooking is a separate write. */
export function unionCooked(db, payload) {
  const rows = Array.isArray(payload?.cooked) ? payload.cooked : [];
  if (rows.length > MAX_ROWS) throw new Error('too many cooked rows');
  rows.forEach(assertCookedRow);
  const insert = db.prepare(
    'INSERT INTO cooked (week, file, updated_at) VALUES (?, ?, ?) ON CONFLICT(week, file) DO NOTHING'
  );
  const stamp = now();
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const row of rows) insert.run(row.week, row.file, stamp);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return readState(db);
}
