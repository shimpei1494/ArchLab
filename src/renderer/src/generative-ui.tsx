import { Checkbox, Stack, Title } from '@mantine/core';
import { createParser } from '@openuidev/lang-core';
import { createLibrary, defineComponent, Renderer, useIsStreaming } from '@openuidev/react-lang';
import { createContext, useContext, useMemo, useState } from 'react';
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
    if (!project || streaming || props.operation !== wafOperation) return null;
    return <WafForm enabled={project.enabled} onSubmit={project.onSubmit} />;
  },
});

const estimateLibrary = createLibrary({ components: [estimate], root: 'WafEstimate' });
const formLibrary = createLibrary({ components: [form], root: 'WafForm' });
const estimateParser = createParser(estimateLibrary.toJSONSchema());
const formParser = createParser(formLibrary.toJSONSchema());

function OpenUiWidget({ source, isForm = false }: { source: string; isForm?: boolean }) {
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

  if (!valid) return <InvalidDefinition form={isForm} />;
  const library = isForm ? formLibrary : estimateLibrary;
  return <Renderer key={source} response={source} library={library} publishObservability={false} />;
}

export function GenerativeUi({ enabled, onSubmit }: WafContext) {
  const [invalid, setInvalid] = useState(false);
  return (
    <Stack gap="md" component="section" aria-labelledby="generative-heading">
      <Title id="generative-heading" order={2}>料金比較と設定</Title>
      <Checkbox label="無効なフォーム定義を試す" checked={invalid}
        onChange={event => setInvalid(event.currentTarget.checked)} />
      <wafContext.Provider value={{ enabled, onSubmit }}>
        <OpenUiWidget source="root = WafEstimate()" />
        <OpenUiWidget isForm source={invalid ? 'root = WafForm("unsupported")' : 'root = WafForm("enable-waf")'} />
      </wafContext.Provider>
    </Stack>
  );
}
