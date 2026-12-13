import { z } from 'zod';

export const resourceKinds = [
  'ec2', 's3', 'cloudfront', 'dynamodb', 'waf', 'lambda', 'vpc', 'subnet', 'application', 'external', 'aws-service',
] as const;

export type ResourceKind = typeof resourceKinds[number];
type Setting = { key: string; label: string; pattern?: RegExp; values?: string[] };
type ResourceDefinition = {
  label: string;
  mark: string;
  color: string;
  stencil?: string;
  settings: Setting[];
};

const ipv4Cidr = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\/(?:[0-9]|[12]\d|3[0-2])$/;
const cidr = { key: 'cidr', label: 'IPv4 CIDR', pattern: ipv4Cidr };

export const resourceCatalog: Record<ResourceKind, ResourceDefinition> = {
  ec2: { label: 'EC2', mark: 'EC2', color: '#a64d0b', stencil: 'ec2', settings: [
    { key: 'instanceType', label: 'インスタンスタイプ', pattern: /^[a-z0-9]+\.[a-z0-9]+$/ },
    { key: 'instances', label: '台数', pattern: /^[1-9]\d{0,3}$/ },
    { key: 'framework', label: 'フレームワーク' },
  ] },
  s3: { label: 'S3', mark: 'S3', color: '#487521', stencil: 's3',
    settings: [{ key: 'bucketName', label: 'バケット名' }] },
  cloudfront: { label: 'CloudFront', mark: 'CF', color: '#6440a8', stencil: 'cloudfront',
    settings: [{ key: 'domain', label: '配信ドメイン' }] },
  dynamodb: { label: 'DynamoDB', mark: 'DB', color: '#314da8', stencil: 'dynamodb', settings: [
    { key: 'tableName', label: 'テーブル名' },
    { key: 'capacity', label: 'キャパシティ', values: ['on-demand', 'provisioned'] },
  ] },
  waf: { label: 'AWS WAF', mark: 'WAF', color: '#af2445', stencil: 'waf',
    settings: [{ key: 'scope', label: 'スコープ', values: ['CloudFront', 'Regional'] }] },
  lambda: { label: 'Lambda', mark: 'λ', color: '#a64d0b', stencil: 'lambda', settings: [
    { key: 'runtime', label: 'ランタイム' },
    { key: 'memory', label: 'メモリ (MB)', pattern: /^\d{1,5}$/ },
  ] },
  vpc: { label: 'VPC', mark: 'VPC', color: '#5358b5', settings: [cidr] },
  subnet: { label: 'サブネット', mark: 'SUB', color: '#348164', settings: [
    cidr, { key: 'availabilityZone', label: 'アベイラビリティーゾーン' },
  ] },
  application: { label: 'アプリ内部の処理', mark: 'APP', color: '#14746d', settings: [] },
  external: { label: '外部システム', mark: 'EXT', color: '#52647c', settings: [] },
  'aws-service': { label: 'その他の AWS サービス', mark: 'AWS', color: '#52647c', settings: [] },
};

export const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/);
const label = z.string().min(1).max(80)
  .regex(/^[^\s\x00-\x1f\ud800-\udfff\ufffe\uffff](?:[^\x00-\x1f\ud800-\udfff\ufffe\uffff]*[^\s\x00-\x1f\ud800-\udfff\ufffe\uffff])?$/u);
const setting = z.strictObject({ key: identifier, value: label });
const resource = z.strictObject({
  id: identifier,
  kind: z.enum(resourceKinds),
  name: label,
  purpose: z.string().max(200),
  parentId: identifier.nullable(),
  settings: z.array(setting).max(8),
});
const connection = z.strictObject({
  id: identifier,
  source: identifier,
  target: identifier,
  label,
  kind: z.enum(['dependency', 'association']),
});
export const graph = z.strictObject({
  region: z.string().regex(/^[a-z]{2}(?:-[a-z0-9]+)+-\d+$/).max(32),
  resources: z.array(resource).max(48),
  connections: z.array(connection).max(96),
});

export const pointSchema = z.strictObject({
  x: z.number().min(0).max(20000),
  y: z.number().min(0).max(20000),
});

export type Resource = z.infer<typeof resource>;
export type Connection = z.infer<typeof connection>;
export type ArchitectureGraph = z.infer<typeof graph>;
export type Point = z.infer<typeof pointSchema>;
export type ResourceIcons = Partial<Record<ResourceKind, string>>;

