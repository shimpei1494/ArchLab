import { A2uiSurface, createComponentImplementation, type ReactCatalogComponent } from '@a2ui/react';
import { Catalog, MessageProcessor } from '@a2ui/web_core';
import { CommonSchemas } from '@a2ui/web_core/v1_0';
import { createContext, useContext, useEffect, useMemo } from 'react';
import * as v from 'valibot';
import { z } from 'zod';
import { InvalidDefinition, WafEstimate, WafForm, wafOperation } from './generative-widgets';

const enabledContext = createContext(false);
const estimate = createComponentImplementation(
  { name: 'WafEstimate', schema: z.object({}).strict() },
  function Estimate() { return <WafEstimate enabled={useContext(enabledContext)} />; },
);
const form = createComponentImplementation(
  { name: 'WafForm', schema: z.object({ submit: CommonSchemas.Action }).strict() },
  function Form({ props }) {
    return <WafForm enabled={useContext(enabledContext)} onSubmit={() => props.submit?.()} />;
  },
);
const catalog = new Catalog<ReactCatalogComponent>(
  'https://archlab.example/catalogs/waf-v1.json', '1.0', [estimate, form], [],
);

const estimateComponent = v.strictObject({ id: v.literal('root'), component: v.literal('WafEstimate') });
const formComponent = v.strictObject({
  id: v.literal('root'), component: v.literal('WafForm'),
  submit: v.strictObject({ event: v.strictObject({ name: v.literal(wafOperation) }) }),
});

function readSurface(isForm: boolean, definitions: unknown) {
  const surfaceId = isForm ? 'waf-form' : 'waf-estimate';
  const schema = v.tuple([
    v.strictObject({
      version: v.literal('1.0'),
      createSurface: v.strictObject({ surfaceId: v.literal(surfaceId), catalogId: v.literal(catalog.id) }),
    }),
    v.strictObject({
      version: v.literal('1.0'),
      updateComponents: v.strictObject({
        surfaceId: v.literal(surfaceId),
        components: v.tuple([isForm ? formComponent : estimateComponent]),
      }),
    }),
  ]);
  const result = v.safeParse(schema, definitions);
  if (!result.success) return undefined;

  const processor = new MessageProcessor([catalog]);
  processor.processMessages(result.output);
  return processor.model.surfacesMap.get(surfaceId);
}

function Surface({ isForm = false, invalid = false, onSubmit }: {
  isForm?: boolean; invalid?: boolean; onSubmit?: () => void;
}) {
  const surface = useMemo(() => {
    const surfaceId = isForm ? 'waf-form' : 'waf-estimate';
    try {
      return readSurface(isForm, [
        { version: '1.0', createSurface: { surfaceId, catalogId: catalog.id } },
        { version: '1.0', updateComponents: { surfaceId, components: [isForm
          ? { id: 'root', component: 'WafForm', submit: { event: { name: invalid ? 'unsupported' : wafOperation } } }
          : { id: 'root', component: 'WafEstimate' }] } },
      ]);
    } catch {
      return undefined;
    }
  }, [isForm, invalid]);

  useEffect(() => {
    if (!onSubmit) return;
    const subscription = surface?.onAction.subscribe(({ name, sourceComponentId, context }) => {
      if (name === wafOperation && sourceComponentId === 'root' && Object.keys(context).length === 0) onSubmit();
    });
    return () => subscription?.unsubscribe();
  }, [surface, onSubmit]);

  return surface ? <A2uiSurface surface={surface} /> : <InvalidDefinition form={isForm} />;
}

export function A2uiExperiment({ enabled, invalid, onSubmit }: {
  enabled: boolean; invalid: boolean; onSubmit: () => void;
}) {
  return (
    <enabledContext.Provider value={enabled}>
      <Surface />
      <Surface isForm invalid={invalid} onSubmit={onSubmit} />
    </enabledContext.Provider>
  );
}
