import { Alert, Badge, Button, Card, Group, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';

export const wafOperation = 'enable-waf';
const sample = { acl: 5, rule: 1, perMillionRequests: 0.6, monthlyRequests: 1_000_000 };
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function WafEstimate({ enabled }: { enabled: boolean }) {
  const proposed = sample.acl + sample.rule + sample.perMillionRequests * sample.monthlyRequests / 1_000_000;
  const current = enabled ? proposed : 0;

  return (
    <Card withBorder padding="lg">
      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={3}>AWS WAF の月額比較</Title>
          <Badge variant="light" color="gray">サンプル値</Badge>
        </Group>
        <SimpleGrid cols={3}>
          <div><Text size="sm" c="dimmed">現在</Text><Text fw={700}>{usd.format(current)}</Text></div>
          <div><Text size="sm" c="dimmed">有効化後</Text><Text fw={700}>{usd.format(proposed)}</Text></div>
          <div><Text size="sm" c="dimmed">月額差</Text><Text fw={700} data-testid="waf-delta">{usd.format(proposed - current)}</Text></div>
        </SimpleGrid>
        <Text size="sm" c="dimmed">比較対象は Web ACL 1 件、ルール 1 件、月間 100 万リクエストの処理料金です。</Text>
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
