import { Accordion, Alert, Badge, Code, Group, Stack, Text, Title } from '@mantine/core';
import { useEffect, useState } from 'react';
import type { FormGeneration } from '../../shared/codex';

const dateTime = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });

export function GenerationHistory({ projectId }: { projectId: number }) {
  const [history, setHistory] = useState<FormGeneration[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void window.codex.history(projectId).then(entries => {
      if (active) setHistory(entries);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [projectId]);

  return (
    <Stack component="section" aria-labelledby="generation-history-heading" gap="sm">
      <Title id="generation-history-heading" order={2}>Codex 生成履歴</Title>
      {failed ? <Alert color="red">生成履歴を取得できませんでした。</Alert>
        : history === null ? <Text c="dimmed" role="status">生成履歴を読み込み中…</Text>
        : history.length === 0 ? <Text c="dimmed">このプロジェクトには生成履歴がありません。</Text>
        : (
          <Accordion variant="separated">
            {history.map(entry => (
              <Accordion.Item key={entry.id} value={String(entry.id)}>
                <Accordion.Control>
                  <Group>
                    <Text size="sm" fw={600}>WAF フォーム定義</Text>
                    <Badge variant="light" color="gray">Revision {entry.revisionId}</Badge>
                    <Text component="time" dateTime={entry.createdAt} size="sm" c="dimmed">
                      {dateTime.format(new Date(entry.createdAt))}
                    </Text>
                  </Group>
                </Accordion.Control>
                <Accordion.Panel><Code block>{entry.source}</Code></Accordion.Panel>
              </Accordion.Item>
            ))}
          </Accordion>
        )}
    </Stack>
  );
}
