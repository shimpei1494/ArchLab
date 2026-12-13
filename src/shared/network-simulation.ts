export type Destination = 'dynamodb' | 'internet';

export type NetworkScenario = {
  destination: Destination;
  endpointAssociated: boolean;
  natDefaultRoute: boolean;
  localCidr?: string;
};

type Route = { destination: string; target: string };

export function simulateNetwork(scenario: NetworkScenario) {
  const endpoint = { destination: 'pl-dynamodb', target: 'DynamoDB Gateway Endpoint' };
  const nat = { destination: '0.0.0.0/0', target: 'NAT Gateway' };
  const routes: Route[] = [{ destination: scenario.localCidr ?? 'VPC の CIDR', target: 'local' }];
  if (scenario.endpointAssociated) routes.push(endpoint);
  if (scenario.natDefaultRoute) routes.push(nat);

  const matched = scenario.destination === 'dynamodb' && scenario.endpointAssociated ? endpoint
    : scenario.natDefaultRoute ? nat : null;
  const destination = scenario.destination === 'dynamodb' ? 'DynamoDB（同じリージョン）' : '公開 HTTPS サービス';
  const hops = ['EC2（プライベートサブネット）', 'サブネットのルートテーブル'];

  if (matched === endpoint) {
    hops.push(endpoint.target, destination);
    return { via: 'endpoint' as const, routes, matched, hops, reason: scenario.natDefaultRoute
      ? 'DynamoDB のプレフィックスリストへのルートが既定ルートより優先されます。'
      : '同じリージョンの DynamoDB へは、既定ルートがなくても Endpoint 経由で送信できます。' };
  }
  if (matched === nat) {
    hops.push(nat.target, 'Internet Gateway', destination);
    return { via: 'nat' as const, routes, matched, hops, reason: '宛先に一致するサービス固有のルートがないため、NAT Gateway への既定ルートを使います。' };
  }
  return { via: 'blocked' as const, routes, matched, hops, reason: '宛先に一致するルートがなく、ルートテーブルで通信が止まります。' };
}
