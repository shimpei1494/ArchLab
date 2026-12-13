import * as v from 'valibot';
import { z } from 'zod';
import { createWorkspace, workspaceArchitectureSchema, type ResourceIcons, type WorkspaceArchitecture } from './architecture';

export const projectIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
export const architectureSchema = v.strictObject({
  schemaVersion: v.literal(1),
  region: v.literal('ap-northeast-1'),
  frontend: v.strictObject({
    framework: v.literal('React'),
    storage: v.literal('S3'),
    delivery: v.literal('CloudFront'),
    wafEnabled: v.boolean(),
  }),
  backend: v.strictObject({
    framework: v.literal('FastAPI'),
    compute: v.literal('EC2'),
    instances: v.literal(1),
    multiAz: v.literal(false),
  }),
  database: v.strictObject({ service: v.literal('DynamoDB'), capacity: v.literal('on-demand') }),
});

export type LegacyArchitecture = v.InferOutput<typeof architectureSchema>;
export type Architecture = LegacyArchitecture | WorkspaceArchitecture;

export const initialArchitecture: LegacyArchitecture = {
  schemaVersion: 1,
  region: 'ap-northeast-1',
  frontend: { framework: 'React', storage: 'S3', delivery: 'CloudFront', wafEnabled: false },
  backend: { framework: 'FastAPI', compute: 'EC2', instances: 1, multiAz: false },
  database: { service: 'DynamoDB', capacity: 'on-demand' },
};

export function asWorkspace(architecture: Architecture): WorkspaceArchitecture {
  if (architecture.schemaVersion === 2) return architecture;
  const result = createWorkspace(architecture.region);
  result.resources = [
    { id: 'browser', kind: 'external', name: 'React', purpose: 'ブラウザ', parentId: null, settings: [] },
    { id: 'cloudfront', kind: 'cloudfront', name: 'CloudFront', purpose: '静的コンテンツ配信', parentId: null, settings: [] },
    { id: 's3', kind: 's3', name: 'S3', purpose: '静的コンテンツ', parentId: null, settings: [] },
    { id: 'ec2', kind: 'ec2', name: 'EC2', purpose: 'API サーバー', parentId: null, settings: [
      { key: 'framework', value: architecture.backend.framework },
      { key: 'instances', value: String(architecture.backend.instances) },
    ] },
    { id: 'dynamodb', kind: 'dynamodb', name: 'DynamoDB', purpose: 'データベース', parentId: null,
      settings: [{ key: 'capacity', value: architecture.database.capacity }] },
  ];
  result.connections = [
    { id: 'static', source: 'browser', target: 'cloudfront', label: '静的配信', kind: 'dependency' },
    { id: 'origin', source: 'cloudfront', target: 's3', label: 'オリジン', kind: 'dependency' },
    { id: 'api', source: 'browser', target: 'ec2', label: 'API', kind: 'dependency' },
    { id: 'database', source: 'ec2', target: 'dynamodb', label: 'データ操作', kind: 'dependency' },
  ];
  if (architecture.frontend.wafEnabled) {
    result.resources.push({ id: 'waf', kind: 'waf', name: 'AWS WAF', purpose: 'Web ACL', parentId: null,
      settings: [{ key: 'scope', value: 'CloudFront' }] });
    result.connections.push({ id: 'waf-association', source: 'waf', target: 'cloudfront', label: '関連付け', kind: 'association' });
  }
  return result;
}

export const proposalSchema = v.strictObject({
  projectId: projectIdSchema,
  baseRevision: projectIdSchema,
  operation: v.strictObject({ type: v.literal('enable-waf') }),
});

export type Proposal = v.InferOutput<typeof proposalSchema>;

export type Revision = {
  id: number;
  parentId: number | null;
  createdAt: string;
  description: string;
};

export const projectNameSchema = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(80));

export type ProjectSummary = { id: number; name: string };

export type Project = ProjectSummary & {
  architecture: Architecture;
  draft: { version: string; architecture: WorkspaceArchitecture } | null;
  revisions: [Revision, ...Revision[]];
};

export function projectContext(project: Project) {
  return {
    revisionId: project.revisions[0].id,
    version: project.draft?.version ?? `revision-${project.revisions[0].id}`,
    architecture: project.draft?.architecture ?? project.architecture,
  };
}

export const contextVersionSchema = z.string().regex(/^(?:revision-[1-9]\d*|draft-[a-f0-9-]{36})$/);
export const workspaceContextSchema = z.strictObject({
  projectId: z.number().int().positive(),
  version: contextVersionSchema,
});
export const updateDraftSchema = workspaceContextSchema.extend({ architecture: workspaceArchitectureSchema });
export type WorkspaceContext = z.infer<typeof workspaceContextSchema>;
export type UpdateDraft = z.infer<typeof updateDraftSchema>;
export type WorkspaceUpdate = { status: 'updated' | 'stale'; project: Project };

export type ApplyResult = { status: 'applied' | 'stale' | 'already-enabled'; project: Project };

export const saveDesignSchema = workspaceContextSchema.extend({ name: z.string().trim().min(1).max(80) });
export const restoreDesignSchema = workspaceContextSchema.extend({ designId: z.int().positive() });
export type Design = { id: number; name: string; version: string; createdAt: string; architecture: WorkspaceArchitecture };

export interface ProjectApi {
  listDesigns(projectId: number): Promise<Design[]>;
  saveDesign(input: z.infer<typeof saveDesignSchema>): Promise<WorkspaceUpdate>;
  restoreDesign(input: z.infer<typeof restoreDesignSchema>): Promise<WorkspaceUpdate>;
  read(id?: number): Promise<Project>;
  list(): Promise<ProjectSummary[]>;
  create(name: string, empty?: boolean): Promise<Project>;
  apply(proposal: Proposal): Promise<ApplyResult>;
  updateDraft(update: UpdateDraft): Promise<WorkspaceUpdate>;
  saveDraft(context: WorkspaceContext): Promise<WorkspaceUpdate>;
  exportDrawio(context: WorkspaceContext): Promise<'saved' | 'cancelled' | 'stale'>;
  readIcons(): Promise<ResourceIcons>;
  importIcons(): Promise<{ status: 'imported'; icons: ResourceIcons } | { status: 'missing' | 'cancelled' }>;
}
