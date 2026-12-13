import type { ArchitectureGraph, Resource } from './architecture';
import { simulateNetwork } from './network-simulation';

export type EgressPlan = {
  endpointAssociated: boolean;
  natProvisioned: boolean;
  natDefaultRoute: boolean;
};

export const presets = [
  { label: 'A　NAT のみ', endpointAssociated: false, natProvisioned: true, natDefaultRoute: true },
  { label: 'B　Endpoint を追加', endpointAssociated: true, natProvisioned: true, natDefaultRoute: true },
  { label: 'C　NAT を削除', endpointAssociated: true, natProvisioned: false, natDefaultRoute: false },
];

export function egressSources(graph: ArchitectureGraph) {
  const nodes = new Map(graph.resources.map(node => [node.id, node]));
  return graph.resources.filter(n => n.kind === 'ec2').flatMap(source => {
    const outgoing = graph.connections.filter(e => e.kind === 'dependency' && e.source === source.id);
    const targets = graph.resources.filter(n => outgoing.some(e => e.target === n.id));
    const databases = targets.filter(n => n.kind === 'dynamodb');
    if (!databases.length) return [];
    const external = targets.filter(n => n.kind === 'external');
    const parent = source.parentId ? nodes.get(source.parentId) : undefined;
    const subnet = parent?.kind === 'subnet' ? parent : undefined;
    const vpc = subnet?.parentId ? nodes.get(subnet.parentId) : parent;
    const localCidr = vpc?.kind === 'vpc' ? vpc.settings.find(s => s.key === 'cidr')?.value : undefined;
    return [{ source, databases, external, subnet, localCidr, targets }];
  });
}

export type EgressSource = ReturnType<typeof egressSources>[number];
export type EgressScope = {
  origin: EgressSource;
  database: Resource;
  internet?: Resource;
};

export function routesFor(plan: EgressPlan, localCidr?: string) {
  const common = {
    localCidr, endpointAssociated: plan.endpointAssociated,
    natDefaultRoute: plan.natProvisioned && plan.natDefaultRoute,
  };
  return {
    dynamodb: simulateNetwork({ ...common, destination: 'dynamodb' }),
    internet: simulateNetwork({ ...common, destination: 'internet' }),
  };
}

// Rates in thousandths of a US dollar. These are versioned observations, not live quotes.
export const rateDate = '2026-12-14';
export const rates = new Map([
  ['ap-northeast-1', { hour: 62, gb: 62, source: 'https://aws.amazon.com/cn/blogs/china/amazon-vpc-regional-nat-gateway-az-nat-gateway-comparison/' }],
  ['us-east-2', { hour: 45, gb: 45, source: 'https://aws.amazon.com/vpc/pricing/' }],
]);
export type Usage = { hours: number; dynamodb: number; internet: number };
export const maxGB = 1_000_000;

export function estimateNat(region: string, usage: Usage, plan: EgressPlan, includeInternet: boolean) {
  const rate = rates.get(region);
  if (!rate) return { status: 'unsupported' as const };
  if (!Number.isSafeInteger(usage.hours) || usage.hours < 1 || usage.hours > 744 ||
    [usage.dynamodb, usage.internet].some(gb => !Number.isSafeInteger(gb) || gb < 0 || gb > maxGB))
    return { status: 'invalid' as const };
  const routes = routesFor(plan);
  const internetGB = includeInternet ? usage.internet : 0;
  const hourly = plan.natProvisioned ? rate.hour * usage.hours : 0;
  const database = routes.dynamodb.via === 'nat' ? rate.gb * usage.dynamodb : 0;
  const internet = routes.internet.via === 'nat' ? rate.gb * internetGB : 0;
  const subtotal = hourly + database + internet;
  const baseline = rate.hour * usage.hours + rate.gb * (usage.dynamodb + internetGB);
  const blocked = routes.dynamodb.via === 'blocked' || (includeInternet && routes.internet.via === 'blocked');
  return { status: 'ok' as const, hourly, database, internet, subtotal, baseline, saving: blocked ? null : baseline - subtotal };
}
