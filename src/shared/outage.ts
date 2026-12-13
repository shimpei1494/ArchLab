import { type ArchitectureGraph, type Resource } from './architecture';
import { dependencyPaths } from './traffic';

export type Outage = { kind: 'node' | 'edge'; id: string };

export function simulateOutage(graph: ArchitectureGraph, source: string, outage: Outage) {
  const nodes = new Set<string>();
  const edges = new Set<string>();
  if (outage.kind === 'node') {
    nodes.add(outage.id);
    // A disabled network boundary includes all nested subnets and resources.
    for (const parent of nodes) {
      for (const node of graph.resources) if (node.parentId === parent) nodes.add(node.id);
    }
  }
  for (const edge of graph.connections) {
    if (edge.kind === 'dependency' && (nodes.has(edge.source) || nodes.has(edge.target) ||
      (outage.kind === 'edge' && edge.id === outage.id))) edges.add(edge.id);
  }
  const before = dependencyPaths(graph, source);
  const after = dependencyPaths({ ...graph, connections: graph.connections.filter(e => !edges.has(e.id)) }, source);
  const targets = graph.resources.filter(n => before.has(n.id)).map(node => {
    const original = before.get(node.id)!;
    const remaining = after.get(node.id);
    const interruption = original.find(edge => edges.has(edge.id));
    const status = !remaining ? 'lost' as const : interruption ? 'alternate' as const : 'same' as const;
    return { node, status, original, remaining, interruption };
  });
  return { nodes, edges, targets };
}

export function outageChoices(graph: ArchitectureGraph, source: string) {
  const names = new Map(graph.resources.map(n => [n.id, n.name]));
  const paths = dependencyPaths(graph, source);
  const relevant = new Set([source, ...paths.keys()]);
  for (const id of relevant) {
    const parent = graph.resources.find(r => r.id === id)?.parentId;
    if (parent) relevant.add(parent);
  }
  const nodeChoice = (node: Resource) => ({ kind: 'node' as const, id: node.id, label: '部品 ・ ' + node.name });
  return [
    ...graph.resources.filter(n => relevant.has(n.id)).map(nodeChoice),
    ...graph.connections.filter(e => e.kind === 'dependency' && (e.source === source || paths.has(e.source)))
      .map(e => ({ kind: 'edge' as const, id: e.id,
        label: '接続 ・ ' + names.get(e.source) + ' → ' + names.get(e.target) + '（' + e.label + '）' })),
  ];
}
