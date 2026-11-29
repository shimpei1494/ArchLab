import { type AnySQLiteColumn, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const projects = sqliteTable('projects', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
});

export const revisions = sqliteTable('revisions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  projectId: integer('project_id').notNull().references(() => projects.id),
  parentId: integer('parent_id').references((): AnySQLiteColumn => revisions.id),
  architecture: text('architecture').notNull(),
  createdAt: text('created_at').notNull(),
  description: text('description').notNull(),
}, table => [index('revisions_project_idx').on(table.projectId, table.id)]);
