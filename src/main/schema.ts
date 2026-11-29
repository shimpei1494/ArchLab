import { type AnySQLiteColumn, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const revisions = sqliteTable('revisions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  parentId: integer('parent_id').references((): AnySQLiteColumn => revisions.id),
  architecture: text('architecture').notNull(),
  createdAt: text('created_at').notNull(),
  description: text('description').notNull(),
});
