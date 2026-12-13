import { Alert, Badge, Button, Group, NativeSelect, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { isGroup } from '../../shared/architecture';
import { dependencyPaths, traceOrigins } from '../../shared/traffic';
import { RoutePlayer, type LabProps } from './route-player';
import { Lessons } from './lessons';
import { OutageLab } from './outage-lab';
import { NetworkLab } from './network-lab';
import { egressSources } from '../../shared/egress';
import { autoArrange } from './workspace-diagram';
import './traffic.css';

export function TrafficLab({ startNetwork, sample, ...props }: LabProps & { startNetwork?: boolean; sample?: boolean }) {
  const [mode, setMode] = useState<'flow' | 'network' | 'outage' | 'lessons'>(startNetwork ? 'network' : 'flow');
  return <Stack gap="sm">
    <Group justify="space-between">
      <Group gap="xs" role="group" aria-label="シミュレーションの種類">
        {(['flow', 'network', 'outage', 'lessons'] as const).map(key =>
          <Button key={key} aria-pressed={mode === key} variant={mode === key ? 'filled' : 'default'} onClick={() => setMode(key)}>
            {{ flow: '処理の流れ', network: 'IPv4 経路と料金', outage: '障害を試す', lessons: '学習課題' }[key]}
          </Button>)}
      </Group>
      <Badge variant="light" color="gray">シミュレーション ・ 保存なし</Badge>
    </Group>
    {mode === 'network' ? <NetworkLab {...props} sample={sample} sources={egressSources(props.graph)} /> : <DependencyLab {...props} lessons={mode === 'lessons'} outage={mode === 'outage'} />}
  </Stack>;
}

function DependencyLab({ graph, icons, focusId, outage, lessons }: LabProps & { outage: boolean; lessons: boolean }) {
  const senders = traceOrigins(graph);
  const [layout, setLayout] = useState(graph.positions.length || !senders.length ? graph : null);
  useEffect(() => {
    if (layout) return;
    let active = true;
    void autoArrange(graph).then(positions => {
      if (active) setLayout({ ...graph, positions });
    }).catch(() => { if (active) setLayout(graph); });
    return () => { active = false; };
  }, [graph, layout]);
  const connection = graph.connections.find(edge => edge.kind === 'dependency' && edge.id === focusId);
  const [source, setSource] = useState(() => connection?.source ?? senders.find(node => node.id === focusId)?.id ??
    graph.connections.find(edge => edge.kind === 'dependency' && edge.target === focusId)?.source ?? senders[0]?.id);
  const paths = dependencyPaths(graph, source);
  const [target, setTarget] = useState(() => connection?.target ?? (focusId && paths.has(focusId) ? focusId : [...paths.keys()].at(-1)));
  const path = target ? paths.get(target) : undefined;
  const destinations = graph.resources.filter(node => !isGroup(node.kind) && node.id !== source);
  if (!senders.length) return <Alert>通信をたどるには、部品どうしを「依存関係」で接続してください。関連付けは対象外です。</Alert>;
  if (!layout) return <Text>構成図を配置しています…</Text>;
  if (lessons) return <Lessons graph={layout} icons={icons} focusId={focusId} />;
  if (outage) return <OutageLab graph={layout} icons={icons} focusId={focusId} source={source}
    setSource={next => { setSource(next); setTarget([...dependencyPaths(graph, next).keys()].at(-1)); }} />;
  return <RoutePlayer key={JSON.stringify([source, target])} graph={layout} icons={icons} path={path ?? []}
    onTarget={id => { if (id && destinations.some(n => n.id === id)) setTarget(id); }}
    settings={<>
      <NativeSelect label="送信元" value={source} onChange={event => {
        const next = event.currentTarget.value;
        const reachable = dependencyPaths(graph, next);
        setSource(next);
        setTarget(target && reachable.has(target) ? target : [...reachable.keys()].at(-1));
      }} data={senders.map(node => ({ value: node.id, label: node.name }))} />
      <NativeSelect label="宛先の部品" value={target} onChange={event => setTarget(event.currentTarget.value)}
        data={destinations.map(n => ({ value: n.id, label: n.name + (paths.has(n.id) ? '' : '（経路なし）') }))} />
      <Text size="xs" c="dimmed">図の部品を選ぶと宛先が変わります。依存関係を矢印の向きにたどり、最短の一例を表示します。</Text>
    </>}
    note={path ? 'アプリの論理的な依存関係です。実際の実行順やネットワークの到達性は未評価です。'
      : 'この向きにたどれる依存関係がありません。接続の方向と種類を確認してください。'} />;
}
