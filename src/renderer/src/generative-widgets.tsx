import { Alert, Badge, Button, Card, Group, NumberInput, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { estimateWaf, wafEstimateSample } from '../../shared/waf-estimate';

export const wafOperation = 'enable-waf';
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function WafEstimate({ enabled }: { enabled: boolean }) {
  const [monthlyRequests, setMonthlyRequests] = useState<number | string>(wafEstimateSample.defaultMonthlyRequests);
  const estimate = estimateWaf(enabled, monthlyRequests);

  return (
    <Card withBorder padding="lg">
      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={3}>AWS WAF の月額比較</Title>
          <Badge variant="light" color="gray">サンプル値</Badge>
        </Group>
        <NumberInput label="月間リクエスト数" value={monthlyRequests} onChange={setMonthlyRequests}
          min={0} max={wafEstimateSample.maxMonthlyRequests} allowNegative={false} allowDecimal={false}
          thousandSeparator="," hideControls maw={280} />
        {estimate ? (
          <SimpleGrid cols={3}>
            <div><Text size="sm" c="dimmed">現在</Text><Text fw={700}>{usd.format(estimate.currentCents / 100)}</Text></div>
            <div><Text size="sm" c="dimmed">有効化後</Text><Text fw={700}>{usd.format(estimate.proposedCents / 100)}</Text></div>
            <div><Text size="sm" c="dimmed">月額差</Text><Text fw={700} data-testid="waf-delta">{usd.format(estimate.deltaCents / 100)}</Text></div>
          </SimpleGrid>
        ) : <Text size="sm" c="red" role="status">リクエスト数は 0〜10 億の整数で入力してください。</Text>}
        <Text size="sm" c="dimmed">
          試算単価は Web ACL 1 件 {usd.format(wafEstimateSample.webAclCents / 100)}、ルール 1 件 {usd.format(wafEstimateSample.ruleCents / 100)}、
          100 万リクエストあたり {usd.format(wafEstimateSample.perMillionRequestsCents / 100)} です。
        </Text>
      </Stack>
    </Card>
  );
}

export function WafForm({ enabled, onSubmit, readOnly = false }: { enabled: boolean; onSubmit: () => void; readOnly?: boolean }) {
  const [activate, setActivate] = useState(false);
  return (
    <Card className="proposal-card" padding="lg" withBorder>
      <form onSubmit={event => {
        event.preventDefault();
        if (activate && !enabled && !readOnly) onSubmit();
      }}>
        <Stack gap="sm">
          <Title order={3}>WAF 設定</Title>
          <label>
            <input type="checkbox" checked={enabled || activate} disabled={enabled || readOnly}
              onChange={event => setActivate(event.currentTarget.checked)} />
            {' '}CloudFront の AWS WAF を有効にする
          </label>
          <Button type="submit" disabled={enabled || readOnly || !activate} style={{ alignSelf: 'start' }}>
            {enabled ? '適用済み' : '変更内容を確認'}
          </Button>
        </Stack>
      </form>
    </Card>
  );
}

export function InvalidDefinition({ form = false }: { form?: boolean }) {
  return <Alert color="red" role="alert">{form ? '設定フォーム' : '料金カード'}の定義を読み込めませんでした。</Alert>;
}
