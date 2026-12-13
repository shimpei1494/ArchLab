import { Alert, Badge, Button, Checkbox, Group, Modal, NativeSelect, Stack, Text, TextInput } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import type { WorkspaceArchitecture } from '../../shared/architecture';
import type { ArchitectureProposal } from '../../shared/codex';
import type { Choice } from '../../shared/models';
import { conflicts, type Analysis, type Inventory, type Preview, type ScanRequest, type SourceMode } from '../../shared/repository';
import { OneTimeModel } from './models';
import { codexFailureMessage } from './codex-notice';

const modes = { head: '最新コミット（HEAD）', tracked: '作業ツリー・追跡済み', untracked: '作業ツリー・未追跡も含む' };
const changeLabels = { added: '追加', modified: '変更', related: '関連', unavailable: '確認不可' };
const layers = { all: '全体', application: 'アプリ', infra: 'インフラ定義' };
export type Layer = keyof typeof layers;

export function analysisView(analysis: Analysis, layer: Layer): WorkspaceArchitecture {
  const graph = analysis.architecture;
  const ids = new Set(analysis.facts.filter(f => layer === 'all' || f.layer === layer).map(f => f.target));
  const connections = graph.connections.filter(edge => ids.has(edge.id));
  for (const edge of connections) { ids.add(edge.source); ids.add(edge.target); }
  for (const node of graph.resources) {
    if (!ids.has(node.id)) continue;
    let parent = node.parentId;
    while (parent) {
      ids.add(parent);
      parent = graph.resources.find(item => item.id === parent)?.parentId ?? null;
    }
  }
  return { schemaVersion: 2, positions: [], region: graph.region, connections,
    resources: graph.resources.filter(r => ids.has(r.id)) };
}

