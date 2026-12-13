import { Alert, Button, Checkbox, Group, NativeSelect, Radio, Stack, Table, Text } from '@mantine/core';
import { useState } from 'react';
import type { Resource } from '../../shared/architecture';
import { presets, type EgressPlan, type EgressSource } from '../../shared/egress';
import type { Destination } from '../../shared/network-simulation';
import { RoutePlayer, type LabProps } from './route-player';
import { egressDiagram } from './egress-diagram';
import { NatCost, NatSummary, useNatCost } from './nat-cost';

const example: Resource = {
  id: 'example', kind: 'external', name: '外部 API（仮想）', purpose: '', settings: [], parentId: null,
};

type Props = LabProps & { sources: EgressSource[]; sample?: boolean };

export function NetworkLab({ graph, icons, focusId, sources, sample }: Props) {
  const [sourceId, setSourceId] = useState(() => sources.find(s =>
    s.source.id === focusId || s.targets.some(t => t.id === focusId))?.source.id);
  const origin = sources.find(s => s.source.id === sourceId) ?? sources[0];
  if (!origin) return <Alert title="IPv4 経路と NAT 料金は未評価です">
    EC2 から DynamoDB への直接の依存関係が必要です。キャンバスで部品を追加し、EC2 を接続元にしてください。
    他のサービスは「処理の流れ」で確認できます。
  </Alert>;
  return <Stack gap="sm">
    <Group align="end">
      <NativeSelect label="送信元 EC2" value={origin.source.id} onChange={e => setSourceId(e.target.value)}
        data={sources.map(s => ({ value: s.source.id, label: s.source.name }))} />
      <Text size="sm" c="dimmed" pb={6}>
        {graph.region} ・ {origin.subnet?.name ?? '仮想サブネット'} をプライベートと仮定
      </Text>
    </Group>
    <Scenario key={origin.source.id} origin={origin} graph={graph} icons={icons} sample={sample} focusId={focusId} />
  </Stack>;
}

function Scenario({ graph, icons, origin, sample, focusId }: LabProps & { origin: EgressSource; sample?: boolean }) {
  const [databaseId, setDatabaseId] = useState(focusId);
  const [externalId, setExternalId] = useState(focusId);
  const [hypothetical, setHypothetical] = useState(!!sample);
  const [destination, setDestination] = useState<Destination>(
    origin.external.some(n => n.id === focusId) ? 'internet' : 'dynamodb');
  const [plan, setPlan] = useState<EgressPlan>(presets[1]);
  const database = origin.databases.find(n => n.id === databaseId) ?? origin.databases[0];
  const internet = origin.external.find(n => n.id === externalId) ?? origin.external[0] ?? (hypothetical ? example : undefined);
  const selected = internet ? destination : 'dynamodb';
  const cost = useNatCost(graph.region, plan, internet?.name);
  const scope = { origin, database, internet };
  const diagram = egressDiagram(graph.region, scope, plan, selected);
  const { result } = diagram;
  const other = origin.targets.filter(n => n !== database && n !== internet);
  const key = [database.id, internet?.id, selected, plan.endpointAssociated, plan.natProvisioned, plan.natDefaultRoute];
  const options = (nodes: Resource[]) => nodes.map(n => ({ value: n.id, label: n.name }));
  return <>
    <Group gap="xs" role="group" aria-label="構成案を切り替える">
      {presets.map(preset => {
        const active = preset.endpointAssociated === plan.endpointAssociated &&
          preset.natProvisioned === plan.natProvisioned && preset.natDefaultRoute === plan.natDefaultRoute;
        return <Button key={preset.label} size="sm" aria-pressed={active} variant={active ? 'filled' : 'default'}
          onClick={() => setPlan(preset)}>{preset.label}</Button>;
      })}
      <NatSummary result={cost.result} />
    </Group>
    <RoutePlayer key={JSON.stringify(key)} graph={diagram.graph} icons={icons} routing path={diagram.path}
      blocked={!result.matched} note={result.reason}
      onTarget={id => { if (id === 'dynamodb' || id === 'internet') setDestination(id); }}
      settings={<>
        <Radio.Group label="通信を再生する宛先" value={selected}
          onChange={value => setDestination(value === 'internet' ? 'internet' : 'dynamodb')}>
          <Stack gap="xs" mt="xs">
            <Radio value="dynamodb" label={database.name + '（同じリージョン）'} />
            {internet && <Radio value="internet" label={'公開 HTTPS サービス ・ ' + internet.name} />}
          </Stack>
        </Radio.Group>
        {origin.databases.length > 1 && <NativeSelect label="対象の DynamoDB" value={database.id}
          data={options(origin.databases)} onChange={e => setDatabaseId(e.target.value)} />}
        {origin.external.length > 1 && <NativeSelect label="公開 HTTPS と仮定する外部接続" value={internet?.id}
          data={options(origin.external)} onChange={e => setExternalId(e.target.value)} />}
        {!origin.external.length && <Checkbox label="比較に仮想の外部 API を含める" checked={hypothetical}
          onChange={e => { setHypothetical(e.target.checked); setDestination('dynamodb'); }} />}
        <Text fw={600} size="sm">試す条件</Text>
        <Checkbox label="DynamoDB Gateway Endpoint を関連付ける" checked={plan.endpointAssociated}
          onChange={e => setPlan({ ...plan, endpointAssociated: e.target.checked })} />
        <Checkbox label="NAT Gateway を稼働させる" checked={plan.natProvisioned}
          onChange={e => setPlan({ ...plan, natProvisioned: e.target.checked, natDefaultRoute: e.target.checked })} />
        <Checkbox label="NAT Gateway への既定ルートを追加する" disabled={!plan.natProvisioned}
          checked={plan.natDefaultRoute} onChange={e => setPlan({ ...plan, natDefaultRoute: e.target.checked })} />
        <section aria-label="選択された経路">
          <Text size="xs" c="dimmed">選択された経路</Text>
          <Group gap={6}>
            {result.hops.map((hop,i) => <Text component="span" size="sm" fw={500} key={hop}>
              {i > 0 && <span aria-hidden="true">→ </span>}<span>{hop}</span>
            </Text>)}
          </Group>
        </section>
      </>}>
      <details className="traffic-routes">
        <summary>送信側のルートテーブルと判定範囲</summary>
        <Table mt="xs">
          <Table.Thead><Table.Tr><Table.Th>宛先</Table.Th><Table.Th>ターゲット</Table.Th><Table.Th>判定</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>{result.routes.map(route => <Table.Tr key={route.destination}>
            <Table.Td>{route.destination}</Table.Td><Table.Td>{route.target}</Table.Td>
            <Table.Td>{route === result.matched ? '使用' : '—'}</Table.Td>
          </Table.Tr>)}</Table.Tbody>
        </Table>
        <Text size="xs" mt="sm">選択した依存関係を対象に、同一 AZ のパブリック NAT 1 台と Internet Gateway、
          同一リージョンの DynamoDB、外部宛ての公開 HTTPS を仮定します。図の中継点は試算用です。
          DNS、セキュリティグループ、ネットワーク ACL、ポリシー、実際の疎通は未評価です。</Text>
      </details>
    </RoutePlayer>
    <NatCost cost={cost} region={graph.region} plan={plan} database={database.name} internet={internet?.name}
      other={other.map(n => n.name)} />
  </>;
}
