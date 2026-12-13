import { Alert, Badge, Button, Card, Group, Stack, Text, Textarea, Title } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { maxDesignQuestionLength, maxQuestionLength, type ArchitectureProposal, type ConversationTurn } from '../../shared/codex';
import { projectContext, type Project } from '../../shared/project';
import { codexFailureMessage } from './codex-notice';

const dateTime = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });

export function Conversation({ project, onProposal }: {
  project: Project;
  onProposal?: (proposal: ArchitectureProposal | null) => void;
}) {
  const [turns, setTurns] = useState<ConversationTurn[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [draft, setDraft] = useState('');
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [preview, setPreview] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const { id: projectId } = project;
  const context = projectContext(project);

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

  async function ask(mode: 'explain' | 'design') {
    const question = draft.trim();
    const limit = mode === 'design' ? maxDesignQuestionLength : maxQuestionLength;
    if (!question || question.length > limit || pendingQuestion || turns === null) return;
    setPendingQuestion(question);
    setPreview('');
    setNotice(null);
    if (mode === 'design') onProposal?.(null);
    try {
      const result = await window.codex.ask({ projectId, question, mode, version: context.version });
      if (result.status === 'completed') {
        setTurns([...turns, result.turn]);
        setDraft('');
        if (result.proposal) onProposal?.(result.proposal);
      } else if (result.status === 'stale') {
        setNotice('構成が更新されました。表示中の構成を確認してから再送信してください。');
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
          <Title order={onProposal ? 2 : 1}>Codex との会話</Title>
          <Badge variant="outline" color="gray">Revision {project.revisions[0].id}</Badge>
        </Group>
        {!onProposal && <Text mt="xs" c="dimmed">{project.name}</Text>}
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
      <Card withBorder padding="lg" component="form" onSubmit={event => {
        event.preventDefault();
        void ask(onProposal ? 'design' : 'explain');
      }}>
        <Stack gap="sm">
          <Textarea label="質問" description={`${project.draft ? '表示中の下書き' : '保存済みの構成'}（Revision ${context.revisionId}）と直近の会話を Codex に送信します。`}
            placeholder={onProposal ? '例　写真共有アプリを作りたい。画像を保存し、サムネイルも作りたい。'
              : '例　この構成で AWS WAF を有効にすると何が変わりますか？'}
            autosize minRows={3} maxRows={6} maxLength={onProposal ? maxDesignQuestionLength : maxQuestionLength} value={draft}
            onChange={event => setDraft(event.currentTarget.value)} disabled={pendingQuestion !== null} />
          {notice && <Alert role="status">{notice}</Alert>}
          <Group justify="flex-end">
            {pendingQuestion ? <Button type="button" variant="default" onClick={() => {
              void window.codex.cancelConversation().catch(() => setNotice('生成を停止できませんでした。'));
            }}>回答を停止</Button>
              : <>
                {onProposal && <Button type="button" variant="default"
                  disabled={turns === null || !draft.trim() || draft.trim().length > maxQuestionLength}
                  onClick={() => void ask('explain')}>説明を聞く</Button>}
                <Button type="submit" disabled={turns === null || !draft.trim()}>{onProposal ? '構成案を作る' : '送信'}</Button>
              </>}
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
              <Badge variant="light" color="gray">{turn.draftVersion ? '下書き' : `Revision ${turn.revisionId}`}</Badge>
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
