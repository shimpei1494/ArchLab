import '@xyflow/react/dist/style.css';
import { Card, Center, Text } from '@mantine/core';
import {
  Background, BaseEdge, getBezierPath, type EdgeProps, Controls, Handle, MarkerType, Position, ReactFlow, useNodesState,
  type Node, type NodeProps,
} from '@xyflow/react';
import ELK from 'elkjs/lib/elk.bundled.js';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  diagramNodes, isGroup, resourceCatalog, type Point, type Resource, type ResourceIcons, type WorkspaceArchitecture,
} from '../../shared/architecture';

type CanvasNode = Node<{ resource: Resource; down?: boolean; change?: Change; highlighted: boolean; icon?: string }, 'workspace'>;
const elk = new ELK();
type Change = 'added' | 'removed' | 'modified';
type Highlights = { nodes: Map<string, Change>; edges: Map<string, Change> };
const colors = { added: '#138265', removed: '#bd3449', modified: '#975104' };

export function comparisonHighlights(graph: WorkspaceArchitecture, other: WorkspaceArchitecture, side: 'added' | 'removed'): Highlights {
  function compare<T extends { id: string }>(items: T[], counterparts: T[]) {
    const byId = new Map(counterparts.map(item => [item.id, item]));
    const changes = new Map<string, Change>();
    for (const item of items) {
      const peer = byId.get(item.id);
      if (!peer) changes.set(item.id, side);
      else if (JSON.stringify(peer) !== JSON.stringify(item)) changes.set(item.id, 'modified');
    }
    return changes;
  }
  return { nodes: compare(graph.resources, other.resources), edges: compare(graph.connections, other.connections) };
}

// Keep the user's coordinates intact. Unpositioned graphs get a temporary
// layout before fitView measures the canvas.
export function usePreviewLayout(graph: WorkspaceArchitecture) {
  const [arranged, setArranged] = useState<{ original: WorkspaceArchitecture; layout: WorkspaceArchitecture }>();
  const needsLayout = graph.positions.length === 0 && graph.connections.length > 0;
  useEffect(() => {
    if (!needsLayout) return;
    let active = true;
    void autoArrange(graph).then(positions => {
      if (active) setArranged({ original: graph, layout: { ...graph, positions } });
    }).catch(() => { if (active) setArranged({ original: graph, layout: graph }); });
    return () => { active = false; };
  }, [graph, needsLayout]);
  return !needsLayout ? graph : arranged?.original === graph ? arranged.layout : undefined;
}

function ResourceNode({ data, isConnectable }: NodeProps<CanvasNode>) {
  const { resource, highlighted } = data;
  const { color, mark, label } = resourceCatalog[resource.kind];
  const group = isGroup(resource.kind);
  return (
    <div className={group ? 'workspace-group' : 'workspace-node'} data-highlighted={highlighted} data-down={data.down}
      style={{ borderColor: color, outline: data.change ? '4px solid ' + colors[data.change] : undefined }}>
      {!group && <Handle type="target" position={Position.Left} isConnectable={isConnectable} />}
      {data.icon ? <img className="workspace-service-icon" src={data.icon} alt="" draggable={false} />
        : <span className="workspace-service-mark" aria-hidden="true" style={{ backgroundColor: color }}>{mark}</span>}
      <div className="workspace-node-label">
        <strong>{data.down && '停止 ・ '}{resource.name}</strong>
        {resource.purpose || resource.name !== label
          ? <span>{resource.purpose || label}</span> : null}
      </div>
      {!group && <Handle type="source" position={Position.Right} isConnectable={isConnectable} />}
    </div>
  );
}

const nodeTypes = { workspace: ResourceNode };

export type Trace = {
  outage?: { nodes: Set<string>; edges: Set<string> };
  route: string[];
  active?: string;
  playing: boolean;
  sequence: number;
  advance: () => void;
};

const TraceContext = createContext<Trace | undefined>(undefined);

