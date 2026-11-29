export const codexChannels = {
  generate: 'codex:generate-waf-form',
  cancel: 'codex:cancel-generation',
  preview: 'codex:generation-preview',
  history: 'codex:generation-history',
} as const;

export type GenerationResult =
  | { status: 'completed'; source: string }
  | { status: 'cancelled' | 'login-required' | 'unavailable' }
  | { status: 'failed'; stage?: string; code?: number };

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
}
