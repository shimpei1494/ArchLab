import { Alert, Badge, Button, Card, Group, Stack, Text, TextInput, Title } from '@mantine/core';
import { useEffect, useState } from 'react';
import type { Project, ProjectSummary } from '../../shared/project';

export function Projects({ active, onOpen }: { active: number; onOpen: (project: Project) => void }) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    try {
      setProjects(await window.project.list());
    } catch {
      setError('プロジェクト一覧を取得できませんでした。');
    }
  }

  useEffect(() => { void load(); }, []);

  async function open(operation: () => Promise<Project>, failure: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onOpen(await operation());
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack gap="lg">
      <Title order={1}>プロジェクト</Title>
      {error && <Alert role="alert" color="red">{error}</Alert>}
      <Card withBorder padding="lg">
        <Group justify="space-between">
          <div>
            <Title order={2}>アプリのコードから設計を始める</Title>
            <Text size="sm" c="dimmed">Git のルートを選びます。送信前に対象ファイルを確認できます。</Text>
          </div>
          <Button disabled={busy} onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const next = await window.repository.open();
              if (next) onOpen(next);
            } catch { setError('コミットのある Git リポジトリのルートを選んでください。'); }
            finally { setBusy(false); }
          }}>リポジトリを開く</Button>
        </Group>
      </Card>
      {projects ? (
        <Stack gap="sm" component="ul" className="history" aria-label="保存済みプロジェクト">
          {projects.map(project => (
            <Card key={project.id} component="li" withBorder padding="md">
              <Group justify="space-between">
                <div>
                  <Text fw={600}>{project.name}</Text>
                  <Text size="sm" c="dimmed">ID {project.id}</Text>
                </div>
                {project.id === active ? <Badge variant="light">使用中</Badge>
                  : <Button variant="default" disabled={busy}
                    onClick={() => void open(() => window.project.read(project.id), 'プロジェクトを開けませんでした。')}>開く</Button>}
              </Group>
            </Card>
          ))}
        </Stack>
      ) : error ? <Button onClick={() => void load()}>再試行</Button>
        : <Text role="status">プロジェクト一覧を読み込み中…</Text>}
      <Card withBorder padding="lg">
        <form onSubmit={event => {
          event.preventDefault();
          if (name.trim()) void open(() => window.project.create(name, true), 'プロジェクトを作成できませんでした。');
        }}>
          <Stack>
            <Title order={2}>新規プロジェクト</Title>
            <TextInput label="プロジェクト名" value={name} maxLength={80} disabled={busy}
              onChange={event => setName(event.currentTarget.value)} required />
            <Group>
              <Button type="submit" disabled={busy || !name.trim()}>空の構成から作成</Button>
              <Button type="button" variant="default" disabled={busy || !name.trim()}
                onClick={() => void open(() => window.project.create(name), 'プロジェクトを作成できませんでした。')}>
                初期構成から作成
              </Button>
            </Group>
          </Stack>
        </form>
      </Card>
    </Stack>
  );
}
