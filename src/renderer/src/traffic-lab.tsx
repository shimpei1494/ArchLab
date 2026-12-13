import { Alert, Badge, Button, Card, Group, NativeSelect, Stack, Text, Title } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import { isGroup, type Connection, type ResourceIcons, type WorkspaceArchitecture } from '../../shared/architecture';
import { dependencyPaths, traceOrigins } from '../../shared/traffic';
import { WorkspaceDiagram } from './workspace-diagram';
import './traffic.css';

export type LabProps = { graph: WorkspaceArchitecture; icons?: ResourceIcons; focusId?: string | null };

export function TrafficLab(props: LabProps) {
  return <Stack gap="sm">
    <Group justify="space-between">
      <Title order={2}>通信をたどる</Title>
      <Badge variant="light" color="gray">シミュレーション ・ 保存なし</Badge>
    </Group>
    <DependencyLab {...props} />
  </Stack>;
}

function DependencyLab({ graph, icons, focusId }: LabProps) {
  const senders = traceOrigins(graph);
  const [source, setSource] = useState(() => senders.find(node => node.id === focusId)?.id ?? senders[0]?.id);
  const paths = dependencyPaths(graph, source);
  const [target, setTarget] = useState(() => focusId && paths.has(focusId) ? focusId : [...paths.keys()].at(-1));
  const path = target ? paths.get(target) : undefined;
  const destinations = graph.resources.filter(node => !isGroup(node.kind) && node.id !== source);
  if (!senders.length) return <Alert>通信をたどるには、部品どうしを「依存関係」で接続してください。関連付けは対象外です。</Alert>;
  return <RoutePlayer key={JSON.stringify([source, target])} graph={graph} icons={icons} path={path ?? []}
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

export function RoutePlayer({ graph, icons, path, settings, note, blocked, onTarget }: LabProps & {
  path: Connection[];
  settings: ReactNode;
  note: string;
  blocked?: boolean;
  onTarget?: (id: string | null) => void;
}) {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sequence, setSequence] = useState(0);
  const active = path[step];
  const names = new Map(graph.resources.map(n => [n.id, n.name]));
  function move(index: number, play = false) {
    setSequence(value => value + 1);
    setStep(index);
    setPlaying(play && index < path.length);
  }
  const done = step === path.length;
  const status = !path.length ? '経路なし' : done ? blocked ? 'ここで停止' : '到着' : active.label;
  return <div className="traffic-grid">
    <div className="traffic-stage">
      <WorkspaceDiagram architecture={graph} icons={icons} editable={false}
        selectedId={active?.source ?? path.at(-1)?.target} onSelect={onTarget}
        trace={{ route: path.map(edge => edge.id), active: active?.id, playing, sequence,
          advance: () => move(step + 1, true) }} />
      <Group className="traffic-controls" justify="space-between">
        <Group gap="xs">
          <Button size="sm" disabled={!path.length} onClick={() => done ? move(0, true) : setPlaying(!playing)}>
            {done && path.length ? 'もう一度再生' : playing ? '一時停止' : '通信を再生'}
          </Button>
          <Button variant="default" disabled={step === 0} onClick={() => move(step - 1)}>前へ</Button>
          <Button variant="default" disabled={done} onClick={() => move(step + 1)}>次へ</Button>
        </Group>
        <Text role="status" size="sm" fw={600} c={done && blocked ? 'orange' : 'indigo'}>
          {path.length > 0 && `${Math.min(step + 1, path.length)} / ${path.length}　`}{status}
        </Text>
      </Group>
    </div>
    <Card withBorder padding="md">
      <Stack gap="sm">
        {settings}
        <ol className="traffic-steps" aria-label="通信ステップ">
          {path.map((edge, index) =>
            <li key={edge.id}>
              <button type="button" aria-current={index === step ? 'step' : undefined} onClick={() => move(index)}>
                <span>{index < step ? '✓' : index + 1}</span>
                <div>{names.get(edge.source)} → {names.get(edge.target)}<small>{edge.label}</small></div>
              </button>
            </li>)}
        </ol>
        <Alert color={blocked || !path.length ? 'orange' : 'indigo'}>{note}</Alert>
      </Stack>
    </Card>
  </div>;
}