function TrafficEdge(props: EdgeProps) {
  const trace = useContext(TraceContext);
  const [path] = getBezierPath(props);
  return <>
    <BaseEdge id={props.id} path={path} markerEnd={props.markerEnd} style={props.style} />
    {trace?.active === props.id &&
      <path key={trace.sequence} d={path} pathLength={1} className="traffic-packet" aria-hidden="true"
        style={{ animationPlayState: trace.playing ? 'running' : 'paused' }}
        onAnimationEnd={trace.advance} />}
  </>;
}
const edgeTypes = { traffic: TrafficEdge };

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
  architecture, icons, selectedId, trace, routing, highlights, onEdgeSelect, emptyText, editable, onSelect, onMove, onConnect, compact = false,
}: {
  architecture: WorkspaceArchitecture;
  icons?: ResourceIcons;
  trace?: Trace;
  highlights?: Highlights;
  routing?: boolean;
  selectedId?: string | null;
  editable: boolean;
  compact?: boolean;
  emptyText?: string;
  onEdgeSelect?: (id: string) => void;
  onSelect?: (id: string | null) => void;
  onMove?: (id: string, point: Point) => void;
  onConnect?: (source: string, target: string) => void;
}) {
  const down = trace?.outage?.nodes;
  const sourceNodes = useMemo(() => diagramNodes(architecture).map(({ resource, position, width, height }): CanvasNode => ({
    id: resource.id,
    type: 'workspace',
    parentId: resource.parentId ?? undefined,
    position,
    width: routing ? 116 : width, height: routing ? 98 : height,
    dragHandle: isGroup(resource.kind) ? '.workspace-node-label' : undefined,
    data: { resource, change: highlights?.nodes.get(resource.id), down: down?.has(resource.id), highlighted: selectedId === resource.id, icon: icons?.[resource.kind] },
  })), [architecture, icons, selectedId, routing, down, highlights]);
  const [nodes, setNodes, onNodesChange] = useNodesState(sourceNodes);
  useEffect(() => { setNodes(sourceNodes); }, [sourceNodes, setNodes]);

  return (
    <TraceContext.Provider value={trace}>
      <Card component="section" withBorder padding={0} className="workspace-diagram" data-routing={routing} data-compact={compact}
        aria-label="AWS 構成キャンバス">
        {architecture.resources.length
          ? <ReactFlow nodes={nodes} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
              edges={architecture.connections.map(edge => {
                const active = trace?.active === edge.id;
                const included = trace?.route.includes(edge.id);
                const failed = trace?.outage?.edges.has(edge.id);
                const change = highlights?.edges.get(edge.id);
                const color = change ? colors[change] : failed ? '#cb344c' : active ? '#4154bd' : included ? '#168476' : '#6c7d96';
                return {
                  id: edge.id, type: trace ? 'traffic' : undefined,
                  source: edge.source, target: edge.target, label: trace ? undefined : edge.label,
                  markerEnd: { type: MarkerType.ArrowClosed, color },
                  style: {
                    stroke: !trace && selectedId === edge.id ? '#4154bd' : color,
                    strokeWidth: change || failed || active || included || selectedId === edge.id ? 3 : 1.5,
                    strokeDasharray: failed ? '6 5' : edge.kind === 'association' ? '5 4' : undefined,
                    opacity: !failed && trace?.route.length && !included ? 0.32 : 1,
                  },
                };
              })}
              onNodesChange={onNodesChange} elementsSelectable={false} nodesDraggable={editable}
              nodesConnectable={editable} onNodeClick={(_event, node) => onSelect?.(node.id)}
              onEdgeClick={(_event, edge) => onEdgeSelect?.(edge.id)}
              onPaneClick={() => onSelect?.(null)}
              onNodeDragStop={(_event, node) => onMove?.(node.id, {
                x: Math.max(0, Math.round(node.position.x)),
                y: Math.max(0, Math.round(node.position.y)),
              })}
              onConnect={connection => onConnect?.(connection.source, connection.target)}
              fitView fitViewOptions={{ padding: 18, maxZoom: 1 }} minZoom={trace ? 0.025 : 0.1} maxZoom={1.8}
              aria-label={editable ? '構成図を編集' : 'AWS リソースの論理構成'}>
              <Background color="#c9d4e8" gap={18} />
              <Controls showInteractive={false} aria-label="構成図のズーム操作" />
            </ReactFlow>
          : <Center h="100%" p="lg"><Text c="dimmed">{emptyText ?? '部品を追加するか、Codex に構成案を相談してください。'}</Text></Center>}
      </Card>
    </TraceContext.Provider>
  );
}
