export const codexChannels = {
  generate: 'codex:generate-waf-form',
  cancel: 'codex:cancel-generation',
  preview: 'codex:generation-preview',
} as const;

export type GenerationResult =
  | { status: 'completed'; source: string }
  | { status: 'cancelled' | 'login-required' | 'unavailable' }
  | { status: 'failed'; stage?: string; code?: number };

export interface CodexApi {
  generate(): Promise<GenerationResult>;
  cancel(): Promise<void>;
  onPreview(listener: (source: string) => void): () => void;
}
