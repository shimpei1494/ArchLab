import type { ArchitectureGraph, Connection } from './architecture';

// Shortest directed dependency paths, with ties resolved by the order of the
// connections in the project. Association edges do not carry requests.
export function dependencyPaths(graph: ArchitectureGraph, source: string) {
  const paths = new Map<string, Connection[]>();
  const queue = [source];
  for (const id of queue) {
    for (const edge of graph.connections) {
      if (edge.kind !== 'dependency' || edge.source !== id || edge.target === source || paths.has(edge.target)) continue;
      paths.set(edge.target, [...(paths.get(id) ?? []), edge]);
      queue.push(edge.target);
    }
  }
  return paths;
}

export function traceOrigins(graph: ArchitectureGraph) {
  const senders = new Set(graph.connections.filter(edge => edge.kind === 'dependency').map(edge => edge.source));
  return graph.resources.filter(node => senders.has(node.id));
}
