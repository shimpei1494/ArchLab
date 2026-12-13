import { createWorkspace, type Connection, type Resource } from '../../shared/architecture';
import { routesFor, type EgressPlan, type EgressScope } from '../../shared/egress';
import type { Destination } from '../../shared/network-simulation';

// Diagram-only nodes represent the simulated subnet's route choices. They never
// enter the workspace draft, and their IDs are local to this projection.
export function egressDiagram(region: string, scope: EgressScope, plan: EgressPlan, selected: Destination) {
  const graph = createWorkspace(region);
  const routes = routesFor(plan, scope.origin.localCidr);
  function add(id: string, name: string, purpose: string, col: number, row: number, kind: Resource['kind'] = 'aws-service') {
    graph.resources.push({ id, kind, name, purpose, parentId: null, settings: [] });
    graph.positions.push({ id, x: col * 162, y: row * 144 });
  }
  add('source', scope.origin.source.name, '送信元', 0, 0.5, 'ec2');
  add('table', 'ルートテーブル', '送信側 IPv4', 1, 0.5);
  if (plan.endpointAssociated) add('endpoint', 'Gateway Endpoint', 'DynamoDB', 2.5, 0);
  if (plan.natProvisioned) {
    add('nat', 'NAT Gateway', plan.natDefaultRoute ? '既定ルート' : '経路なし・稼働中', 2, 1);
    add('igw', 'Internet Gateway', 'IGW', 3, 1);
  }
  add('dynamodb', scope.database.name, routes.dynamodb.via === 'blocked' ? '到達不可' : '同一リージョン', 4, 0, 'dynamodb');
  if (scope.internet) add('internet', scope.internet.name, routes.internet.via === 'blocked' ? '到達不可' : '公開 HTTPS', 4, 1, 'external');

  const path: Connection[] = [];
  function draw(destination: Destination) {
    let source = 'source';
    function hop(target: string, label: string) {
      const edge: Connection = { id: source + '-' + target, kind: 'dependency', source, target, label };
      if (!graph.connections.some(e => e.id === edge.id)) graph.connections.push(edge);
      if (selected === destination) path.push(edge);
      source = target;
    }
    hop('table', '宛先を照合');
    const via = routes[destination].via;
    if (via === 'blocked') return;
    if (via === 'endpoint') hop('endpoint', 'サービス固有の経路');
    else {
      hop('nat', '既定ルート');
      hop('igw', 'パブリックサブネットから送信');
    }
    hop(destination, destination === 'internet' ? '公開 HTTPS へ' : 'DynamoDB へ');
  }
  draw('dynamodb');
  if (scope.internet) draw('internet');
  return { graph, path, result: routes[selected] };
}
