import { Alert, Badge, Button, Card, Group, Stack, Text, Textarea, Title } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { maxQuestionLength, type ConversationTurn } from '../../shared/codex';
import type { Project } from '../../shared/project';
import { codexFailureMessage } from './codex-notice';

const dateTime = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });

export function Conversation({ project }: { project: Project }) {
  const [turns, setTurns] = useState<ConversationTurn[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [draft, setDraft] = useState('');
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [preview, setPreview] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const { id: projectId } = project;

  useEffect(() => {
    let active = true;
    void window.codex.conversation(projectId).then(entries => {
      if (active) setTurns(entries);
    }).catch(() => {
      if (active) setLoadFailed(true);
    });
    return () => { active = false; };
  }, [projectId, loadAttempt]);

  useEffect(() => {
    const unsubscribe = window.codex.onConversationPreview(setPreview);
    return () => {
      unsubscribe();
      void window.codex.cancelConversation().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const element = transcript.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [turns, pendingQuestion, preview]);

  async function ask() {
    const question = draft.trim();
    if (!question || question.length > maxQuestionLength || pendingQuestion || turns === null) return;
    setPendingQuestion(question);
    setPreview('');
    setNotice(null);
    try {
      const result = await window.codex.ask({ projectId, question });
      if (result.status === 'completed') {
        setTurns([...turns, result.turn]);
        setDraft('');
      } else setNotice(codexFailureMessage(result, '回答を生成'));
    } catch {
      setNotice('Codex で回答を生成できませんでした。');
    } finally {
      setPendingQuestion(null);
      setPreview('');
    }
  }

  return (
    <Stack gap="lg">
      <div className="page-heading">
        <Group justify="space-between" align="start">
          <Title order={1}>Codex との会話</Title>
          <Badge variant="outline" color="gray">Revision {project.revisions[0].id}</Badge>
        </Group>
        <Text mt="xs" c="dimmed">{project.name}</Text>
      </div>
      {loadFailed ? (
        <Alert color="red" title="会話履歴を取得できませんでした。">
          <Button mt="sm" variant="default" onClick={() => {
            setLoadFailed(false);
            setLoadAttempt(loadAttempt + 1);
          }}>再試行</Button>
        </Alert>
      ) : turns === null ? <Text role="status">会話履歴を読み込み中…</Text>
        : turns.length === 0 && !pendingQuestion ? <Text c="dimmed">このプロジェクトには会話履歴がありません。</Text>
        : (
          <div ref={transcript} className="conversation-transcript" role="region" aria-label="会話履歴" tabIndex={0}>
            <Stack gap="md">
              {turns.map(turn => <Exchange key={turn.id} question={turn.question} answer={turn.answer} turn={turn} />)}
              {pendingQuestion && <Exchange question={pendingQuestion} answer={preview} />}
            </Stack>
          </div>
        )}
      <Card withBorder padding="lg" component="form" onSubmit={event => { event.preventDefault(); void ask(); }}>
        <Stack gap="sm">
          <Textarea label="質問" description="保存済みの AWS 構成と直近の会話を添えて Codex に送信します。"
            placeholder="例　この構成で AWS WAF を有効にすると何が変わりますか？"
            autosize minRows={3} maxRows={6} maxLength={maxQuestionLength} value={draft}
            onChange={event => setDraft(event.currentTarget.value)} disabled={pendingQuestion !== null} />
          {notice && <Alert role="status">{notice}</Alert>}
          <Group justify="flex-end">
            {pendingQuestion ? <Button type="button" variant="default" onClick={() => {
              void window.codex.cancelConversation().catch(() => setNotice('生成を停止できませんでした。'));
            }}>回答を停止</Button>
              : <Button type="submit" disabled={turns === null || !draft.trim()}>送信</Button>}
          </Group>
        </Stack>
      </Card>
    </Stack>
  );
}

function Exchange({ question, answer, turn }: { question: string; answer: string; turn?: ConversationTurn }) {
  return (
    <Card withBorder padding="lg" component="article">
      <Stack gap="md">
        <div>
          <Group gap="sm" mb={4}>
            <Text size="sm" fw={700}>あなた</Text>
            {turn && <>
              <Badge variant="light" color="gray">Revision {turn.revisionId}</Badge>
              <Text component="time" dateTime={turn.createdAt} c="dimmed" size="sm">
                {dateTime.format(new Date(turn.createdAt))}
              </Text>
            </>}
          </Group>
          <Text className="conversation-text">{question}</Text>
        </div>
        <div>
          <Text size="sm" fw={700} c="indigo" mb={4}>Codex</Text>
          {!turn && <Text size="sm" c="dimmed" role="status">回答を生成中…</Text>}
          {answer && <Text className="conversation-text">{answer}</Text>}
        </div>
      </Stack>
    </Card>
  );
}
