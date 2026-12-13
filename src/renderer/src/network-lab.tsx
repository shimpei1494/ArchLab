import { Alert, Card, Checkbox, Group, Radio, Stack, Table, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { simulateNetwork, type Destination } from '../../shared/network-simulation';

export function NetworkLab({ region }: { region: string }) {
  const [destination, setDestination] = useState<Destination>('dynamodb');
  const [endpointAssociated, setEndpointAssociated] = useState(true);
  const [natDefaultRoute, setNatDefaultRoute] = useState(true);
  const { matched, routes, hops, reason } = simulateNetwork({ destination, endpointAssociated, natDefaultRoute });

  return (
    <Stack gap="lg">
      <div>
        <Title order={2}>IPv4 ルートの練習用サンプル</Title>
        <Text mt="xs" c="dimmed">東京（{region}）のプライベートサブネット内の EC2 を起点に、IPv4 の経路を比較します。</Text>
      </div>
      <Card withBorder padding="lg">
        <Stack gap="md">
          <Radio.Group label="宛先" value={destination} onChange={value => {
            if (value === 'dynamodb' || value === 'internet') setDestination(value);
          }}>
            <Group mt="xs">
              <Radio value="dynamodb" label="DynamoDB（同じリージョン）" />
              <Radio value="internet" label="公開 HTTPS サービス" />
            </Group>
          </Radio.Group>
          <Checkbox label="DynamoDB Gateway Endpoint を関連付ける" checked={endpointAssociated}
            onChange={event => setEndpointAssociated(event.currentTarget.checked)} />
          <Checkbox label="NAT Gateway への既定ルートを追加する" checked={natDefaultRoute}
            onChange={event => setNatDefaultRoute(event.currentTarget.checked)} />
        </Stack>
      </Card>

      <Alert color={matched ? 'green' : 'orange'} role="status"
        title={matched ? 'ルートあり' : 'ルートなし'}>{reason}</Alert>

      <Card component="section" aria-labelledby="network-path-heading" withBorder padding="lg">
        <Title id="network-path-heading" order={2}>選択された経路</Title>
        <ol className="network-path">
          {hops.map(hop => <li key={hop}>{hop}</li>)}
        </ol>
      </Card>

      <Card component="section" aria-labelledby="route-table-heading" withBorder padding="lg">
        <Title id="route-table-heading" order={2}>ルートテーブル</Title>
        <Table mt="sm">
          <Table.Thead><Table.Tr><Table.Th>宛先</Table.Th><Table.Th>ターゲット</Table.Th><Table.Th>選択結果</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>
            {routes.map(route => (
              <Table.Tr key={route.destination}>
                <Table.Td><code>{route.destination}</code></Table.Td>
                <Table.Td>{route.target}</Table.Td>
                <Table.Td>{route === matched ? '使用' : '—'}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Card>
      <Text size="sm" c="dimmed">
        このシミュレーションでは VPC を 10.0.0.0/16 とし、NAT Gateway と Internet Gateway は正常に構成されている前提です。
        判定範囲は送信側の IPv4 ルートです。DNS、セキュリティグループ、ネットワーク ACL、エンドポイントポリシーは評価対象外です。
        ここでの設定はシミュレーション用で、保存済み構成には反映されません。
      </Text>
    </Stack>
  );
}
