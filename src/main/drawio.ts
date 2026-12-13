import { create } from 'xmlbuilder2';
import { diagramNodes, isGroup, resourceCatalog, type WorkspaceArchitecture } from '../shared/architecture';

export function encodeDrawio(name: string, architecture: WorkspaceArchitecture) {
  const xml = create({ version: '1.0', encoding: 'UTF-8' });
  const pageName = name.replace(/[\x00-\x1f\ud800-\udfff\ufffe\uffff]/gu, ' ').trim() || 'AWS 構成図';
  const root = xml.ele('mxfile').ele('diagram', { name: pageName }).ele('mxGraphModel').ele('root');
  root.ele('mxCell', { id: '0' });
  root.ele('mxCell', { id: '1', parent: '0' });
  const parents = new Map(architecture.resources.map(resource => [resource.id, resource.parentId]));
  function ancestors(id: string) {
    const result: string[] = [];
    for (let parent = parents.get(id); parent; parent = parents.get(parent)) result.push(parent);
    return result;
  }
  for (const { resource, position, width, height } of diagramNodes(architecture)) {
    const definition = resourceCatalog[resource.kind];
    const style = isGroup(resource.kind)
      ? `html=0;container=1;collapsible=0;fillColor=none;strokeColor=${definition.color};verticalAlign=top;align=left;spacing=12;dashed=1;`
      : definition.stencil
        ? `shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.${definition.stencil};fillColor=${definition.color};strokeColor=#ffffff;verticalLabelPosition=bottom;verticalAlign=top;html=0;whiteSpace=wrap;`
        : 'rounded=1;whiteSpace=wrap;html=0;fillColor=#eef2fa;strokeColor=#536781;';
    const usesIcon = !isGroup(resource.kind) && !!definition.stencil;
    root.ele('mxCell', {
      id: `resource-${resource.id}`,
      parent: resource.parentId ? `resource-${resource.parentId}` : '1',
      vertex: '1',
      value: resource.name,
      style,
    }).ele('mxGeometry', {
      x: position.x + (usesIcon ? (width - 54) / 2 : 0), y: position.y,
      width: usesIcon ? 54 : width, height: usesIcon ? 54 : height, as: 'geometry',
    });
  }
  for (const edge of architecture.connections) {
    const style = 'edgeStyle=orthogonalEdgeStyle;endArrow=block;endFill=1;html=0;'
      + (edge.kind === 'association' ? 'dashed=1;' : '');
    const targetParents = new Set(ancestors(edge.target));
    const group = ancestors(edge.source).find(parent => targetParents.has(parent));
    root.ele('mxCell', {
      id: `connection-${edge.id}`, parent: group ? `resource-${group}` : '1', edge: '1', style, value: edge.label,
      source: `resource-${edge.source}`, target: `resource-${edge.target}`,
    }).ele('mxGeometry', { relative: '1', as: 'geometry' });
  }
  return xml.end({ prettyPrint: true });
}
