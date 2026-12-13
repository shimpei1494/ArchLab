import { choiceSchema, type ModelInfo, type ModelTrace, type Preferences } from './models';
import * as v from 'valibot';
import type { WorkspaceArchitecture } from './architecture';
import { contextVersionSchema, projectIdSchema, type WorkspaceUpdate } from './project';

export type CodexFailure =
  | { status: 'cancelled' | 'login-required' | 'unavailable' }
  | { status: 'failed'; stage?: string; code?: number };

export type GenerationResult = { status: 'completed'; source: string; trace?: ModelTrace } | CodexFailure;
export type ModelResult = { status: 'listed'; models: ModelInfo[] } | CodexFailure;

export const maxQuestionLength = 2000;
export const maxDesignQuestionLength = 8000;
export const conversationRequestSchema = v.pipe(v.strictObject({
  projectId: projectIdSchema,
  question: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(maxDesignQuestionLength)),
  choice: v.optional(choiceSchema),
  selection: v.optional(v.pipe(v.string(), v.maxLength(100))),
  analysisId: v.optional(v.string()),
  mode: v.optional(v.picklist(['explain', 'design'])),
  version: v.optional(v.pipe(v.string(), v.check(value => contextVersionSchema.safeParse(value).success))),
}), v.check(request => request.mode === 'design' || request.question.length <= maxQuestionLength));

export type ConversationRequest = v.InferOutput<typeof conversationRequestSchema>;

export type ConversationTurn = {
  id: number;
  revisionId: number;
  question: string;
  answer: string;
  createdAt: string;
  draftVersion: string | null;
  trace?: ModelTrace | null;
  analysisId?: string | null;
};

export type ArchitectureProposal = {
  id: string;
  version: string;
  architecture: WorkspaceArchitecture;
};
export type ConversationResult =
  | { status: 'completed'; turn: ConversationTurn; references?: { id: string; label: string }[]; proposal?: ArchitectureProposal }
  | { status: 'stale' }
  | CodexFailure;

export type FormGeneration = {
  id: number;
  revisionId: number;
  source: string;
  createdAt: string;
};

export interface CodexApi {
  models(): Promise<ModelResult>;
  preferences(): Promise<Preferences>;
  setPreferences(value: Preferences): Promise<void>;
  generate(projectId: number): Promise<GenerationResult>;
  history(projectId: number): Promise<FormGeneration[]>;
  cancel(): Promise<void>;
  onPreview(listener: (source: string) => void): () => void;
  ask(request: ConversationRequest): Promise<ConversationResult>;
  conversation(projectId: number): Promise<ConversationTurn[]>;
  cancelConversation(): Promise<void>;
  onConversationPreview(listener: (source: string) => void): () => void;
  acceptArchitecture(projectId: number, id: string): Promise<WorkspaceUpdate>;
}
