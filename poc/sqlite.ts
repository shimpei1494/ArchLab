import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

const projects = sqliteTable('projects', {
  id: text().primaryKey(),
  region: text().notNull(),
});
const directory = mkdtempSync(join(tmpdir(), 'archlab-sqlite-'));
const path = join(directory, 'probe.sqlite');
const project = { id: 'demo', region: 'ap-northeast-1' };

try {
  {
    using connection = new DatabaseSync(path);
    connection.exec('CREATE TABLE projects (id TEXT PRIMARY KEY, region TEXT NOT NULL)');
    drizzle({ client: connection }).insert(projects).values(project).run();
  }

  using reopened = new DatabaseSync(path);
  assert.deepEqual(drizzle({ client: reopened }).select().from(projects).all(), [project]);
  console.log({ electron: process.versions.electron, node: process.versions.node, sqlite: process.versions.sqlite, project });
} finally {
  rmSync(directory, { recursive: true, force: true });
}
