import '@xyflow/react/dist/style.css';
import { Card, Stack, Text, Title } from '@mantine/core';
import { Background, Controls, Handle, MarkerType, Position, ReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react';
import ELK from 'elkjs/lib/elk.bundled.js';
import { useEffect, useMemo, useState } from 'react';
import type { Architecture } from '../../shared/project';

const width = 164;
const height = 66;
const elk = new ELK();

type ResourceNode = Node<{ service: string; detail: string; category: 'delivery' | 'application' | 'data' | 'security' }, 'resource'>;

function Resource({ data }: NodeProps<ResourceNode>) {
  return (
    <div className="diagram-resource" data-category={data.category}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <strong>{data.service}</strong>
      <span>{data.detail}</span>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

const nodeTypes = { resource: Resource };

function projectDiagram(architecture: Architecture) {
  const { frontend, backend, database } = architecture;
  const nodes: ResourceNode[] = [
    { id: 'browser', type: 'resource', position: { x: 0, y: 64 },
      data: { service: frontend.framework, detail: 'ブラウザ', category: 'application' } },
    { id: 'cloudfront', type: 'resource', position: { x: 244, y: 0 },
      data: { service: frontend.delivery, detail: '静的コンテンツ配信', category: 'delivery' } },
    { id: 's3', type: 'resource', position: { x: 488, y: 0 },
      data: { service: frontend.storage, detail: '静的コンテンツ', category: 'data' } },
    { id: 'ec2', type: 'resource', position: { x: 244, y: 128 },
      data: { service: backend.compute, detail: `${backend.framework} · ${backend.instances} 台`, category: 'application' } },
    { id: 'dynamodb', type: 'resource', position: { x: 488, y: 128 },
      data: { service: database.service, detail: 'オンデマンド', category: 'data' } },
  ];
  const edges: Edge[] = [
    { id: 'static', source: 'browser', target: 'cloudfront', label: '静的配信' },
    { id: 'origin', source: 'cloudfront', target: 's3', label: 'オリジン' },
    { id: 'api', source: 'browser', target: 'ec2', label: 'API' },
    { id: 'database', source: 'ec2', target: 'dynamodb', label: 'データ操作' },
  ];
  for (const edge of edges) edge.markerEnd = { type: MarkerType.ArrowClosed, color: '#687894' };
  if (frontend.wafEnabled) {
    nodes.push({
      id: 'waf', type: 'resource', position: { x: 0, y: -60 },
      data: { service: 'AWS WAF', detail: 'Web ACL 有効', category: 'security' },
    });
    edges.push({ id: 'waf-association', source: 'waf', target: 'cloudfront', label: '関連付け',
      style: { strokeDasharray: '5 4', stroke: '#38916e' } });
  }
  return { nodes, edges };
}

export function ArchitectureDiagram({ architecture }: { architecture: Architecture }) {
  const graph = useMemo(() => projectDiagram(architecture), [architecture]);
  const [layout, setLayout] = useState<{ graph: typeof graph; nodes: ResourceNode[]; fallback?: boolean }>();

  useEffect(() => {
    let active = true;
    void elk.layout({
      id: 'architecture',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': 'RIGHT',
        'elk.layered.spacing.nodeNodeBetweenLayers': '100',
        'elk.spacing.nodeNode': '48',
      },
      children: graph.nodes.map(({ id }) => ({ id, width, height })),
      edges: graph.edges.map(({ id, source, target }) => ({ id, sources: [source], targets: [target] })),
    }).then(result => {
      if (!active) return;
      const positions = new Map(result.children?.map(node => [node.id, node]));
      setLayout({ graph, nodes: graph.nodes.map(node => {
        const position = positions.get(node.id);
        return position?.x !== undefined && position.y !== undefined
          ? { ...node, position: { x: position.x, y: position.y } }
          : node;
      }) });
    }).catch(() => {
      if (active) setLayout({ graph, nodes: graph.nodes, fallback: true });
    });
    return () => { active = false; };
  }, [graph]);

  const current = layout?.graph === graph ? layout : undefined;

  return (
    <Stack component="section" aria-labelledby="diagram-heading" gap="sm">
      <Title id="diagram-heading" order={2}>AWS 構成図</Title>
      <Card withBorder padding={0}>
        <div className="diagram-canvas">
          {current ? (
            <ReactFlow<ResourceNode> key={architecture.frontend.wafEnabled ? 'with-waf' : 'without-waf'}
              nodes={current.nodes} edges={graph.edges} nodeTypes={nodeTypes}
              nodesDraggable={false} nodesConnectable={false} elementsSelectable={false}
              fitView fitViewOptions={{ padding: 0.14, maxZoom: 1 }} minZoom={0.2} maxZoom={1.8}
              defaultEdgeOptions={{ style: { stroke: '#687894', strokeWidth: 1.5 }, labelStyle: { fill: '#465675' } }}
              aria-label="AWS リソースの論理構成">
              <Background color="#c9d4e8" gap={18} />
              <Controls showInteractive={false} aria-label="構成図のズーム操作" />
            </ReactFlow>
          ) : <Text p="md" role="status">構成図を配置中…</Text>}
        </div>
      </Card>
      <Text size="sm" c="dimmed">
        矢印はアプリケーションの論理的な依存関係、点線は WAF の関連付けを示します。VPC 内の通信経路は別途評価します。
        {current?.fallback && ' 自動配置を利用できなかったため、既定の配置を表示しています。'}
      </Text>
    </Stack>
  );
}
