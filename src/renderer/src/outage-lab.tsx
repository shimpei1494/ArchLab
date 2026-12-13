import { Badge, Button, Group, NativeSelect, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { outageChoices, simulateOutage } from '../../shared/outage';
import { traceOrigins } from '../../shared/traffic';
import { RoutePlayer, type LabProps } from './route-player';

const outcomes = {
  lost: { label: '経路消失', color: 'red' },
  alternate: { label: '別経路あり', color: 'indigo' },
  same: { label: '元の経路あり', color: 'teal' },
};

export function OutageLab({ graph, icons, focusId, source, setSource }: LabProps & {
  source: string; setSource: (value: string) => void;
}) {
  const choices = outageChoices(graph, source);
  const keyOf = (item: typeof choices[number]) => item.kind + '-' + item.id;
  const [failure, setFailure] = useState(() => {
    const choice = choices.find(c => c.id === focusId) ?? choices.find(c =>
      c.kind === 'node' && c.id !== source && graph.connections.some(e => e.kind === 'dependency' && e.source === c.id))
      ?? choices.find(c => c.kind === 'edge')!;
    return keyOf(choice);
  });
  const selected = choices.find(c => keyOf(c) === failure) ?? choices[0];
  const result = simulateOutage(graph, source, selected);
  const [target, setTarget] = useState<string>();
  const [after, setAfter] = useState(true);
  const item = result.targets.find(t => t.node.id === target) ??
    result.targets.find(t => t.status === 'alternate') ??
    result.targets.find(t => t.status === 'lost' && !result.nodes.has(t.node.id)) ??
    result.targets.find(t => t.status === 'lost') ?? result.targets[0];
  const names = new Map(graph.resources.map(n => [n.id, n.name]));
  const blocked = after && item.status === 'lost';
  const path = !after ? item.original : item.remaining ?? item.original.slice(0, item.original.indexOf(item.interruption!));
  const lost = result.targets.filter(t => t.status === 'lost').length;
  const alternate = result.targets.filter(t => t.status === 'alternate').length;
  function changeFailure(key: string) {
    setFailure(key);
    setTarget(undefined);
    setAfter(true);
  }
  function selectTarget(id: string | null) {
    if (result.targets.some(t => t.node.id === id)) setTarget(id!);
  }
  const note = !after ? '障害前の最短経路の一例を再生します。' : blocked
    ? names.get(item.interruption!.source) + ' → ' + names.get(item.interruption!.target) +
      ' が使えず、' + item.node.name + ' への別経路もありません。'
    : item.status === 'alternate' ? '元の経路が途切れても、図の依存関係をたどる別経路が残ります。'
    : '停止した箇所を通らずに元の経路をたどれます。';

  return <Stack gap="sm">
    <Group align="end">
      <NativeSelect label="障害の影響を調べる送信元" value={source} data={traceOrigins(graph).map(n => ({value:n.id,label:n.name}))}
        onChange={e => {
          const next = e.target.value;
          setSource(next);
          changeFailure(keyOf(outageChoices(graph, next).find(c => c.kind === 'edge')!));
        }} />
      <NativeSelect flex={1} label="停止する部品・接続" value={keyOf(selected)}
        data={choices.map(c => ({value:keyOf(c),label:c.label}))} onChange={e => changeFailure(e.target.value)} />
      <Group gap="xs">
        <Button variant={after ? 'default' : 'filled'} aria-pressed={!after} onClick={() => setAfter(false)}>障害前</Button>
        <Button variant={after ? 'filled' : 'default'} aria-pressed={after} onClick={() => setAfter(true)}>障害後</Button>
      </Group>
    </Group>
    <RoutePlayer key={JSON.stringify([source, failure, item.node.id, after])} graph={graph} icons={icons}
      path={path} blocked={blocked} outage={after ? result : undefined} onTarget={selectTarget} note={note}
      settings={<>
        <Text fw={650}>{names.get(source)} → {item.node.name}</Text>
        <Badge color={after ? outcomes[item.status].color : 'gray'}>{after ? outcomes[item.status].label : '障害前'}</Badge>
        <Text size="xs" c="dimmed">図か下の一覧から宛先を選択できます。赤い破線は停止した箇所です。</Text>
      </>} />
    <Text fw={650}>障害後の影響　{result.targets.length} 件中 {lost} 件の経路が消失 ・ {alternate} 件は別経路あり</Text>
    <div className="impact-targets">
      {result.targets.map(t => <button key={t.node.id} aria-pressed={t.node.id === item.node.id} onClick={() => selectTarget(t.node.id)}>
        <Badge color={outcomes[t.status].color} variant="light">{outcomes[t.status].label}</Badge>
        <Text component="div" size="sm" mt={4}>{t.node.name}</Text>
      </button>)}
    </div>
    <Text size="sm" c="dimmed">障害前に送信元からたどれた宛先だけを集計します。VPC やサブネットの停止は中の部品も停止させます。
      図の矢印のつながりを判定します。実際の可用性、処理の代替可否や自動切り替えは未評価です。</Text>
  </Stack>;
}
