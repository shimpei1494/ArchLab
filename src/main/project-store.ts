import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { and, asc, desc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import * as v from 'valibot';
import { createWorkspace, workspaceArchitectureSchema } from '../shared/architecture';
import {
  asWorkspace, restoreDesignSchema, saveDesignSchema, type Design,
  architectureSchema,
  initialArchitecture,
  projectIdSchema,
  projectNameSchema,
  projectContext,
  proposalSchema,
  updateDraftSchema,
  workspaceContextSchema,
  type ApplyResult,
  type Project,
  type WorkspaceUpdate,
} from '../shared/project';
import type { ModelTrace } from '../shared/models';
import type { Analysis } from '../shared/repository';
import { designs, analyses, repositories, architectureDrafts, conversationTurns, formGenerations, projects, revisions } from './schema';

export function openProjectStore(path: string, migrationsFolder: string) {
  const connection = new DatabaseSync(path);
  try {
    connection.exec('PRAGMA busy_timeout = 5000');
    const db = drizzle({ client: connection });
    if (migrate(db, { migrationsFolder })) throw new Error('Failed to initialize ArchLab migrations');

    function insertInitialRevision(query: Pick<typeof db, 'insert'>, projectId: number, empty = false) {
      query.insert(revisions).values({
        projectId,
        architecture: JSON.stringify(empty ? createWorkspace() : initialArchitecture),
        createdAt: new Date().toISOString(),
        description: empty ? '空の構成を作成' : '東京リージョンの初期構成を作成',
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
      const raw: unknown = JSON.parse(current.architecture);
      const legacy = v.safeParse(architectureSchema, raw);
      const draft = query.select().from(architectureDrafts).where(eq(architectureDrafts.projectId, project.id)).get();
      if (draft && draft.baseRevisionId !== current.id) throw new Error('Draft belongs to a different revision');
      return {
        id: project.id,
        name: project.name,
        architecture: legacy.success ? legacy.output : workspaceArchitectureSchema.parse(raw),
        draft: draft ? { version: draft.version, architecture: workspaceArchitectureSchema.parse(JSON.parse(draft.architecture)) } : null,
        revisions: [head, ...older],
      };
    }

    type Writer = Pick<typeof db, 'insert' | 'select'>;
    function snapshot(tx: Writer, project: Project, name: string) {
      const { architecture, version } = projectContext(project);
      tx.insert(designs).values({
        projectId: project.id, name, version, createdAt: new Date().toISOString(),
        architecture: JSON.stringify(workspaceArchitectureSchema.parse(asWorkspace(architecture))),
      }).run();
    }

    function writeDraft(tx: Writer, project: Project, architecture: Design['architecture']): WorkspaceUpdate {
      const value = {
        projectId: project.id, baseRevisionId: project.revisions[0].id,
        version: `draft-${randomUUID()}`, architecture: JSON.stringify(architecture),
      };
      tx.insert(architectureDrafts).values(value)
        .onConflictDoUpdate({ target: architectureDrafts.projectId, set: value }).run();
      return { status: 'updated', project: readProject(tx, project.id) };
    }

    return {
      listDesigns(input: unknown): Design[] {
        const id = v.parse(projectIdSchema, input);
        return db.select().from(designs).where(eq(designs.projectId, id)).orderBy(desc(designs.id)).all()
          .map(({ id, name, version, architecture, createdAt }) => ({
            id, name, version, createdAt, architecture: workspaceArchitectureSchema.parse(JSON.parse(architecture)),
          }));
      },
      saveDesign(input: unknown): WorkspaceUpdate {
        const { projectId, version, name } = saveDesignSchema.parse(input);
        return db.transaction(tx => {
          const project = readProject(tx, projectId);
          if (projectContext(project).version !== version) return { status: 'stale', project };
          snapshot(tx, project, name);
          return { status: 'updated', project };
        }, { behavior: 'immediate' });
      },
      restoreDesign(input: unknown): WorkspaceUpdate {
        const { projectId, version, designId } = restoreDesignSchema.parse(input);
        return db.transaction(tx => {
          const project = readProject(tx, projectId);
          if (projectContext(project).version !== version) return { status: 'stale', project };
          const design = tx.select().from(designs)
            .where(and(eq(designs.projectId, projectId), eq(designs.id, designId))).get();
          if (!design) throw new Error('Unknown design');
          const architecture = workspaceArchitectureSchema.parse(JSON.parse(design.architecture));
          if (project.draft) snapshot(tx, project, '案 #' + design.id + ' 反映前の下書き');
          return writeDraft(tx, project, architecture);
        }, { behavior: 'immediate' });
      },
      read(input?: unknown) {
        const id = v.parse(v.optional(projectIdSchema), input);
        return db.transaction(tx => readProject(tx, id));
      },
      list: () => db.select().from(projects).orderBy(asc(projects.id)).all(),
      create(input: unknown, empty: unknown = false) {
        const name = v.parse(projectNameSchema, input);
        const blank = v.parse(v.boolean(), empty);
        return db.transaction(tx => {
          const project = tx.insert(projects).values({ name }).returning({ id: projects.id }).get();
          insertInitialRevision(tx, project.id, blank);
          return readProject(tx, project.id);
        }, { behavior: 'immediate' });
      },
      updateDraft(input: unknown): WorkspaceUpdate {
        const { projectId, version, architecture } = updateDraftSchema.parse(input);
        return db.transaction(tx => {
          const project = readProject(tx, projectId);
          if (projectContext(project).version !== version) return { status: 'stale', project };
          return writeDraft(tx, project, architecture);
        }, { behavior: 'immediate' });
      },
      saveDraft(input: unknown): WorkspaceUpdate {
        const { projectId, version } = workspaceContextSchema.parse(input);
        return db.transaction(tx => {
          const project = readProject(tx, projectId);
          if (!project.draft || project.draft.version !== version) return { status: 'stale', project };
          tx.insert(revisions).values({
            projectId,
            parentId: project.revisions[0].id,
            architecture: JSON.stringify(project.draft.architecture),
            createdAt: new Date().toISOString(),
            description: '構成キャンバスの下書きを保存',
          }).run();
          tx.delete(architectureDrafts).where(eq(architectureDrafts.projectId, projectId)).run();
          return { status: 'updated', project: readProject(tx, projectId) };
        }, { behavior: 'immediate' });
      },
      apply(input: unknown): ApplyResult {
        const proposal = v.parse(proposalSchema, input);
        return db.transaction((tx) => {
          const project = readProject(tx, proposal.projectId);
          const current = project.revisions[0];
          if (current.id !== proposal.baseRevision || project.draft || project.architecture.schemaVersion !== 1) {
            return { status: 'stale', project };
          }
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
      saveConversationTurn(revisionId: number, question: string, answer: string, draftVersion: string | null = null,
        trace?: ModelTrace, analysisId?: string) {
        return db.insert(conversationTurns).values({
          revisionId, question, answer, draftVersion, trace, analysisId, createdAt: new Date().toISOString(),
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
          draftVersion: conversationTurns.draftVersion,
          trace: conversationTurns.trace,
          analysisId: conversationTurns.analysisId,
        }).from(conversationTurns)
          .innerJoin(revisions, eq(conversationTurns.revisionId, revisions.id))
          .where(eq(revisions.projectId, id));
        if (recentLimit === undefined) return query.orderBy(asc(conversationTurns.id)).all();
        return query.orderBy(desc(conversationTurns.id)).limit(recentLimit).all().reverse();
      },
      repository(projectId: number) {
        return db.select().from(repositories).where(eq(repositories.projectId, projectId)).get()?.root;
      },
      linkRepository(projectId: number, root: string) {
        db.insert(repositories).values({ projectId, root }).run();
      },
      latestAnalysis(projectId: number) {
        return db.select().from(analyses).where(eq(analyses.projectId, projectId))
          .orderBy(desc(analyses.id)).limit(1).get()?.data;
      },
      saveAnalysis(projectId: number, data: Analysis) {
        db.insert(analyses).values({ projectId, data }).run();
      },
      close: () => connection.close(),
    };
  } catch (error) {
    connection.close();
    throw error;
  }
}
