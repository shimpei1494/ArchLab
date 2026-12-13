import { resourceCatalog, type Connection, type Resource, type WorkspaceArchitecture } from './architecture';

export function designDiff(base: WorkspaceArchitecture, proposed: WorkspaceArchitecture, positions = false) {
  function changes<T extends { id: string }>(before: T[], after: T[], describe: (value: T, graph: WorkspaceArchitecture) => string) {
    const previous = new Map(before.map(value => [value.id, value]));
    const next = new Map(after.map(value => [value.id, value]));
    return [
      ...after.flatMap(value => {
        const old = previous.get(value.id);
        if (!old) return [`追加　${describe(value, proposed)}`];
        return JSON.stringify(old) === JSON.stringify(value) ? [] : [`変更　${describe(old, base)} → ${describe(value, proposed)}`];
      }),
      ...before.filter(value => !next.has(value.id)).map(value => `削除　${describe(value, base)}`),
    ];
  }
  function label(graph: WorkspaceArchitecture, id: string) {
    const name = graph.resources.find(n => n.id === id)?.name;
    return graph.resources.filter(n => n.name === name).length > 1 ? name + ' [' + id + ']' : name;
  }
  function describeResource(node: Resource, graph: WorkspaceArchitecture) {
    const definition = resourceCatalog[node.kind];
    const details = [
      ...(node.name === definition.label ? [] : [definition.label]),
      ...(node.purpose ? [node.purpose] : []),
      ...(node.parentId ? [`所属 ${label(graph, node.parentId)}`] : []),
      ...node.settings.map(field => `${definition.settings.find(option => option.key === field.key)?.label ?? field.key} ${field.value}`),
    ];
    const name = label(graph, node.id) ?? node.name;
    return details.length ? `${name}（${details.join('、')}）` : name;
  }
  function describeEdge(edge: Connection, graph: WorkspaceArchitecture) {
    return `${label(graph, edge.source)} → ${label(graph, edge.target)}（${edge.label}・${edge.kind === 'association' ? '関連付け' : '依存関係'}）`;
  }
  return [
    ...(base.region !== proposed.region ? [`リージョン　${base.region} → ${proposed.region}`] : []),
    ...changes(base.resources, proposed.resources, describeResource),
    ...changes(base.connections, proposed.connections, describeEdge),
    ...(positions ? changes(base.positions, proposed.positions, (p, graph) =>
      `配置　${label(graph, p.id)} (${p.x}, ${p.y})`) : []),
  ];

}
