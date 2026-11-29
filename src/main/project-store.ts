import { DatabaseSync } from 'node:sqlite';
import { desc } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import * as v from 'valibot';
import {
  architectureSchema,
  initialArchitecture,
  proposalSchema,
  type ApplyResult,
  type Project,
} from '../shared/project';
import { revisions } from './schema';

export function openProjectStore(path: string, migrationsFolder: string) {
  const connection = new DatabaseSync(path);
  try {
    connection.exec('PRAGMA busy_timeout = 5000');
    const db = drizzle({ client: connection });
    if (migrate(db, { migrationsFolder })) throw new Error('Failed to initialize ArchLab migrations');

    db.transaction((tx) => {
      if (!tx.select({ id: revisions.id }).from(revisions).limit(1).get()) {
        tx.insert(revisions).values({
          architecture: JSON.stringify(initialArchitecture),
          createdAt: new Date().toISOString(),
          description: '東京リージョンの初期構成を作成',
        }).run();
      }
    }, { behavior: 'immediate' });

    function readProject(query: Pick<typeof db, 'select'>): Project {
      const current = query.select().from(revisions).orderBy(desc(revisions.id)).limit(1).get();
      if (!current) throw new Error('Project has no revisions');
      const history = query.select({
        id: revisions.id,
        parentId: revisions.parentId,
        createdAt: revisions.createdAt,
        description: revisions.description,
      }).from(revisions).orderBy(desc(revisions.id)).all();
      const [head, ...older] = history;
      if (!head || head.id !== current.id) throw new Error('Inconsistent project history');
      return {
        name: '東京リージョンの基本構成',
        architecture: v.parse(architectureSchema, JSON.parse(current.architecture)),
        revisions: [head, ...older],
      };
    }

    return {
      read: () => db.transaction(readProject),
      apply(input: unknown): ApplyResult {
        const proposal = v.parse(proposalSchema, input);
        return db.transaction((tx) => {
          const project = readProject(tx);
          const current = project.revisions[0];
          if (current.id !== proposal.baseRevision) return { status: 'stale', project };
          if (project.architecture.frontend.wafEnabled) return { status: 'already-enabled', project };
          const architecture = {
            ...project.architecture,
            frontend: { ...project.architecture.frontend, wafEnabled: true },
          };
          tx.insert(revisions).values({
            parentId: current.id,
            architecture: JSON.stringify(architecture),
            createdAt: new Date().toISOString(),
            description: 'CloudFront に AWS WAF を追加',
          }).run();
          return { status: 'applied', project: readProject(tx) };
        }, { behavior: 'immediate' });
      },
      close: () => connection.close(),
    };
  } catch (error) {
    connection.close();
    throw error;
  }
}
