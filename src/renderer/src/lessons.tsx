import { Alert, Badge, Button, Card, Group, Radio, Stack, Text, Title } from '@mantine/core';
import { useMemo, useState } from 'react';
import type { Connection, WorkspaceArchitecture } from '../../shared/architecture';
import { egressSources, estimateNat, presets, rates } from '../../shared/egress';
import { simulateOutage } from '../../shared/outage';
import { dependencyPaths, traceOrigins } from '../../shared/traffic';
import { egressDiagram } from './egress-diagram';
import { usd } from './nat-cost';
import { RoutePlayer, type LabProps } from './route-player';
import { WorkspaceDiagram, type Trace } from './workspace-diagram';

type Question = {
  topic: string;
  prompt: string;
  options: string[];
  correct: string;
  explanation: string;
  graph: WorkspaceArchitecture;
  path: Connection[];
  outage?: Trace['outage'];
  blocked?: boolean;
  routing?: boolean;
};

function questions(graph: WorkspaceArchitecture, focus?: string | null) {
  const cards: Question[] = [];
  const names = new Map(graph.resources.map(n => [n.id, n.name]));
  const senders = traceOrigins(graph);
  const preferred = senders.find(n => n.id === focus);
  const origins = preferred ? [preferred, ...senders.filter(n => n !== preferred)] : senders;
  // Ask about the longest of the shortest paths so that intermediate
  // dependencies are included when the user's diagram has them.
  for (const source of origins.slice(0, 4)) {
    const original = [...dependencyPaths(graph, source.id).values()].at(-1)!;
    const stop = original[0].target;
    const target = original.at(-1)!.target;
    const result = simulateOutage(graph, source.id, { kind:'node', id:stop });
    const item = result.targets.find(t => t.node.id === target)!;
    const remaining = item.remaining;
    const sequence = (path: Connection[]) => [source.name, ...path.map(e => names.get(e.target))].join(' → ');
    const options = ['別の経路が残る', '経路がなくなる'];
    cards.push({
      topic: '障害の影響',
      prompt: names.get(stop) + ' を停止すると、' + source.name + ' から ' + names.get(target) +
        ' へ図の矢印をたどれる経路はどうなりますか？',
      graph, path: remaining ?? [], outage: result, blocked: !remaining,
      options, correct: remaining ? options[0] : options[1],
      explanation: '元の経路は ' + sequence(original) + ' です。' +
        (remaining ? '停止後も ' + sequence(remaining) + ' が残ります。自動切り替えの可否は未評価です。'
          : '最初の接続が途切れ、同じ宛先への別経路もありません。') +
        ' 障害後に経路を失う宛先は ' + result.targets.filter(t => t.status === 'lost').length + ' 件です。',
    });
  }

  const sources = egressSources(graph);
  const origin = sources.find(s => s.source.id === focus || s.targets.some(n => n.id === focus)) ?? sources[0];
  if (!origin) return cards;
  const database = origin.databases.find(n => n.id === focus) ?? origin.databases[0];
  const internet = origin.external[0] ?? { id:'example', name:'仮想の外部 API', kind:'external' as const,
    parentId:null, purpose:'', settings:[] };
  const scope = { origin, database, internet };
  const endpoint = egressDiagram(graph.region, scope, presets[1], 'dynamodb');
  const external = egressDiagram(graph.region, scope, presets[2], 'internet');
  const options = ['NAT Gateway', 'DynamoDB Gateway Endpoint', '一致するルートなし'];
  const conditions = 'プライベートサブネットの ' + origin.source.name + ' から、';
  cards.splice(1, 0, {
    topic: 'ルートの優先順位',
    prompt: conditions + '同じリージョンの ' + database.name +
      ' に送信します。DynamoDB Gateway Endpoint と NAT への既定ルートがある場合、どのルートが選ばれますか？',
    options, correct: endpoint.result.matched?.target ?? options[2], explanation: endpoint.result.reason,
    graph:endpoint.graph, path:endpoint.path, routing:true,
  }, {
    topic: 'NAT の削除',
    prompt: conditions + internet.name + ' へ公開 HTTPS で送信します。DynamoDB Gateway Endpoint だけを残し、NAT と既定ルートを削除しました。どのルートが使えますか？',
    options, correct: external.result.matched?.target ?? options[2],
    explanation: '公開 HTTPS の宛先は DynamoDB のプレフィックスリストに含まれません。' + external.result.reason,
    graph:external.graph, path:external.path, routing:true, blocked:!external.result.matched,
  });

  const usage = { hours:730, dynamodb:1000, internet:100 };
  const cost = estimateNat(graph.region, usage, presets[1], true);
  const rate = rates.get(graph.region);
  if (rate && cost.status === 'ok' && cost.saving !== null) cards.splice(3, 0, {
    topic: '月額の変化',
    prompt: graph.region + ' で NAT を月 730 時間稼働します。' + database.name + ' 宛ての月 1,000 GB だけを同一リージョンの Gateway Endpoint に切り替え、' +
      internet.name + ' 宛ての 100 GB は NAT を使い続けます。NAT 料金は月いくら減りますか？',
    options: [usd(cost.baseline), usd(cost.saving), usd(cost.subtotal)],
    correct: usd(cost.saving),
    explanation: '処理料の差は 1,000 GB × ' + usd(rate.gb) + ' です。時間料金 ' + usd(cost.hourly) +
      ' と外部通信の処理料 ' + usd(cost.internet) + ' は残るため、小計は ' + usd(cost.baseline) + ' から ' + usd(cost.subtotal) + ' になります。',
    graph:endpoint.graph, path:endpoint.path, routing:true,
  });
  return cards;
}