export function RepositoryDialog({ projectId, previous, close, complete }: {
  projectId: number; previous?: Analysis; close: () => void; complete: (result: Analysis) => void;
}) {
  const [mode, setMode] = useState<SourceMode>('head');
  const [depth, setDepth] = useState<ScanRequest['depth']>(previous ? 'detail' : 'overview');
  const [inventory, setInventory] = useState<Inventory>();
  const [paths, setPaths] = useState<string[]>([]);
  const [changesOnly, setChangesOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [choice, setChoice] = useState<Choice>();
  const [busy, setBusy] = useState<'checking' | 'sending'>();
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setInventory(undefined);
    setError('');
    setPaths([]);
    setChangesOnly(false);
    void window.repository.inventory(projectId, mode).then(list => {
      if (!active) return;
      setInventory(list);
      const initial = list.files.filter(f => !f.excluded && (previous
        ? previous.files.some(p => p.path === f.path)
        : /(?:^|\/)(package\.json|Dockerfile|.*\.tf|.*compose.*\.ya?ml|requirements.txt|go.mod|pyproject.toml)$/i.test(f.path)));
      setPaths(initial.slice(0, 20).map(f => f.path));
    }).catch(() => { if (active) setError('リポジトリのフォルダーと Git の状態を確認してください。'); });
    return () => { active = false; };
  }, [projectId, mode, previous]);
  useEffect(() => () => { void window.repository.cancel(); }, []);

  const available = useMemo(() => inventory?.files.filter(f => !f.excluded) ?? [], [inventory]);
  const candidates = available.filter(f => f.change);
  const changed = candidates.filter(f => f.change !== 'related');
  const related = candidates.filter(f => f.change === 'related');
  const visible = (changesOnly ? [...changed, ...related] : available)
    .filter(f => f.path.toLowerCase().includes(search.toLowerCase()));
  const comparison = inventory?.comparison;
  const excluded = inventory?.files.filter(f => f.excluded) ?? [];
  async function submit() {
    setError('');
    try {
      if (!preview) {
        setBusy('checking');
        setPreview(await window.repository.preview({ projectId, mode, depth, paths }));
        return;
      }
      setBusy('sending');
      setChoice(undefined);
      const result = await window.repository.analyze(projectId, preview.token, choice);
      if (result.status === 'completed') { complete(result.analysis); return; }
      setPreview(undefined);
      if (result.status === 'failed' && result.stage === 'analysis/stale')
        setError('対象が変わりました。送信内容を再確認してください。');
      else if (result.status === 'failed' && result.stage === 'analysis/validate')
        setError('構成または根拠を検証できませんでした。対象を絞って再分析してください。');
      else setError(codexFailureMessage(result, '分析'));
    } catch { setError('ファイルを確認できませんでした。対象を選び直してください。'); }
    finally { setBusy(undefined); }
  }

  return <Modal opened onClose={close} title="リポジトリを分析" size="xl" closeOnClickOutside={false}>
    <Stack gap="md">
      {inventory && <Group><Text fw={650}>{inventory.name}</Text>
        <Badge color="gray">{(preview?.head ?? inventory.head).slice(0, 8)}</Badge><Text size="xs" c="dimmed">読み取り専用</Text></Group>}
      {error && <Alert color="orange" role="status">{error}</Alert>}
      {!preview ? <>
        <Group grow>
          <NativeSelect label="分析する版" value={mode} disabled={!!busy}
            onChange={event => setMode(event.target.value as SourceMode)}
            data={Object.entries(modes).map(([value,label]) => ({ value,label }))} />
          <NativeSelect label="分析の深さ" value={depth} disabled={!!busy}
            onChange={event => setDepth(event.target.value as ScanRequest['depth'])}
            data={[{ value:'overview', label:'概要（各ファイル先頭 3,000 文字）' },
              { value:'detail', label:'詳細（各ファイル先頭 24,000 文字）' }]} />
        </Group>
        {comparison && <Alert title={'前回からの変更　' + comparison.base.slice(0, 8) + ' → ' + inventory?.head.slice(0, 8)}>
          <Stack gap="xs">
            <Text size="sm">追加・変更 {changed.length} 件　関連 {related.length} 件　削除・対象外 {comparison.missing.length} 件</Text>
            <Text size="xs">コミット間の変更と、前回の根拠から接続を一つたどった関連ファイルを候補にします。
              {mode !== 'head' && '未コミットの変更検出は前回分析したファイルのみです。他の作業ファイルは一覧から追加してください。'}
              候補の選択で現在のチェックを置き換えます。</Text>
            {comparison.historyUnavailable && <Text size="xs" c="orange">以前のコミットと比較できません。前回の分析ファイルをハッシュで照合しました。</Text>}
            {comparison.missing.length > 0 && <details><summary>削除・対象外のパスを確認</summary>
              <div className="repo-files">{comparison.missing.map(path => <Text size="xs" key={path}>{path}</Text>)}</div>
              <Text size="xs">対象外になっても図の部品や接続は残ります。</Text>
            </details>}
            <Group gap="xs">
              <Button size="xs" variant="white" disabled={!!busy || !changed.length}
                onClick={() => setPaths(changed.slice(0, 50).map(f => f.path))}>変更のみ選択</Button>
              <Button size="xs" variant="white" disabled={!!busy || !candidates.length}
                onClick={() => setPaths([...changed, ...related].slice(0, 50).map(f => f.path))}>変更と関連を選択</Button>
              <Checkbox label="差分候補のみ表示" checked={changesOnly} onChange={e => setChangesOnly(e.target.checked)} />
            </Group>
            {candidates.length > 50 && <Text size="xs">一括選択は変更を優先して先頭 50 件までです。</Text>}
          </Stack>
        </Alert>}
        <TextInput label="ファイル・ディレクトリを絞り込む" placeholder="例　backend/" value={search}
          onChange={event => setSearch(event.currentTarget.value)} />
        <Group justify="space-between">
          <Text size="sm">{paths.length} / 50 件選択中 ・ 候補 {visible.length} 件</Text>
          <Group gap="xs">
            <Button size="xs" variant="light" disabled={!!busy} onClick={() =>
              setPaths([...new Set([...paths, ...visible.map(f => f.path)])].slice(0, 50))}>候補を追加</Button>
            <Button size="xs" variant="subtle" disabled={!!busy} onClick={() => setPaths([])}>全解除</Button>
          </Group>
        </Group>
        <div className="repo-files">
          {visible.slice(0, 300).map(({path, change}) => <Checkbox key={path}
            label={<>{path} {change && <Badge size="xs" color={change === 'related' ? 'gray' : 'teal'}>{changeLabels[change]}</Badge>}</>}
            checked={paths.includes(path)}
            disabled={!!busy || paths.length >= 50 && !paths.includes(path)}
            onChange={event => setPaths(event.target.checked ? [...paths, path] : paths.filter(p => p !== path))} />)}
          {visible.length > 300 && <Text size="sm">先頭 300 件を表示中。検索で絞り込めます。</Text>}
        </div>
        <details><summary>除外したファイル（{excluded.length} 件）</summary>
          <div className="repo-files">{excluded.map(f => <Text size="xs" key={f.path}>{f.path}　{f.excluded}</Text>)}</div>
        </details>
        <Group justify="space-between">
          <Text size="xs" c="dimmed">選択した内容はまだ外部に送信されません。</Text>
          <Button disabled={!paths.length || !!busy} loading={busy === 'checking'} onClick={submit}>送信内容を確認</Button>
        </Group>
      </> : <>
        <Alert color="orange" title="外部の AI に送信する内容">
          相対パスと以下の抜粋を Codex に送信します。機密情報が含まれていないことを確認してください。
        </Alert>
        <Text fw={600}>{modes[mode]} ・ {depth === 'overview' ? '概要' : '詳細'} ・ {preview.files.length} 件 ・ 本文 {preview.characters.toLocaleString()} 文字</Text>
        <div className="repo-files">
          {preview.files.map(file => <details key={file.path}><summary>{file.path}　{file.text.length.toLocaleString()} 文字
            {file.truncated && '（一部のみ）'}</summary><pre>{file.text}</pre></details>)}
          {preview.excluded.map(item => <Text c="orange" size="sm" key={item}>除外　{item}</Text>)}
        </div>
        <OneTimeModel purposes={['analysis']} choice={choice} onChange={setChoice} disabled={!!busy} />
        <Group justify="space-between">
          <Button variant="default" disabled={!!busy} onClick={() => setPreview(undefined)}>選択に戻る</Button>
          {busy ? <Button color="red" variant="light" onClick={() => void window.repository.cancel()}>分析を停止</Button>
            : <Button disabled={!preview.files.length} onClick={submit}>確認して分析を開始</Button>}
        </Group>
      </>}
    </Stack>
  </Modal>;
}