export function isGroup(kind: ResourceKind) {
  return kind === 'vpc' || kind === 'subnet';
}

export function canPlaceIn(kind: ResourceKind, parent: ResourceKind) {
  return (kind === 'subnet' && parent === 'vpc')
    || ((kind === 'aws-service' || kind === 'ec2') && isGroup(parent));
}

function validGraph({ resources, connections }: ArchitectureGraph) {
  const byId = new Map(resources.map(node => [node.id, node]));
  if (byId.size !== resources.length || new Set(connections.map(edge => edge.id)).size !== connections.length) return false;
  for (const node of resources) {
    if (node.parentId !== null) {
      const parent = byId.get(node.parentId);
      if (!parent || !canPlaceIn(node.kind, parent.kind)) return false;
    }
    const fields = resourceCatalog[node.kind].settings;
    if (new Set(node.settings.map(field => field.key)).size !== node.settings.length) return false;
    for (const { key, value } of node.settings) {
      const field = fields.find(option => option.key === key);
      if (!field || field.values && !field.values.includes(value) || field.pattern && !field.pattern.test(value)) return false;
      if (node.kind === 'lambda' && key === 'memory' && (Number(value) < 128 || Number(value) > 10240)) return false;
    }
  }
  return connections.every(edge => {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    return source && target && source !== target && !isGroup(source.kind) && !isGroup(target.kind)
      && (source.kind !== 'waf' || target.kind !== 'cloudfront' ||
        (edge.kind === 'association' && !source.settings.some(field => field.key === 'scope' && field.value === 'Regional')));
  });
}

export const workspaceArchitectureSchema = graph.extend({
  schemaVersion: z.literal(2),
  positions: z.array(z.strictObject({ id: identifier, ...pointSchema.shape })).max(48),
}).refine(value => validGraph(value)
  && new Set(value.positions.map(position => position.id)).size === value.positions.length
  && value.positions.every(position => value.resources.some(node => node.id === position.id)),
  'リソース、接続、または配置に無効な参照があります。');

export type WorkspaceArchitecture = z.infer<typeof workspaceArchitectureSchema>;

export const architectureReplySchema = z.strictObject({
  message: z.string().min(1).max(4000),
  assumptions: z.array(z.string().min(1).max(300)).max(10),
  proposal: graph.nullable(),
});

export function modelSchema(schema: z.ZodType) {
  return z.toJSONSchema(schema, {
    override({ jsonSchema }) {
      // Keep value constraints in the app validator and send the model the structural schema.
      delete jsonSchema.pattern;
      delete jsonSchema.minLength;
      delete jsonSchema.maxLength;
      delete jsonSchema.maxItems;
      delete jsonSchema.minimum;
      delete jsonSchema.maximum;
    },
  });
}
export const architectureReplyJsonSchema = modelSchema(architectureReplySchema);

export function createWorkspace(region = 'ap-northeast-1'): WorkspaceArchitecture {
  return { schemaVersion: 2, region, resources: [], connections: [], positions: [] };
}

export type DiagramNode = { resource: Resource; position: Point; width: number; height: number };

export function diagramNodes(architecture: WorkspaceArchitecture): DiagramNode[] {
  const pinned = new Map(architecture.positions.map(({ id, x, y }) => [id, { x, y }]));
  const children = new Map<string | null, Resource[]>();
  for (const resource of architecture.resources) {
    const siblings = children.get(resource.parentId) ?? [];
    siblings.push(resource);
    children.set(resource.parentId, siblings);
  }

  function arrange(parent: string | null): DiagramNode[] {
    let cursor = parent === null ? 24 : 28;
    return (children.get(parent) ?? []).flatMap(resource => {
      const nested = isGroup(resource.kind) ? arrange(resource.id) : [];
      const directChildren = nested.filter(child => child.resource.parentId === resource.id);
      const width = isGroup(resource.kind)
        ? Math.max(250, ...directChildren.map(child => child.position.x + child.width + 28))
        : 194;
      const height = isGroup(resource.kind)
        ? Math.max(145, ...directChildren.map(child => child.position.y + child.height + 26))
        : 76;
      const position = pinned.get(resource.id) ?? { x: cursor, y: parent === null ? 44 : 60 };
      cursor = Math.max(cursor, position.x + width + 56);
      return [{ resource, position, width, height }, ...nested];
    });
  }

  return arrange(null);
}
