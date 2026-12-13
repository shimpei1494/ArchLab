import { Alert, Button, Card, Group, Stack, Text } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import type { Connection, ResourceIcons, WorkspaceArchitecture } from '../../shared/architecture';
import { WorkspaceDiagram, type Trace } from './workspace-diagram';

export type LabProps = { graph: WorkspaceArchitecture; icons?: ResourceIcons; focusId?: string | null };

export function RoutePlayer({ graph, icons, path, settings, note, blocked, onTarget, routing, outage, children }: LabProps & {
  path: Connection[];
  settings: ReactNode;
  routing?: boolean;
  outage?: Trace['outage'];
  children?: ReactNode;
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
      <WorkspaceDiagram architecture={graph} icons={icons} routing={routing} editable={false}
        selectedId={active?.source ?? path.at(-1)?.target} onSelect={onTarget}
        trace={{ outage, route: path.map(edge => edge.id), active: active?.id, playing, sequence,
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
      {children}
    </div>
    <Card withBorder padding="md">
      <Stack gap="sm">
        {settings}
        {!routing && <ol className="traffic-steps" aria-label="通信ステップ">
          {path.map((edge, index) =>
            <li key={edge.id}>
              <button type="button" aria-current={index === step ? 'step' : undefined} onClick={() => move(index)}>
                <span>{index < step ? '✓' : index + 1}</span>
                <div>{names.get(edge.source)} → {names.get(edge.target)}<small>{edge.label}</small></div>
              </button>
            </li>)}
        </ol>}
        <Alert title={routing ? blocked ? 'ルートなし' : 'ルートあり' : undefined} color={blocked || !path.length ? 'orange' : 'indigo'}>{note}</Alert>
      </Stack>
    </Card>
  </div>;
}