export function Lessons({ graph, icons, focusId }: LabProps) {
  const cards = useMemo(() => questions(graph, focusId), [graph, focusId]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [choice, setChoice] = useState('');
  const card = cards[index];
  const score = answers.filter((answer, i) => answer === cards[i].correct).length;
  if (!card) return <Card withBorder padding="xl">
    <Stack align="center">
      <Title order={3}>{cards.length} 問中 {score} 問正解</Title>
      {cards.map((q, i) => <Text key={i}>{answers[i] === q.correct ? '○' : '×'}　{q.topic}　{q.correct}</Text>)}
      <Button onClick={() => { setIndex(0); setAnswers([]); }}>もう一度挑戦</Button>
    </Stack>
  </Card>;
  const answered = answers[index] !== undefined;
  const header = <Group justify="space-between">
    <Badge variant="light">{index + 1} / {cards.length}　{card.topic}</Badge>
    <Text size="sm" c="dimmed">正解 {score} 問</Text>
  </Group>;
  if (answered) return <RoutePlayer key={index} graph={card.graph} path={card.path} icons={icons}
    outage={card.outage} routing={card.routing} blocked={card.blocked} note={card.explanation}
    settings={<>
      {header}
      <Alert color={choice === card.correct ? 'teal' : 'orange'} title={choice === card.correct ? '正解です' : 'もう一歩です'}>
        回答　{choice}<br />正解　{card.correct}
      </Alert>
      <Text size="sm">{card.prompt}</Text>
      <Button onClick={() => { setChoice(''); setIndex(index + 1); }}>
        {index + 1 === cards.length ? '結果を見る' : '次の課題'}
      </Button>
    </>} />;
  return <div className="traffic-grid">
    <WorkspaceDiagram architecture={graph} icons={icons} editable={false} />
    <Card withBorder>
      <Stack>
        {header}
        <Text fw={600}>{card.prompt}</Text>
        {card.topic === '月額の変化' && <Text size="sm">NAT 単価　{usd(rates.get(graph.region)!.gb)} / GB ・ {usd(rates.get(graph.region)!.hour)} / 時間</Text>}
        <Radio.Group value={choice} onChange={setChoice} label="予想を選択">
          <Stack gap="xs" mt="sm">
            {card.options.map(option => <Radio key={option} value={option} label={option} />)}
          </Stack>
        </Radio.Group>
        <Button disabled={!choice} onClick={() => setAnswers([...answers, choice])}>答えと理由を確認</Button>
      </Stack>
    </Card>
  </div>;
}
