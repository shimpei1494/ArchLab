import { Alert, Badge, Button, Group, Modal, NativeSelect, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import type { ResourceIcons, WorkspaceArchitecture } from '../../shared/architecture';
import { designDiff } from '../../shared/design-diff';
import { asWorkspace, projectContext, type Design, type Project, type WorkspaceUpdate } from '../../shared/project';
import { comparisonHighlights, usePreviewLayout, WorkspaceDiagram } from './workspace-diagram';

function Preview({ graph, other, side, icons }: {
  graph: WorkspaceArchitecture; other: WorkspaceArchitecture; side: 'added' | 'removed'; icons: ResourceIcons;
}) {
  const layout = usePreviewLayout(graph);
  const changes = useMemo(() => comparisonHighlights(graph, other, side), [graph, other, side]);
  return layout ? <WorkspaceDiagram compact architecture={layout} highlights={changes} icons={icons} editable={false}
    emptyText="空の構成です" /> : <Text>構成図を配置しています…</Text>;
}

export function DesignLibrary({ project, icons, close, onUpdate }: {
  project: Project; icons: ResourceIcons; close: () => void; onUpdate: (result: WorkspaceUpdate) => void;
}) {
  const [designs, setDesigns] = useState<Design[]>([]);
  const [name, setName] = useState('');
  const [left, setLeft] = useState(0);
  const [right, setRight] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState('');
  const context = projectContext(project);
  const request = { projectId: project.id, version: context.version };
  const architecture = useMemo(() => asWorkspace(context.architecture), [context.architecture]);
  const current = { id: 0, name: project.draft ? '現在の下書き' : '現在の構成', architecture };
  const options = [current, ...designs];
  const first = options.find(d => d.id === left) ?? current;
  const second = options.find(d => d.id === right) ?? current;
  const diff = designDiff(first.architecture, second.architecture, true);

  async function refresh(afterSave = false) {
    const list = await window.project.listDesigns(project.id);
    setDesigns(list);
    setLeft(afterSave && list[1] ? list[1].id : 0);
    setRight(list[0]?.id ?? 0);
  }

  useEffect(() => {
    void refresh().catch(() => setError(true)).finally(() => setBusy(false));
  }, []);

  async function commit(restore: boolean) {
    setBusy(true);
    setError(false);
    setSaved('');
    try {
      const result = restore ? await window.project.restoreDesign({ ...request, designId: right })
        : await window.project.saveDesign({ ...request, name });
      if (restore || result.status === 'stale') return onUpdate(result);
      setSaved(name.trim());
      setName('');
      await refresh(true);
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  function panel(label: string, item: typeof current, side: 'added' | 'removed', select: (id: number) => void) {
    return <Stack gap="xs" style={{ minWidth: 0 }}>
      <NativeSelect label={label} value={item.id} disabled={busy}
        data={options.map(d => ({ value: String(d.id), label: (d.id ? '#' + d.id + '　' : '') + d.name }))}
        onChange={e => select(Number(e.currentTarget.value))} />
      <Group gap="xs">
        <Badge color="gray">{item.architecture.region}</Badge>
        <Text size="xs">部品 {item.architecture.resources.length} ・ 接続 {item.architecture.connections.length}</Text>
        {item.id > 0 && <Text size="xs" c="dimmed">{new Date(designs.find(d => d.id === item.id)!.createdAt).toLocaleString('ja-JP')}</Text>}
      </Group>
      <Preview key={item.id} graph={item.architecture} icons={icons} side={side}
        other={side === 'added' ? first.architecture : second.architecture} />
    </Stack>;
  }

  return <Modal opened onClose={() => { if (!busy) close(); }} size="min(1120px, 95vw)" title="構成案を保存・比較">
    <Stack gap="md">
      <form onSubmit={event => { event.preventDefault(); if (name.trim() && !busy) void commit(false); }}>
        <Group align="end">
          <TextInput flex={1} label={current.name + 'に名前を付けて保存'} value={name} maxLength={80}
            placeholder="例　画像処理を非同期にする案" disabled={busy} onChange={e => setName(e.target.value)} />
          <Button type="submit" disabled={busy || !name.trim()}>新しい案として保存</Button>
        </Group>
      </form>
      {error && <Alert color="red">操作を完了できませんでした。画面を開き直して保存状況を確認してください。</Alert>}
      {saved && <Text role="status" c="teal">「{saved}」を保存しました。</Text>}
      {!designs.length ? <Text c="dimmed">{busy ? '読み込み中…' :
        '図の部品、接続、設定と配置を保存します。キャンバスで変更を加えたら、この案と比較できます。'}</Text> : <>
        <SimpleGrid className="design-comparison" cols={{ base: 1, sm: 2 }}>
          {panel('比較元', first, 'removed', setLeft)}
          {panel('比較先', second, 'added', setRight)}
        </SimpleGrid>
        <Group justify="space-between">
          <Group gap="xs">
            <Title order={4}>比較元からの変更点（{diff.length} 件）</Title>
            <Badge variant="light" color="red">削除</Badge>
            <Badge variant="light" color="yellow">変更</Badge>
            <Badge variant="light" color="teal">追加</Badge>
          </Group>
          <Button size="xs" variant="default" disabled={busy || left === right}
            onClick={() => { setLeft(right); setRight(left); }}>左右を入れ替える</Button>
        </Group>
        {diff.length ? <ul className="workspace-diff">{diff.map((item, i) => <li key={i}>{item}</li>)}</ul> :
          <Text c="dimmed">部品、接続、設定、配置に差はありません。</Text>}
        {right > 0 && left > 0 ? <Button variant="light" disabled={busy} onClick={() => setLeft(0)}>
          比較先を現在の構成と比べて反映する
        </Button> : right > 0 && diff.length > 0 && <>
          <Alert>比較先「{second.name}」の図を下書きにコピーします。
            {project.draft && '今の下書きは反映前の案として自動保存します。'}変更履歴はそのまま残ります。</Alert>
          <Button disabled={busy} onClick={() => void commit(true)}>承認して比較先を下書きに反映</Button>
        </>}
      </>}
      <Button variant="default" disabled={busy} onClick={close}>比較を閉じる</Button>
    </Stack>
  </Modal>;
}
