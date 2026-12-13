import { Alert, Card, Group, NumberInput, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { estimateNat, maxGB, rateDate, rates, routesFor, type EgressPlan } from '../../shared/egress';

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 3,
});
export const usd = (millis: number) => dollars.format(millis / 1000);
type Input = number | string;

function Quantity({ label, unit, value, change }: {
  label: string; unit: 'GB' | '時間'; value: Input; change: (value: Input) => void;
}) {
  const hours = unit === '時間';
  const min = hours ? 1 : 0;
  const max = hours ? 744 : maxGB;
  const invalid = typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max;
  const sliderMax = hours ? max : Math.max(5000, invalid ? 0 : value);
  return <div>
    <NumberInput label={label} value={value} onChange={change} min={min} max={max}
      clampBehavior="none" rightSection={<Text size="xs">{unit}</Text>}
      rightSectionWidth={52} error={invalid ? min + '〜' + max.toLocaleString() + ' の整数を入力してください。' : undefined} />
    <input type="range" min={min} max={sliderMax} step={1} aria-label={label + 'を調整'}
      value={invalid ? min : value} onChange={e => change(e.target.valueAsNumber)} />
  </div>;
}

export function useNatCost(region: string, plan: EgressPlan, internet?: string) {
  const [hours, setHours] = useState<Input>(730);
  const [dbGB, setDbGB] = useState<Input>(1000);
  const [externalGB, setExternalGB] = useState<Input>(100);
  const result = estimateNat(region, {
    hours: typeof hours === 'number' ? hours : NaN,
    dynamodb: typeof dbGB === 'number' ? dbGB : NaN,
    internet: !internet ? 0 : typeof externalGB === 'number' ? externalGB : NaN,
  }, plan, !!internet);
  return { hours, setHours, dbGB, setDbGB, externalGB, setExternalGB, result };
}

type Cost = ReturnType<typeof useNatCost>;

function savingText(value: number | null) {
  return value === null ? '削減額は比較対象外' : value === 0 ? '案 A と同額' : '案 A より ' + usd(value) + ' 削減';
}

export function NatSummary({ result }: Pick<Cost, 'result'>) {
  if (result.status !== 'ok') return <Text size="sm" c="dimmed">
    {result.status === 'unsupported' ? 'リージョン単価が未登録です' : '使用量を確認してください'}
  </Text>;
  return <Group gap="xs" className="nat-summary">
    <Text size="xs">NAT 月額</Text>
    <Text fw={700} size="lg">{usd(result.subtotal)}</Text>
    <Text size="sm" fw={600} c={result.saving === null ? 'orange' : 'teal'}>
      {result.saving === null ? '経路なし・比較対象外' : savingText(result.saving)}
    </Text>
  </Group>;
}

export function NatCost({ region, plan, database, internet, other, cost }: {
  region: string; plan: EgressPlan; database: string; internet?: string; other: string[]; cost: Cost;
}) {
  const { hours, setHours, dbGB, setDbGB, externalGB, setExternalGB, result } = cost;
  const rate = rates.get(region);
  const routes = routesFor(plan);
  const dbBlocked = routes.dynamodb.via === 'blocked';
  const externalBlocked = internet && routes.internet.via === 'blocked';
  const blocked = [dbBlocked && database, externalBlocked && internet].filter(Boolean);
  return <Card component="section" aria-label="NAT 料金比較" withBorder padding="lg" className="nat-cost">
    <Group justify="space-between" mb="sm">
      <Title order={3}>NAT Gateway の月額比較</Title>
      <Text size="sm" c="dimmed">{region} ・ USD</Text>
    </Group>
    {!!blocked.length && <Alert color="orange" mb="sm" title="通信要件を満たせません">
      {blocked.join('、')} への経路がありません。到達できない通信の処理料は小計に含めず、削減額を表示しません。
    </Alert>}
    {!rate ? <Alert color="orange">このリージョンの単価は未登録です。料金は未評価です。</Alert> :
      <div className="nat-columns">
        <Stack gap="sm">
          <Text size="xs" c="dimmed">月間の送受信の合計を入力します。初期値は試算例です。</Text>
          <Quantity label={database + ' の通信量'} unit="GB" value={dbGB} change={setDbGB} />
          {internet && <Quantity label={internet + ' の通信量'} unit="GB" value={externalGB} change={setExternalGB} />}
          <Quantity label="NAT の月間稼働時間（案 A 基準）" unit="時間" value={hours} change={setHours} />
        </Stack>
        {result.status === 'ok' ? <Stack gap="sm" aria-live="polite">
          <Group justify="space-between" align="baseline">
            <div>
              <Text size="xs" c="dimmed">選択中の NAT 小計</Text>
              <Text fz={28} fw={700} data-testid="nat-total">{usd(result.subtotal)}</Text>
            </div>
            <Text size="sm" fw={600} c={result.saving === null ? 'orange' : 'teal'} data-testid="nat-saving">
              {savingText(result.saving)}
            </Text>
          </Group>
          <div>
            <Group justify="space-between"><Text size="sm">案 A ・ NAT のみ</Text><Text size="sm">{usd(result.baseline)}</Text></Group>
            <div className="cost-bar baseline" />
            <Group justify="space-between"><Text size="sm">選択中</Text><Text size="sm">{usd(result.subtotal)}</Text></Group>
            <div className="cost-bar"><div style={{width: (100 * result.subtotal / result.baseline) + '%'}} /></div>
          </div>
          <dl className="nat-breakdown">
            <div><dt>時間料金 ・ {plan.natProvisioned ? hours : 0} 時間</dt><dd>{usd(result.hourly)}</dd></div>
            <div><dt>DynamoDB 宛ての処理料{!dbBlocked && (plan.endpointAssociated ? ' ・ Endpoint' : ' ・ NAT')}</dt>
              <dd>{dbBlocked ? '経路なし' : usd(result.database)}</dd></div>
            {internet && <div><dt>外部通信の処理料</dt><dd>{externalBlocked ? '経路なし' : usd(result.internet)}</dd></div>}
          </dl>
          <Text size="sm">
            {plan.natProvisioned ? 'NAT が稼働している間は、通過量がゼロでも時間料金が発生します。' : 'NAT 本体を削除する想定です。'}
            {plan.endpointAssociated && 'DynamoDB 宛ては Gateway Endpoint を使うため、NAT の処理料は発生しません。'}
          </Text>
        </Stack> : <Alert color="orange">入力値を確認してください。料金は未計算です。</Alert>}
      </div>}
    <Text size="xs" mt="md" c="dimmed">
      未評価　EC2・DynamoDB などのサービス料金、データ転送、パブリック IPv4、税、割引。
      {other.length > 0 && '今回の試算に含まない接続先　' + other.join('、')}
    </Text>
    {rate && <details className="traffic-routes">
      <summary>単価と出典 ・ {usd(rate.hour)} / 時間 ・ {usd(rate.gb)} / GB</summary>
      <Text size="sm">同一 AZ の NAT 1 台。Gateway Endpoint 自体の時間料金とデータ処理料は無料とします。
        {rateDate} に確認した参考単価を使用しています。</Text>
      <Text size="xs">AWS 料金資料　{rate.source}</Text>
      <Text size="xs">Amazon VPC Pricing　https://aws.amazon.com/vpc/pricing/</Text>
    </details>}
  </Card>;
}
