export const projectChannels = {
  read: 'project:read',
  list: 'project:list',
  create: 'project:create',
  apply: 'project:apply',
  updateDraft: 'project:update-draft',
  saveDraft: 'project:save-draft',
  exportDrawio: 'project:export-drawio',
  readIcons: 'project:read-icons',
  importIcons: 'project:import-icons',
} as const;

export const codexChannels = {
  generate: 'codex:generate-waf-form',
  cancel: 'codex:cancel-generation',
  preview: 'codex:generation-preview',
  history: 'codex:generation-history',
  ask: 'codex:ask-project',
  conversation: 'codex:conversation',
  conversationPreview: 'codex:conversation-preview',
  cancelConversation: 'codex:cancel-conversation',
  acceptArchitecture: 'codex:accept-architecture',
} as const;
