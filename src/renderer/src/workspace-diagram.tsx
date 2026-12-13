import '@xyflow/react/dist/style.css';
import { Card, Center, Text } from '@mantine/core';
import {
  Background, Controls, Handle, MarkerType, Position, ReactFlow, useNodesState,
  type Node, type NodeProps,
} from '@xyflow/react';
import ELK from 'elkjs/lib/elk.bundled.js';
import { useEffect, useMemo } from 'react';
import {
  diagramNodes, isGroup, resourceCatalog, type Point, type Resource, type ResourceIcons, type WorkspaceArchitecture,
} from '../../shared/architecture';

type CanvasNode = Node<{ resource: Resource; highlighted: boolean; icon?: string }, 'workspace'>;
const elk = new ELK();

function ResourceNode({ data, isConnectable }: NodeProps<CanvasNode>) {
  const { resource, highlighted } = data;
  const { color, mark, label } = resourceCatalog[resource.kind];
  const group = isGroup(resource.kind);
  return (
    <div className={group ? 'workspace-group' : 'workspace-node'} data-highlighted={highlighted}
      style={{ borderColor: color }}>
      {!group && <Handle type="target" position={Position.Left} isConnectable={isConnectable} />}
      {data.icon ? <img className="workspace-service-icon" src={data.icon} alt="" draggable={false} />
        : <span className="workspace-service-mark" aria-hidden="true" style={{ backgroundColor: color }}>{mark}</span>}
      <div className="workspace-node-label">
        <strong>{resource.name}</strong>
        {resource.purpose || resource.name !== label
          ? <span>{resource.purpose || label}</span> : null}
      </div>
      {!group && <Handle type="source" position={Position.Right} isConnectable={isConnectable} />}
    </div>
  );
}

const nodeTypes = { workspace: ResourceNode };

export async function autoArrange(architecture: WorkspaceArchitecture) {
  const nodes = diagramNodes({ ...architecture, positions: [] });
  const roots = nodes.filter(({ resource }) => resource.parentId === null);
  const byId = new Map(architecture.resources.map(resource => [resource.id, resource]));
  const rootId = (id: string): string => {
    const parent = byId.get(id)?.parentId;
    return parent ? rootId(parent) : id;
  };
  const layout = await elk.layout({
    id: 'workspace',
    layoutOptions: {
      'elk.algorithm': 'layered', 'elk.direction': 'RIGHT',
      'elk.layered.spacing.nodeNodeBetweenLayers': '110', 'elk.spacing.nodeNode': '58',
    },
    children: roots.map(({ resource, width, height }) => ({ id: resource.id, width, height })),
    edges: architecture.connections.flatMap(edge => {
      const source = rootId(edge.source);
      const target = rootId(edge.target);
      return source === target ? [] : [{ id: edge.id, sources: [source], targets: [target] }];
    }),
  });
  return (layout.children ?? []).map(node => ({
    id: node.id, x: Math.round(node.x ?? 0), y: Math.round(node.y ?? 0),
  }));
}

export function WorkspaceDiagram({
  architecture, icons, selectedId, onEdgeSelect, emptyText, editable, onSelect, onMove, onConnect, compact = false,
}: {
  architecture: WorkspaceArchitecture;
  icons?: ResourceIcons;
  selectedId?: string | null;
  editable: boolean;
  compact?: boolean;
  emptyText?: string;
  onEdgeSelect?: (id: string) => void;
  onSelect?: (id: string | null) => void;
  onMove?: (id: string, point: Point) => void;
  onConnect?: (source: string, target: string) => void;
}) {
  const sourceNodes = useMemo(() => diagramNodes(architecture).map(({ resource, position, width, height }): CanvasNode => ({
    id: resource.id,
    type: 'workspace',
    parentId: resource.parentId ?? undefined,
    position,
    width, height,
    dragHandle: isGroup(resource.kind) ? '.workspace-node-label' : undefined,
    data: { resource, highlighted: selectedId === resource.id, icon: icons?.[resource.kind] },
  })), [architecture, icons, selectedId]);
  const [nodes, setNodes, onNodesChange] = useNodesState(sourceNodes);
  useEffect(() => { setNodes(sourceNodes); }, [sourceNodes, setNodes]);

  return (
    <Card component="section" withBorder padding={0} className="workspace-diagram" data-compact={compact}
      aria-label="AWS 構成キャンバス">
      {architecture.resources.length
        ? <ReactFlow nodes={nodes} nodeTypes={nodeTypes}
            edges={architecture.connections.map(edge => ({
              id: edge.id, source: edge.source, target: edge.target, label: edge.label,
              markerEnd: { type: MarkerType.ArrowClosed, color: '#6c7d96' },
              style: { stroke: selectedId === edge.id ? '#4154bd' : '#6c7d96', strokeWidth: selectedId === edge.id ? 3 : 1.5, strokeDasharray: edge.kind === 'association' ? '5 4' : undefined },
            }))}
            onNodesChange={onNodesChange} elementsSelectable={false} nodesDraggable={editable}
            nodesConnectable={editable} onNodeClick={(_event, node) => onSelect?.(node.id)}
            onEdgeClick={(_event, edge) => onEdgeSelect?.(edge.id)}
            onPaneClick={() => onSelect?.(null)}
            onNodeDragStop={(_event, node) => onMove?.(node.id, {
              x: Math.max(0, Math.round(node.position.x)),
              y: Math.max(0, Math.round(node.position.y)),
            })}
            onConnect={connection => onConnect?.(connection.source, connection.target)}
            fitView fitViewOptions={{ padding: 0.16, maxZoom: 1 }} minZoom={0.1} maxZoom={1.8}
            aria-label={editable ? '構成図を編集' : 'AWS リソースの論理構成'}>
            <Background color="#c9d4e8" gap={18} />
            <Controls showInteractive={false} aria-label="構成図のズーム操作" />
          </ReactFlow>
        : <Center h="100%" p="lg"><Text c="dimmed">{emptyText ?? '部品を追加するか、Codex に構成案を相談してください。'}</Text></Center>}
    </Card>
  );
}