export function AnalysisPanel({ analysis, projectId, base, version, selected, select, layer, setLayer, propose, consult }: {
  analysis: Analysis; projectId: number; base: WorkspaceArchitecture; version: string;
  selected: string | null; select: (id: string | null) => void; layer: Layer; setLayer: (layer: Layer) => void;
  propose: (proposal: ArchitectureProposal) => void; consult: () => void;
}) {
  const [replace, setReplace] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const [source, setSource] = useState<string>();
  const changes = conflicts(base, analysis);
  const view = analysisView(analysis, layer);
  const info = [...view.resources, ...view.connections];
  const labels = { confirmed: '確認済み', inferred: '推定', unknown: '未確認' };
  return <Stack gap="sm">
    <Group justify="space-between">
      <Text fw={650}>分析結果</Text><Badge variant="light" color="teal">{analysis.head.slice(0, 8)}</Badge>
    </Group>
    <Text size="xs" c="dimmed">{modes[analysis.mode]} ・ {analysis.files.length} 件 ・ {analysis.trace?.actual ?? 'Codex'}</Text>
    <Text size="sm">{analysis.summary}</Text>
    <details>
      <summary>分析したファイル（{analysis.files.length} 件）</summary>
      {analysis.files.map(file => <Text size="xs" key={file.path}>{file.path}</Text>)}
    </details>
    {analysis.comparison && <details>
      <summary>前回の分析との差分（{analysis.comparison.changes.length} 件）</summary>
      <Text size="xs" c="dimmed">部品・接続の ID で比較。対象外の項目も未検出になります。</Text>
      {analysis.comparison.changes.map((change, i) => <Text size="xs" key={i}>{change}</Text>)}
    </details>}
    <Group gap={4} grow>{(Object.keys(layers) as Layer[]).map(l =>
      <Button size="compact-xs" variant={layer === l ? 'filled' : 'light'} key={l}
        onClick={() => { setLayer(l); select(null); }}>{layers[l]}</Button>)}</Group>
    <NativeSelect label="根拠を確認する部品・接続" value={selected ?? ''} onChange={event => select(event.target.value || null)}>
      <option value="">図から選択</option>
      {info.map(n => <option key={n.id} value={n.id}>{'name' in n ? n.name : '接続　' + n.label}</option>)}
    </NativeSelect>
    {analysis.facts.map((fact, i) => fact.target === selected && <div key={i}>
      <Group gap="xs">
        <Badge color={fact.status === 'confirmed' ? 'teal' : 'gray'}>{labels[fact.status]}</Badge>
        <Text size="xs">{layers[fact.layer]}　{fact.setting &&
          fact.setting + ' = ' + view.resources.find(n => n.id === selected)?.settings.find(s => s.key === fact.setting)?.value}</Text>
      </Group>
      {fact.source && <button className="repo-source" onClick={async () => {
        const text = await window.repository.evidence(projectId, analysis.id, i).catch(() => null);
        setSource(text ?? '分析時の内容と一致しません。再分析してください。');
      }}>{fact.source.path}:{fact.source.start}–{fact.source.end}</button>}
    </div>)}
    <Modal opened={!!source} onClose={() => setSource(undefined)} title="分析の根拠" size="lg">
      <pre className="repo-code">{source}</pre>
    </Modal>
    <Button variant="light" onClick={consult}>分析結果をもとに相談</Button>
    {changes.length > 0 && <>
      <Text size="sm" fw={600}>競合する項目</Text>
      <Text size="xs">選択した項目のみ、編集中の内容を分析結果で置き換えます。</Text>
      {changes.map(item => <Checkbox key={item.id} label={'name' in item ? item.name : item.label}
        checked={replace.includes(item.id)} onChange={e => setReplace(e.target.checked ?
          [...replace, item.id] : replace.filter(id => id !== item.id))} />)}
    </>}
    {error && <Alert color="orange">現在の構成と統合できません。選択を確認してください。</Alert>}
    <Button onClick={async () => {
      try { propose(await window.repository.propose(projectId, analysis.id, version, replace)); }
      catch { setError(true); }
    }}>分析全体の差分を確認</Button>
    <Text c="dimmed" size="xs">「確認済み」は AI が根拠を示した項目です。デプロイ状況は未確認です。取り込み時は編集中のリージョンを維持します。</Text>
  </Stack>;
}
