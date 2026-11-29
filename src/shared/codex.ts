import * as v from 'valibot';
import { projectIdSchema } from './project';

export const codexChannels = {
  generate: 'codex:generate-waf-form',
  cancel: 'codex:cancel-generation',
  preview: 'codex:generation-preview',
  history: 'codex:generation-history',
  ask: 'codex:ask-project',
  conversation: 'codex:conversation',
  conversationPreview: 'codex:conversation-preview',
  cancelConversation: 'codex:cancel-conversation',
} as const;

export type CodexFailure =
  | { status: 'cancelled' | 'login-required' | 'unavailable' }
  | { status: 'failed'; stage?: string; code?: number };

export type GenerationResult = { status: 'completed'; source: string } | CodexFailure;

export const maxQuestionLength = 2000;
export const conversationRequestSchema = v.strictObject({
  projectId: projectIdSchema,
  question: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(maxQuestionLength)),
});

export type ConversationRequest = v.InferOutput<typeof conversationRequestSchema>;

export type ConversationTurn = {
  id: number;
  revisionId: number;
  question: string;
  answer: string;
  createdAt: string;
};

export type ConversationResult = { status: 'completed'; turn: ConversationTurn } | CodexFailure;

export type FormGeneration = {
  id: number;
  revisionId: number;
  source: string;
  createdAt: string;
};

export interface CodexApi {
  generate(projectId: number): Promise<GenerationResult>;
  history(projectId: number): Promise<FormGeneration[]>;
  cancel(): Promise<void>;
  onPreview(listener: (source: string) => void): () => void;
  ask(request: ConversationRequest): Promise<ConversationResult>;
  conversation(projectId: number): Promise<ConversationTurn[]>;
  cancelConversation(): Promise<void>;
  onConversationPreview(listener: (source: string) => void): () => void;
}
