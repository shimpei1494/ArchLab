import { DatabaseSync } from 'node:sqlite';
import { asc, desc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import * as v from 'valibot';
import {
  architectureSchema,
  initialArchitecture,
  projectIdSchema,
  projectNameSchema,
  proposalSchema,
  type ApplyResult,
  type Project,
} from '../shared/project';
import { conversationTurns, formGenerations, projects, revisions } from './schema';

export function openProjectStore(path: string, migrationsFolder: string) {
  const connection = new DatabaseSync(path);
  try {
    connection.exec('PRAGMA busy_timeout = 5000');
    const db = drizzle({ client: connection });
    if (migrate(db, { migrationsFolder })) throw new Error('Failed to initialize ArchLab migrations');

    function insertInitialRevision(query: Pick<typeof db, 'insert'>, projectId: number) {
      query.insert(revisions).values({
        projectId,
        architecture: JSON.stringify(initialArchitecture),
        createdAt: new Date().toISOString(),
        description: '東京リージョンの初期構成を作成',
      }).run();
    }

    db.transaction(tx => {
      if (!tx.select({ id: revisions.id }).from(revisions).limit(1).get()) insertInitialRevision(tx, 1);
    }, { behavior: 'immediate' });

    function readProject(query: Pick<typeof db, 'select'>, projectId?: number): Project {
      const project = projectId === undefined
        ? query.select().from(projects).orderBy(asc(projects.id)).limit(1).get()
        : query.select().from(projects).where(eq(projects.id, projectId)).get();
      if (!project) throw new Error('Project not found');
      const inProject = eq(revisions.projectId, project.id);
      const current = query.select().from(revisions).where(inProject).orderBy(desc(revisions.id)).limit(1).get();
      if (!current) throw new Error('Project has no revisions');
      const history = query.select({
        id: revisions.id,
        parentId: revisions.parentId,
        createdAt: revisions.createdAt,
        description: revisions.description,
      }).from(revisions).where(inProject).orderBy(desc(revisions.id)).all();
      const [head, ...older] = history;
      if (!head || head.id !== current.id) throw new Error('Inconsistent project history');
      return {
        ...project,
        architecture: v.parse(architectureSchema, JSON.parse(current.architecture)),
        revisions: [head, ...older],
      };
    }

    return {
      read(input?: unknown) {
        const id = v.parse(v.optional(projectIdSchema), input);
        return db.transaction(tx => readProject(tx, id));
      },
      list: () => db.select().from(projects).orderBy(asc(projects.id)).all(),
      create(input: unknown) {
        const name = v.parse(projectNameSchema, input);
        return db.transaction(tx => {
          const project = tx.insert(projects).values({ name }).returning({ id: projects.id }).get();
          insertInitialRevision(tx, project.id);
          return readProject(tx, project.id);
        }, { behavior: 'immediate' });
      },
      apply(input: unknown): ApplyResult {
        const proposal = v.parse(proposalSchema, input);
        return db.transaction((tx) => {
          const project = readProject(tx, proposal.projectId);
          const current = project.revisions[0];
          if (current.id !== proposal.baseRevision) return { status: 'stale', project };
          if (project.architecture.frontend.wafEnabled) return { status: 'already-enabled', project };
          const architecture = {
            ...project.architecture,
            frontend: { ...project.architecture.frontend, wafEnabled: true },
          };
          tx.insert(revisions).values({
            projectId: project.id,
            parentId: current.id,
            architecture: JSON.stringify(architecture),
            createdAt: new Date().toISOString(),
            description: 'CloudFront に AWS WAF を追加',
          }).run();
          return { status: 'applied', project: readProject(tx, project.id) };
        }, { behavior: 'immediate' });
      },
      saveFormGeneration(revisionId: number, source: string) {
        db.insert(formGenerations).values({
          revisionId, source, createdAt: new Date().toISOString(),
        }).run();
      },
      listFormGenerations(input: unknown) {
        const id = v.parse(projectIdSchema, input);
        return db.select({
          id: formGenerations.id,
          revisionId: formGenerations.revisionId,
          source: formGenerations.source,
          createdAt: formGenerations.createdAt,
        }).from(formGenerations)
          .innerJoin(revisions, eq(formGenerations.revisionId, revisions.id))
          .where(eq(revisions.projectId, id))
          .orderBy(desc(formGenerations.id))
          .all();
      },
      saveConversationTurn(revisionId: number, question: string, answer: string) {
        return db.insert(conversationTurns).values({
          revisionId, question, answer, createdAt: new Date().toISOString(),
        }).returning().get();
      },
      listConversation(input: unknown, recentLimit?: number) {
        const id = v.parse(projectIdSchema, input);
        const query = db.select({
          id: conversationTurns.id,
          revisionId: conversationTurns.revisionId,
          question: conversationTurns.question,
          answer: conversationTurns.answer,
          createdAt: conversationTurns.createdAt,
        }).from(conversationTurns)
          .innerJoin(revisions, eq(conversationTurns.revisionId, revisions.id))
          .where(eq(revisions.projectId, id));
        if (recentLimit === undefined) return query.orderBy(asc(conversationTurns.id)).all();
        return query.orderBy(desc(conversationTurns.id)).limit(recentLimit).all().reverse();
      },
      close: () => connection.close(),
    };
  } catch (error) {
    connection.close();
    throw error;
  }
}
