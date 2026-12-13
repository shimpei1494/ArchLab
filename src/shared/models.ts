import * as v from 'valibot';

const name = v.pipe(v.string(), v.minLength(1), v.maxLength(160));
export const choiceSchema = v.strictObject({ model: name, effort: v.optional(name) });
export const preferencesSchema = v.strictObject({
  default: v.optional(choiceSchema),
  explain: v.optional(choiceSchema),
  design: v.optional(choiceSchema),
  analysis: v.optional(choiceSchema),
  form: v.optional(choiceSchema),
});

export type Choice = v.InferOutput<typeof choiceSchema>;
export type Preferences = v.InferOutput<typeof preferencesSchema>;
export type Purpose = Exclude<keyof Preferences, 'default'>;
export type ModelInfo = { model: string; displayName: string; efforts: string[]; isDefault: boolean };
export type ModelTrace = { requested?: Choice; actual?: string };

export function resolveChoice(preferences: Preferences, purpose: Purpose, override?: Choice) {
  return override ?? preferences[purpose] ?? preferences.default;
}

export function supported(models: ModelInfo[], choice: Choice) {
  return models.some(m => m.model === choice.model && (!choice.effort || m.efforts.includes(choice.effort)));
}
