export type Destination = 'dynamodb' | 'internet';

export type NetworkScenario = {
  destination: Destination;
  endpointAssociated: boolean;
  natDefaultRoute: boolean;
};

type Route = { destination: string; target: string };

export function simulateNetwork(scenario: NetworkScenario) {
  const endpoint = { destination: 'pl-dynamodb', target: 'DynamoDB Gateway Endpoint' };
  const nat = { destination: '0.0.0.0/0', target: 'NAT Gateway' };
  const routes: Route[] = [{ destination: '10.0.0.0/16', target: 'local' }];
  if (scenario.endpointAssociated) routes.push(endpoint);
  if (scenario.natDefaultRoute) routes.push(nat);

  const matched = scenario.destination === 'dynamodb' && scenario.endpointAssociated ? endpoint
    : scenario.natDefaultRoute ? nat : null;
  const destination = scenario.destination === 'dynamodb' ? 'DynamoDB（同じリージョン）' : '公開 HTTPS サービス';
  const hops = ['EC2（プライベートサブネット）', 'サブネットのルートテーブル'];

  if (matched === endpoint) {
    hops.push(endpoint.target, destination);
    return { routes, matched, hops, reason: 'DynamoDB のプレフィックスリストへのルートが既定ルートより優先されます。' };
  }
  if (matched === nat) {
    hops.push(nat.target, 'Internet Gateway', destination);
    return { routes, matched, hops, reason: '宛先に一致するサービス固有のルートがないため、NAT Gateway への既定ルートを使います。' };
  }
  return { routes, matched, hops, reason: '宛先に一致するルートがなく、ルートテーブルで通信が止まります。' };
}
