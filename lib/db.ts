import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const DB_PATH = path.join(process.cwd(), 'data', 'planograms.db');

export { MAX_MACHINES } from './planograms';

let db: Database.Database | null = null;

function migratePositionLimit(database: Database.Database) {
  // Older databases restricted positions to 0-2 (3 machines). SQLite cannot
  // alter CHECK constraints, so rebuild the table when the old one is found.
  const row = database
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'planogram_images'`)
    .get() as { sql: string } | undefined;

  if (!row || !row.sql.includes('BETWEEN 0 AND 2')) return;

  database.pragma('foreign_keys = OFF');
  database.transaction(() => {
    database.exec(`
      CREATE TABLE planogram_images_new (
        id TEXT PRIMARY KEY,
        planogram_id TEXT NOT NULL,
        position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 3),
        filename TEXT NOT NULL,
        original_name TEXT NOT NULL,
        FOREIGN KEY (planogram_id) REFERENCES planograms(id) ON DELETE CASCADE,
        UNIQUE(planogram_id, position)
      );
      INSERT INTO planogram_images_new (id, planogram_id, position, filename, original_name)
        SELECT id, planogram_id, position, filename, original_name FROM planogram_images;
      DROP TABLE planogram_images;
      ALTER TABLE planogram_images_new RENAME TO planogram_images;
    `);
  })();
  database.pragma('foreign_keys = ON');
}

export function getDb(): Database.Database {
  if (!db) {
    const dir = path.dirname(DB_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    db.exec(`
      CREATE TABLE IF NOT EXISTS planograms (
        id TEXT PRIMARY KEY,
        month_start TEXT NOT NULL,
        month_end TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS planogram_images (
        id TEXT PRIMARY KEY,
        planogram_id TEXT NOT NULL,
        position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 3),
        filename TEXT NOT NULL,
        original_name TEXT NOT NULL,
        FOREIGN KEY (planogram_id) REFERENCES planograms(id) ON DELETE CASCADE,
        UNIQUE(planogram_id, position)
      );

      CREATE TABLE IF NOT EXISTS drawings (
        id TEXT PRIMARY KEY,
        image_id TEXT NOT NULL,
        strokes TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (image_id) REFERENCES planogram_images(id) ON DELETE CASCADE,
        UNIQUE(image_id)
      );
    `);

    migratePositionLimit(db);
  }
  return db;
}

export type Planogram = {
  id: string;
  month_start: string;
  month_end: string;
  created_at: string;
};

export type PlanogramImage = {
  id: string;
  planogram_id: string;
  position: number;
  filename: string;
  original_name: string;
};

export type Drawing = {
  id: string;
  image_id: string;
  strokes: string;
  updated_at: string;
};
