export const projectChannels = {
  read: 'project:read',
  list: 'project:list',
  create: 'project:create',
  apply: 'project:apply',
  updateDraft: 'project:update-draft',
  listDesigns: 'project:list-designs',
  saveDesign: 'project:save-design',
  restoreDesign: 'project:restore-design',
  saveDraft: 'project:save-draft',
  exportDrawio: 'project:export-drawio',
  readIcons: 'project:read-icons',
  importIcons: 'project:import-icons',
} as const;

export const codexChannels = {
  models: 'codex:models',
  preferences: 'codex:preferences',
  setPreferences: 'codex:set-preferences',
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

export const repositoryChannels = {
  open: 'repository:open',
  info: 'repository:info',
  inventory: 'repository:inventory',
  preview: 'repository:preview',
  analyze: 'repository:analyze',
  cancel: 'repository:cancel',
  propose: 'repository:propose',
  evidence: 'repository:evidence',
} as const;
