import { Checkbox, Group, SegmentedControl, Stack, Text, Title } from '@mantine/core';
import { lazy, Suspense, useState } from 'react';
import * as v from 'valibot';
import { InvalidDefinition, WafEstimate, WafForm, wafOperation } from './generative-widgets';

const A2uiExperiment = lazy(async () => {
  const { A2uiExperiment } = await import('./a2ui-experiment');
  return { default: A2uiExperiment };
});

const estimateSchema = v.strictObject({ version: v.literal(1), widget: v.literal('waf-estimate') });
const formSchema = v.strictObject({
  version: v.literal(1), widget: v.literal('waf-form'), operation: v.literal(wafOperation),
});
type Props = { enabled: boolean; invalid: boolean; onSubmit: () => void };

function DeclarativeExperiment({ enabled, invalid, onSubmit }: Props) {
  const estimate = v.safeParse(estimateSchema, { version: 1, widget: 'waf-estimate' });
  const form = v.safeParse(formSchema, {
    version: 1, widget: 'waf-form', operation: invalid ? 'unsupported' : wafOperation,
  });
  return (
    <>
      {estimate.success ? <WafEstimate enabled={enabled} /> : <InvalidDefinition />}
      {form.success ? <WafForm enabled={enabled} onSubmit={onSubmit} /> : <InvalidDefinition form />}
    </>
  );
}

export function GenerativeUi({ enabled, onSubmit }: Omit<Props, 'invalid'>) {
  const [mode, setMode] = useState('declarative');
  const [invalid, setInvalid] = useState(false);
  return (
    <Stack gap="md" component="section" aria-labelledby="generative-heading">
      <Group justify="space-between">
        <Title id="generative-heading" order={2}>料金比較と設定</Title>
        <SegmentedControl aria-label="UI 方式" value={mode} onChange={setMode}
          data={[{ label: '独自スキーマ', value: 'declarative' }, { label: 'A2UI', value: 'a2ui' }]} />
      </Group>
      <Checkbox label="無効なフォーム定義を試す" checked={invalid}
        onChange={event => setInvalid(event.currentTarget.checked)} />
      {mode === 'a2ui'
        ? <Suspense fallback={<Text role="status">A2UI を読み込み中…</Text>}>
            <A2uiExperiment enabled={enabled} invalid={invalid} onSubmit={onSubmit} />
          </Suspense>
        : <DeclarativeExperiment enabled={enabled} invalid={invalid} onSubmit={onSubmit} />}
    </Stack>
  );
}
