import { expect, test } from '@playwright/test';
import { egressSources, estimateNat, presets, routesFor } from '../src/shared/egress';
import { asWorkspace, initialArchitecture } from '../src/shared/project';

test('the simulation scope comes from outgoing dependencies and the containing VPC', () => {
  const graph = asWorkspace(initialArchitecture);
  const ec2 = graph.resources.find(n => n.kind === 'ec2')!;
  ec2.parentId = 'private';
  graph.resources.push(
    { ...ec2, id: 'vpc', kind: 'vpc', name: 'Lab', parentId: null, settings: [{key:'cidr',value:'172.16.0.0/16'}] },
    { ...ec2, id: 'private', kind: 'subnet', name: 'Workers', parentId: 'vpc', settings: [] },
    { ...ec2, id: 'notify', kind: 'external', name: 'Notification', parentId: null, settings: [] },
  );
  graph.connections.push({ id:'notify-call', kind:'dependency', source: ec2.id, target:'notify', label:'notify' });
  const [origin] = egressSources(graph);
  expect(origin.external.map(n => n.id)).toEqual(['notify']);
  expect(origin.localCidr).toBe('172.16.0.0/16');
  expect(origin.subnet?.name).toBe('Workers');
  graph.connections.find(edge => edge.target === 'dynamodb')!.kind = 'association';
  expect(egressSources(graph)).toEqual([]);
});

test('routes and monthly subtotals follow the same NAT provisioning and route settings', () => {
  const usage = { hours: 730, dynamodb: 1000, internet: 100 };
  const estimate = (plan: typeof presets[number], includeInternet = true) =>
    estimateNat('us-east-2', usage, plan, includeInternet);
  const [a,b,c] = presets;
  expect(estimate(a)).toMatchObject({ hourly:32850, database:45000, internet:4500, subtotal:82350, saving:0 });
  expect(estimate(b)).toMatchObject({ hourly:32850, database:0, internet:4500, subtotal:37350, saving:45000 });
  expect(estimate(c)).toMatchObject({ hourly:0, subtotal:0, saving:null });
  expect(estimate(c,false)).toMatchObject({ saving:77850 });
  expect(estimate({ ...b, natDefaultRoute:false })).toMatchObject({ subtotal:32850, saving:null });
  expect(estimateNat('ap-northeast-1', usage, b, true)).toMatchObject({ subtotal:51460, saving:62000 });
  expect(estimateNat('us-west-2', usage, b, true).status).toBe('unsupported');
  for (const hours of [NaN, 0, 745, Infinity, 1.5]) {
    expect(estimateNat('us-east-2', {...usage, hours}, a, false).status).toBe('invalid');
  }
  for (const dynamodb of [-1, 1000001, NaN, 1.5]) {
    expect(estimateNat('us-east-2', {...usage, dynamodb}, a, false).status).toBe('invalid');
  }
  for (const endpointAssociated of [true,false]) {
    for (const natProvisioned of [true,false]) {
      for (const natDefaultRoute of [true,false]) {
        const result = routesFor({endpointAssociated, natProvisioned, natDefaultRoute});
        const via = natProvisioned && natDefaultRoute ? 'nat' : 'blocked';
        expect(result.internet.via).toBe(via);
        expect(result.dynamodb.via).toBe(endpointAssociated ? 'endpoint' : via);
      }
    }
  }
});
