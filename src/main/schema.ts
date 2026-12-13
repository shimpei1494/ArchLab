import type { ModelTrace } from '../shared/models';
import type { Analysis } from '../shared/repository';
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

export const formGenerations = sqliteTable('form_generations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  revisionId: integer('revision_id').notNull().references(() => revisions.id),
  source: text('source').notNull(),
  createdAt: text('created_at').notNull(),
}, table => [index('form_generations_revision_idx').on(table.revisionId)]);

export const conversationTurns = sqliteTable('conversation_turns', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  revisionId: integer('revision_id').notNull().references(() => revisions.id),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  createdAt: text('created_at').notNull(),
  draftVersion: text('draft_version'),
  trace: text('trace', { mode: 'json' }).$type<ModelTrace>(),
  analysisId: text('analysis_id'),
}, table => [index('conversation_turns_revision_idx').on(table.revisionId)]);

export const architectureDrafts = sqliteTable('architecture_drafts', {
  projectId: integer('project_id').primaryKey().references(() => projects.id),
  baseRevisionId: integer('base_revision_id').notNull().references(() => revisions.id),
  version: text('version').notNull(),
  architecture: text('architecture').notNull(),
});

export const designs = sqliteTable('designs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  projectId: integer('project_id').notNull().references(() => projects.id),
  name: text('name').notNull(),
  version: text('version').notNull(),
  architecture: text('architecture').notNull(),
  createdAt: text('created_at').notNull(),
}, table => [index('designs_project_idx').on(table.projectId, table.id)]);

export const repositories = sqliteTable('repositories', {
  projectId: integer('project_id').primaryKey().references(() => projects.id),
  root: text('root').notNull(),
});

export const analyses = sqliteTable('analyses', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  projectId: integer('project_id').notNull().references(() => projects.id),
  data: text('data', { mode: 'json' }).$type<Analysis>().notNull(),
}, table => [index('analyses_project_idx').on(table.projectId, table.id)]);
