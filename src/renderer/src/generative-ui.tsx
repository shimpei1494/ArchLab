import { Alert, Button, Checkbox, Group, Stack, Text, Title } from '@mantine/core';
import { createParser } from '@openuidev/lang-core';
import { createLibrary, defineComponent, Renderer, useIsStreaming } from '@openuidev/react-lang';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import { InvalidDefinition, WafEstimate, WafForm, wafOperation } from './generative-widgets';

type WafContext = { enabled: boolean; onSubmit: () => void };
const wafContext = createContext<WafContext | null>(null);
const estimateProps = z.strictObject({});
const formProps = z.strictObject({ operation: z.literal(wafOperation) });

const estimate = defineComponent({
  name: 'WafEstimate',
  description: 'Shows the monthly WAF estimate for the current project.',
  props: estimateProps,
  component: function Estimate() {
    const project = useContext(wafContext);
    return project && <WafEstimate enabled={project.enabled} />;
  },
});

const form = defineComponent({
  name: 'WafForm',
  description: 'Lets the user request approval to enable WAF on CloudFront.',
  props: formProps,
  component: function Form({ props }) {
    const project = useContext(wafContext);
    const streaming = useIsStreaming();
    if (!project || props.operation !== wafOperation) return null;
    return <WafForm enabled={project.enabled} onSubmit={project.onSubmit} readOnly={streaming} />;
  },
});

const estimateLibrary = createLibrary({ components: [estimate], root: 'WafEstimate' });
const formLibrary = createLibrary({ components: [form], root: 'WafForm' });
const estimateParser = createParser(estimateLibrary.toJSONSchema());
const formParser = createParser(formLibrary.toJSONSchema());

function OpenUiWidget({ source, isForm = false, streaming = false }: { source: string; isForm?: boolean; streaming?: boolean }) {
  const valid = useMemo(() => {
    const { root, meta, rootExpression, stateDeclarations, queryStatements, mutationStatements } =
      (isForm ? formParser : estimateParser).parse(source);
    if (!root || root.partial || rootExpression || meta.incomplete || meta.errors.length
      || meta.unresolved.length || meta.statementCount !== 1 || Object.keys(stateDeclarations).length
      || queryStatements.length || mutationStatements.length) return false;
    return isForm
      ? root.typeName === 'WafForm' && formProps.safeParse(root.props).success
      : root.typeName === 'WafEstimate' && estimateProps.safeParse(root.props).success;
  }, [isForm, source]);

  if (!valid) return streaming ? null : <InvalidDefinition form={isForm} />;
  const library = isForm ? formLibrary : estimateLibrary;
  return <Renderer key={source} response={source} library={library} isStreaming={streaming} publishObservability={false} />;
}

const sampleForm = 'root = WafForm("enable-waf")';

export function GenerativeUi({ projectId, enabled, onSubmit }: WafContext & { projectId: number }) {
  const [invalid, setInvalid] = useState(false);
  const [source, setSource] = useState(sampleForm);
  const [preview, setPreview] = useState('');
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = window.codex.onPreview(setPreview);
    return () => {
      unsubscribe();
      void window.codex.cancel().catch(() => {});
    };
  }, []);

  async function generate() {
    setGenerating(true);
    setPreview('');
    setNotice(null);
    setInvalid(false);
    try {
      const result = await window.codex.generate(projectId);
      if (result.status === 'completed') {
        setSource(result.source);
        setNotice('Codex からフォーム定義を受信しました。');
      } else if (result.status === 'login-required') setNotice('先にターミナルで npm run probe:codex -- login を実行してください。');
      else if (result.status === 'unavailable') setNotice('Codex CLI が見つかりません。未インストールの場合は npm install -g @openai/codex を実行してください。インストール済みの場合は PATH または ARCHLAB_CODEX_BIN を確認し、同じターミナルからアプリを起動してください。');
      else if (result.status === 'cancelled') setNotice('生成を停止しました。');
      else if (result.status === 'failed') {
        const detail = [result.stage, result.code].filter(value => value !== undefined).join(' / ');
        setNotice(detail
          ? `Codex でフォームを生成できませんでした（${detail}）。`
          : 'Codex でフォームを生成できませんでした。');
      }
    } catch {
      setNotice('Codex でフォームを生成できませんでした。');
    } finally {
      setGenerating(false);
    }
  }

  return (
    <Stack gap="md" component="section" aria-labelledby="generative-heading">
      <Group justify="space-between">
        <Title id="generative-heading" order={2}>料金比較と設定</Title>
        {generating
          ? <Button variant="default" onClick={() => void window.codex.cancel().catch(() => {})}>生成を停止</Button>
          : <Button variant="light" onClick={() => void generate()}>Codex でフォームを生成</Button>}
      </Group>
      {generating && <Text role="status">Codex でフォームを生成中…</Text>}
      {notice && <Alert role="status">{notice}</Alert>}
      <Checkbox label="無効なフォーム定義を試す" checked={invalid} disabled={generating}
        onChange={event => setInvalid(event.currentTarget.checked)} />
      <wafContext.Provider value={{ enabled, onSubmit }}>
        <OpenUiWidget source="root = WafEstimate()" />
        <OpenUiWidget isForm streaming={generating} source={generating ? preview
          : invalid ? 'root = WafForm("unsupported")' : source} />
      </wafContext.Provider>
    </Stack>
  );
}
