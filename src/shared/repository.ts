import { z } from 'zod';
import { graph, identifier, type WorkspaceArchitecture } from './architecture';
import type { ArchitectureProposal, CodexFailure } from './codex';
import type { Choice, ModelTrace } from './models';
import type { Project } from './project';

export const sourceMode = z.enum(['head', 'tracked', 'untracked']);
export type SourceMode = z.infer<typeof sourceMode>;
export const scanRequest = z.strictObject({
  projectId: z.int().positive(), mode: sourceMode,
  paths: z.array(z.string().max(1024)).min(1).max(50),
  depth: z.enum(['overview', 'detail']),
});
export type ScanRequest = z.infer<typeof scanRequest>;
export type Change = 'added' | 'modified' | 'related' | 'unavailable';
export type Inventory = {
  name: string; head: string; files: { path: string; excluded?: string; change?: Change }[];
  comparison?: { base: string; missing: string[]; historyUnavailable: boolean };
};
export type Excerpt = { path: string; text: string; hash: string; truncated: boolean };
export type Preview = {
  token: string; files: Excerpt[]; excluded: string[]; characters: number; head: string;
};

export const explanation = z.strictObject({
  answer: z.string().min(1).max(6000),
  references: z.array(identifier).max(6),
});

const fact = z.strictObject({
  target: identifier,
  setting: identifier.nullable(),
  layer: z.enum(['application', 'infra']),
  status: z.enum(['confirmed', 'inferred', 'unknown']),
  source: z.strictObject({
    path: z.string().max(1024), start: z.int().positive(), end: z.int().positive(),
  }).nullable(),
});
export const analysisReply = z.strictObject({
  summary: z.string().min(1).max(2000),
  architecture: graph,
  facts: z.array(fact).max(540),
});
export type Analysis = z.infer<typeof analysisReply> & {
  id: string; head: string; mode: SourceMode; depth: ScanRequest['depth'];
  files: { path: string; hash: string }[];
  createdAt: string; trace?: ModelTrace;
  comparison?: { previousId: string; changes: string[] };
};
export type RepositoryInfo = { name: string; analysis?: Analysis };

export interface RepositoryApi {
  open(projectId?: number): Promise<Project | null>;
  info(projectId: number): Promise<RepositoryInfo | null>;
  inventory(projectId: number, mode: SourceMode): Promise<Inventory>;
  preview(request: ScanRequest): Promise<Preview>;
  analyze(projectId: number, token: string, choice?: Choice): Promise<CodexFailure | {status: 'completed'; analysis: Analysis}>;
  cancel(): Promise<void>;
  evidence(projectId: number, analysisId: string, index: number): Promise<string | null>;
  propose(projectId: number, analysisId: string, version: string, replace: string[]): Promise<ArchitectureProposal>;
}

export function conflicts(base: WorkspaceArchitecture, analysis: Analysis) {
  const prior = new Map([...base.resources, ...base.connections].map(item => [item.id, item]));
  return [...analysis.architecture.resources, ...analysis.architecture.connections].filter(item => {
    const match = prior.get(item.id);
    return match && JSON.stringify(match) !== JSON.stringify(item);
  });
}
