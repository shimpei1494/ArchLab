import * as v from 'valibot';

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

export type Architecture = v.InferOutput<typeof architectureSchema>;

export const initialArchitecture: Architecture = {
  schemaVersion: 1,
  region: 'ap-northeast-1',
  frontend: { framework: 'React', storage: 'S3', delivery: 'CloudFront', wafEnabled: false },
  backend: { framework: 'FastAPI', compute: 'EC2', instances: 1, multiAz: false },
  database: { service: 'DynamoDB', capacity: 'on-demand' },
};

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
  revisions: [Revision, ...Revision[]];
};

export type ApplyResult = { status: 'applied' | 'stale' | 'already-enabled'; project: Project };

export const projectChannels = {
  read: 'project:read',
  list: 'project:list',
  create: 'project:create',
  apply: 'project:apply',
} as const;

export interface ProjectApi {
  read(id?: number): Promise<Project>;
  list(): Promise<ProjectSummary[]>;
  create(name: string): Promise<Project>;
  apply(proposal: Proposal): Promise<ApplyResult>;
}
