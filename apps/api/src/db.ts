import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = DatabaseSync;

const MIGRATIONS: string[] = [
  `CREATE TABLE users (
     id            INTEGER PRIMARY KEY AUTOINCREMENT,
     email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
     name          TEXT NOT NULL,
     password_hash TEXT NOT NULL,
     created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
   );
   CREATE TABLE sessions (
     id         TEXT PRIMARY KEY,               -- SHA-256 do token; o token em si nunca é salvo
     user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at TEXT NOT NULL,
     created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
   );
   CREATE INDEX sessions_user ON sessions(user_id);
   CREATE TABLE datasets (
     id         TEXT PRIMARY KEY,
     user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name       TEXT NOT NULL,
     filename   TEXT NOT NULL,
     row_count  INTEGER NOT NULL,
     columns    TEXT NOT NULL,                  -- JSON: esquema + perfil estatístico de cada coluna
     created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
   );
   CREATE INDEX datasets_user ON datasets(user_id);
   CREATE TABLE dataset_rows (
     dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
     idx        INTEGER NOT NULL,
     data       TEXT NOT NULL,                  -- JSON com os valores já convertidos para o tipo da coluna
     PRIMARY KEY (dataset_id, idx)
   ) WITHOUT ROWID;
   CREATE TABLE dashboards (
     id          TEXT PRIMARY KEY,
     user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name        TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
     updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
   );
   CREATE INDEX dashboards_user ON dashboards(user_id);
   CREATE TABLE widgets (
     id           TEXT PRIMARY KEY,
     dashboard_id TEXT NOT NULL REFERENCES dashboards(id) ON DELETE CASCADE,
     dataset_id   TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
     title        TEXT NOT NULL,
     chart        TEXT NOT NULL,
     query        TEXT NOT NULL,                -- JSON validado pelo esquema de consulta
     position     INTEGER NOT NULL,
     created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
   );
   CREATE INDEX widgets_dashboard ON widgets(dashboard_id);`,
];

export function openDatabase(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

function migrate(db: DB) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  const row = db.prepare('SELECT version FROM schema_version').get() as { version: number } | undefined;
  let version = row?.version ?? 0;
  if (!row) db.prepare('INSERT INTO schema_version (version) VALUES (0)').run();
  for (; version < MIGRATIONS.length; version++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[version]!);
      db.prepare('UPDATE schema_version SET version = ?').run(version + 1);
    });
  }
}

export function transaction<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
