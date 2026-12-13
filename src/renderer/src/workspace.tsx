import {
  Alert, Badge, Button, Card, Group, Select, Stack, Tabs, Text, TextInput, Title,
} from '@mantine/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  canPlaceIn, isGroup, resourceCatalog, resourceKinds, workspaceArchitectureSchema,
  type Connection, type Point, type Resource, type ResourceIcons, type ResourceKind, type WorkspaceArchitecture,
} from '../../shared/architecture';
import type { ArchitectureProposal } from '../../shared/codex';
import { asWorkspace, projectContext, type Project, type WorkspaceUpdate } from '../../shared/project';
import type { RepositoryInfo } from '../../shared/repository';
import { AnalysisPanel, analysisView, RepositoryDialog, type Layer } from './repository';
import { TrafficLab } from './traffic-lab';
import { Conversation } from './conversation';
import { autoArrange, WorkspaceDiagram } from './workspace-diagram';

const resourceOptions = resourceKinds.map(kind => ({ value: kind, label: resourceCatalog[kind].label }));
const connectionOptions = [
  { value: 'dependency', label: '依存関係' },
  { value: 'association', label: '関連付け' },
];

export function Workspace({ project, onProject }: { project: Project; onProject: (project: Project) => void }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<string | null>('resources');
  const [proposal, setProposal] = useState<ArchitectureProposal | null>(null);
  const conversationPanel = useRef<HTMLDivElement>(null);
  const [tracing, setTracing] = useState(false);
  const [showConversation, setShowConversation] = useState(false);
  const [arrangement, setArrangement] = useState(0);
  const [busy, setBusy] = useState(false);
  const [icons, setIcons] = useState<ResourceIcons>({});
  const [notice, setNotice] = useState<{ text: string; color: string } | null>(null);
  const locked = useRef(false);
  const context = projectContext(project);
  const architecture = useMemo(() => asWorkspace(context.architecture), [context.architecture]);
  const request = { projectId: project.id, version: context.version };
  const [repository, setRepository] = useState<RepositoryInfo | null>(null);
  const [scanning, setScanning] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [layer, setLayer] = useState<Layer>('all');
  const [factId, setFactId] = useState<string | null>(null);
  const analysis = repository?.analysis;
  const reference = useMemo(() => inspecting && analysis ? analysisView(analysis, layer) : null, [analysis, inspecting, layer]);
  const [layout, setLayout] = useState<{ graph: WorkspaceArchitecture; positions: WorkspaceArchitecture['positions'] }>();
  useEffect(() => {
    if (!reference?.resources.length) return;
    let active = true;
    void autoArrange(reference).then(positions => {
      if (active) setLayout({ graph: reference, positions });
    }).catch(() => { /* The deterministic layout remains available. */ });
    return () => { active = false; };
  }, [reference]);
  const arranged = reference && layout?.graph === reference;
  const displayed = useMemo(() => proposal?.architecture ??
    (arranged ? { ...reference, positions: layout.positions } : reference ?? architecture),
  [proposal, arranged, reference, layout, architecture]);
  const focusId = reference ? factId : selectedId;
  const focus = displayed.resources.find(n => n.id === focusId)?.name ?? displayed.connections.find(e => e.id === focusId)?.label;

  useEffect(() => {
    let active = true;
    void window.repository.info(project.id).then(info => {
      if (!active) return;
      setRepository(info);
      if (info && !info.analysis) setScanning(true);
      if (info?.analysis && !architecture.resources.length) setInspecting(true);
    }).catch(() => { if (active) setNotice({ color: 'red', text: '分析履歴を読み込めませんでした。' }); });
    return () => { active = false; };
  }, [project.id]);
  const selected = architecture.resources.find(node => node.id === selectedId);

  useEffect(() => {
    let active = true;
    void window.project.readIcons().then(result => {
      if (active) setIcons(result);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await action();
    } catch {
      setNotice({ color: 'red', text: '操作を完了できませんでした。変更内容を確認して再試行してください。' });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function handleUpdate(result: WorkspaceUpdate, message: string) {
    onProject(result.project);
    if (result.status === 'stale') {
      setProposal(null);
      setNotice({ color: 'orange', text: '構成が更新されました。最新の内容を表示しました。' });
      return false;
    }
    setNotice({ color: 'green', text: message });
    return true;
  }

  async function writeDraft(next: WorkspaceArchitecture) {
    const parsed = workspaceArchitectureSchema.safeParse(next);
    if (!parsed.success) {
      setNotice({ color: 'red', text: '入力値、所属先、または接続を確認してください。' });
      return false;
    }
    const result = await window.project.updateDraft({ ...request, architecture: parsed.data });
    return handleUpdate(result, '下書きを保存しました。');
  }

  function selectResource(id: string | null) {
    setSelectedId(id);
    if (id) setTab('resources');
  }

  function addResource(kind: ResourceKind) {
    const id = crypto.randomUUID();
    void run(async () => {
      const name = kind === 'aws-service' ? 'AWS サービス' : resourceCatalog[kind].label;
      const parentId = selected && canPlaceIn(kind, selected.kind) ? selected.id : null;
      const resource = { id, kind, name, parentId, purpose: '', settings: [] };
      if (await writeDraft({ ...architecture, resources: [...architecture.resources, resource] })) selectResource(id);
    });
  }

  function updateResource(resource: Resource) {
    void run(async () => {
      const positions = resource.parentId === selected?.parentId
        ? architecture.positions
        : architecture.positions.filter(point => point.id !== resource.id);
      await writeDraft({
        ...architecture, positions,
        resources: architecture.resources.map(node => node.id === resource.id ? resource : node),
      });
    });
  }

  function removeResource(id: string) {
    void run(async () => {
      const removedPositions = new Set([id, ...architecture.resources.filter(node => node.parentId === id).map(node => node.id)]);
      if (await writeDraft({
        ...architecture,
        resources: architecture.resources.filter(node => node.id !== id).map(node =>
          node.parentId === id ? { ...node, parentId: null } : node),
        connections: architecture.connections.filter(edge => edge.source !== id && edge.target !== id),
        positions: architecture.positions.filter(point => !removedPositions.has(point.id)),
      })) setSelectedId(null);
    });
  }

  function updatePosition(id: string, point: Point) {
    void run(async () => {
      await writeDraft({
        ...architecture, positions: [...architecture.positions.filter(position => position.id !== id), { id, ...point }],
      });
    });
  }

  function updateConnection(connection: Connection) {
    void run(async () => {
      const existing = architecture.connections.some(edge => edge.id === connection.id);
      const connections = existing
        ? architecture.connections.map(edge => edge.id === connection.id ? connection : edge)
        : [...architecture.connections, connection];
      await writeDraft({ ...architecture, connections });
    });
  }

  const editable = !busy && proposal === null && !reference;
  return (
    <Stack gap="md">
      <Group justify="space-between" align="center">
        <Group gap="sm">
          <Title order={2}>構成キャンバス</Title>
          <Badge variant="light" color={proposal ? 'indigo' : 'gray'}>{proposal ? '提案のプレビュー' : reference ? '分析・参照専用' : project.draft ? '編集中の下書き' : '保存済み'}</Badge>
        </Group>
        <Group gap="xs">
          <Button variant={tracing ? 'filled' : 'light'} disabled={busy} onClick={() => setTracing(!tracing)}>
            {tracing ? '図に戻る' : '通信を試す'}
          </Button>
          {!tracing && <>
            <Button variant="default" disabled={busy || !!proposal} onClick={() => void run(async () => {
              if (!repository) {
                if (!await window.repository.open(project.id)) return;
                setRepository(await window.repository.info(project.id));
              }
              setScanning(true);
            })}>{repository ? analysis ? '追加分析' : '分析を設定' : 'リポジトリを開く'}</Button>
            <Button variant="default" onClick={() => setShowConversation(!showConversation)}>
              {showConversation ? '会話を閉じる' : 'Codex に相談'}
            </Button>
            {!reference && <>
              <Button variant="default" disabled={!editable || !architecture.resources.length}
                onClick={() => void run(async () => {
                  const positions = await autoArrange(architecture);
                  if (await writeDraft({ ...architecture, positions })) setArrangement(value => value + 1);
                })}>自動配置</Button>
              <Button variant="default" disabled={!editable || !architecture.resources.length}
                onClick={() => void run(async () => {
                  const result = await window.project.exportDrawio(request);
                  if (result === 'saved') setNotice({ color: 'green', text: '構成図を書き出しました。' });
                  if (result === 'stale') {
                    onProject(await window.project.read(project.id));
                    setNotice({ color: 'orange', text: '構成が更新されました。確認してから書き出してください。' });
                  }
                })}>.drawio 書き出し</Button>
              <Button disabled={!editable || !project.draft} onClick={() => void run(async () => {
                handleUpdate(await window.project.saveDraft(request), '構成を変更履歴に保存しました。');
              })}>構成を保存</Button>
            </>}
          </>}
        </Group>
      </Group>
      {repository && scanning && <RepositoryDialog projectId={project.id} previous={analysis}
        close={() => setScanning(false)} complete={result => {
          setRepository({ ...repository, analysis: result });
          setScanning(false);
          setProposal(null);
          setInspecting(true);
          setLayer('all');
          setFactId(null);
        }} />}
      {repository && !proposal && !tracing && <Group gap="sm" className="repo-toolbar">
        <Text fw={600} size="sm">{repository.name}</Text>
        {analysis && <>
          <Button size="xs" variant={reference ? 'subtle' : 'light'} onClick={() => setInspecting(false)}>編集中の構成</Button>
          <Button size="xs" variant={reference ? 'light' : 'subtle'} onClick={() => setInspecting(true)}>分析結果</Button>
          <Text c="dimmed" size="xs">分析 {analysis.id.slice(0, 8)} ・ {new Date(analysis.createdAt).toLocaleString('ja-JP')}</Text>
        </>}
      </Group>}
      {notice && <Alert role="status" color={notice.color}>{notice.text}</Alert>}
      {tracing && <TrafficLab sample={!proposal && !reference && context.architecture.schemaVersion === 1} graph={displayed} icons={icons} focusId={focusId} key={proposal?.id ?? context.version} />}
      <div className="workspace-grid" hidden={tracing}>
        <div className="workspace-main">
          <WorkspaceDiagram key={proposal?.id ?? (reference ? analysis?.id + layer + String(arranged) : null) ?? `${arrangement}-${displayed.resources.length === 0 ? 'empty' : 'diagram'}`}
            architecture={displayed} icons={icons} editable={editable} selectedId={focusId}
            emptyText={reference ? 'この分類の根拠は見つかりませんでした。' : undefined}
            onEdgeSelect={reference ? setFactId : undefined}
            onSelect={reference ? setFactId : selectResource} onMove={updatePosition}
            onConnect={(source, target) => {
              const wafAssociation = architecture.resources.find(node => node.id === source)?.kind === 'waf'
                && architecture.resources.find(node => node.id === target)?.kind === 'cloudfront';
              updateConnection({
                id: crypto.randomUUID(), source, target, label: wafAssociation ? '関連付け' : '依存関係',
                kind: wafAssociation ? 'association' : 'dependency',
              });
            }} />
          {showConversation && <div ref={conversationPanel}><Conversation project={project} onProposal={setProposal}
            analysisId={analysis?.id} selection={focus && !proposal ? focusId ?? undefined : undefined}
            onReference={proposal ? undefined : id => {
              setInspecting(true);
              setLayer('all');
              setFactId(id);
              conversationPanel.current?.previousElementSibling?.scrollIntoView({ block: 'center' });
            }}
            focus={proposal ? undefined : focus} /></div>}
        </div>
        {proposal ? (
          <ProposalReview base={architecture} proposed={proposal.architecture} busy={busy}
            stale={proposal.version !== context.version} onDismiss={() => setProposal(null)}
            onAccept={() => void run(async () => {
              handleUpdate(await window.codex.acceptArchitecture(project.id, proposal.id), '提案を下書きに反映しました。');
              setInspecting(false);
              setSelectedId(null);
              setProposal(null);
            })} />
        ) : reference && analysis ? (
          <Card withBorder padding="md" className="workspace-inspector">
            <AnalysisPanel key={analysis.id} projectId={project.id} analysis={analysis} base={architecture}
              version={context.version} layer={layer} setLayer={setLayer} selected={factId} select={setFactId}
              propose={setProposal} consult={() => {
                setShowConversation(true);
                requestAnimationFrame(() => conversationPanel.current?.querySelector('textarea')?.focus());
              }} />
          </Card>
        ) : (
          <Card withBorder padding="md" className="workspace-inspector">
            <Tabs value={tab} onChange={setTab}>
              <Tabs.List grow>
                <Tabs.Tab value="resources">部品</Tabs.Tab>
                <Tabs.Tab value="connections">接続</Tabs.Tab>
                <Tabs.Tab value="region">構成</Tabs.Tab>
              </Tabs.List>
              <Tabs.Panel value="resources" pt="md">
                <Stack gap="md">
                  <AddResource disabled={!editable} onAdd={addResource} />
                  {architecture.resources.length > 0 && (
                    <Select label="編集する部品" value={selectedId} onChange={selectResource} searchable clearable
                      data={architecture.resources.map(node => ({ value: node.id, label: node.name }))} />
                  )}
                  {selected && <ResourceEditor key={JSON.stringify(selected)} resource={selected} architecture={architecture}
                    disabled={!editable} onUpdate={updateResource} onRemove={() => removeResource(selected.id)} />}
                </Stack>
              </Tabs.Panel>
              <Tabs.Panel value="connections" pt="md">
                <ConnectionEditor key={JSON.stringify(architecture.connections)} architecture={architecture} disabled={!editable}
                  onUpdate={updateConnection} onRemove={id => void run(async () => {
                    await writeDraft({ ...architecture, connections: architecture.connections.filter(edge => edge.id !== id) });
                  })} />
              </Tabs.Panel>
              <Tabs.Panel value="region" pt="md">
                <Stack gap="lg">
                  <RegionEditor key={architecture.region} region={architecture.region} disabled={!editable}
                    onUpdate={region => void run(async () => { await writeDraft({ ...architecture, region }); })} />
                  <Stack gap="xs">
                    <Button variant="default" disabled={busy} onClick={() => void run(async () => {
                      const result = await window.project.importIcons();
                      if (result.status === 'imported') {
                        setIcons(result.icons);
                        setNotice({ color: 'green', text: 'AWS アイコンを読み込みました。' });
                      } else if (result.status === 'missing') {
                        setNotice({ color: 'orange', text: '展開した AWS Architecture Icons のフォルダを選択してください。' });
                      }
                    })}>AWS アイコンを読み込む</Button>
                    <Text size="xs" c="dimmed">AWS 公式アイコンパッケージを展開し、そのフォルダを選びます。</Text>
                  </Stack>
                </Stack>
              </Tabs.Panel>
            </Tabs>
          </Card>
        )}
      </div>

    </Stack>
  );
}

function AddResource({ disabled, onAdd }: { disabled: boolean; onAdd: (kind: ResourceKind) => void }) {
  const [kind, setKind] = useState<string | null>(null);
  return (
    <form onSubmit={event => {
      event.preventDefault();
      const selected = resourceKinds.find(value => value === kind);
      if (selected) onAdd(selected);
    }}>
      <Group align="end" wrap="nowrap" gap="xs">
        <Select flex={1} label="追加する部品" placeholder="サービスを選択" searchable data={resourceOptions}
          value={kind} onChange={setKind} disabled={disabled} />
        <Button type="submit" disabled={disabled || !kind}>追加</Button>
      </Group>
    </form>
  );
}

function ResourceEditor({ resource, architecture, disabled, onUpdate, onRemove }: {
  resource: Resource; architecture: WorkspaceArchitecture; disabled: boolean;
  onUpdate: (resource: Resource) => void; onRemove: () => void;
}) {
  const [name, setName] = useState(resource.name);
  const [purpose, setPurpose] = useState(resource.purpose);
  const [parentId, setParentId] = useState(resource.parentId);
  const fields = resourceCatalog[resource.kind].settings;
  const [values, setValues] = useState(() => Object.fromEntries(resource.settings.map(field => [field.key, field.value])));
  const parents = architecture.resources.filter(node => canPlaceIn(resource.kind, node.kind))
    .map(node => ({ value: node.id, label: node.name }));
  return (
    <form onSubmit={event => {
      event.preventDefault();
      const settings = fields.flatMap(({ key }) => values[key]?.trim() ? [{ key, value: values[key].trim() }] : []);
      onUpdate({ ...resource, name: name.trim(), purpose: purpose.trim(), parentId, settings });
    }}>
      <Stack gap="sm">
        <TextInput label="部品名" value={name} onChange={event => setName(event.currentTarget.value)} maxLength={80} disabled={disabled} required />
        <TextInput label="用途" value={purpose} onChange={event => setPurpose(event.currentTarget.value)} maxLength={200} disabled={disabled} />
        {parents.length > 0 && <Select label="所属する枠" value={parentId} onChange={setParentId} data={parents}
          clearable placeholder="ルートに配置" disabled={disabled} />}
        {fields.map(field => field.values
          ? <Select key={field.key} label={field.label} value={values[field.key] || null} data={field.values} clearable
              disabled={disabled} onChange={value => setValues(current => ({ ...current, [field.key]: value ?? '' }))} />
          : <TextInput key={field.key} label={field.label} value={values[field.key] ?? ''} maxLength={80} disabled={disabled}
              onChange={event => {
                const value = event.currentTarget.value;
                setValues(current => ({ ...current, [field.key]: value }));
              }} />)}
        {resource.kind === 'aws-service' && <Text size="sm" c="dimmed">この部品の固有設定、経路、料金は未評価です。</Text>}
        <Group justify="space-between">
          <Button variant="subtle" color="red" type="button" disabled={disabled} onClick={onRemove}>部品を削除</Button>
          <Button type="submit" disabled={disabled || !name.trim()}>部品を更新</Button>
        </Group>
      </Stack>
    </form>
  );
}

function ConnectionEditor({ architecture, disabled, onUpdate, onRemove }: {
  architecture: WorkspaceArchitecture; disabled: boolean;
  onUpdate: (connection: Connection) => void;
  onRemove: (id: string) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const edge = architecture.connections.find(connection => connection.id === selectedId);
  const eligible = architecture.resources.filter(node => !isGroup(node.kind));
  const eligibleOptions = eligible.map(node => ({ value: node.id, label: node.name }));
  const byId = new Map(eligible.map(node => [node.id, node.name]));
  return (
    <Stack gap="sm">
      {architecture.connections.length > 0 && <Select label="編集する接続" value={selectedId} onChange={setSelectedId}
        data={architecture.connections.map(edge => ({ value: edge.id, label: `${byId.get(edge.source)} → ${byId.get(edge.target)} · ${edge.label}` }))}
        clearable placeholder="新規接続" />}
      {eligibleOptions.length < 2 ? <Text size="sm" c="dimmed">接続する部品を2つ追加してください。</Text>
        : <ConnectionForm key={edge?.id ?? 'new'} edge={edge} options={eligibleOptions} disabled={disabled}
            onUpdate={onUpdate} onRemove={onRemove} />}
    </Stack>
  );
}

function ConnectionForm({ edge, options, disabled, onUpdate, onRemove }: {
  edge?: Connection; options: { value: string; label: string }[]; disabled: boolean;
  onUpdate: (connection: Connection) => void; onRemove: (id: string) => void;
}) {
  const [source, setSource] = useState(edge?.source ?? null);
  const [target, setTarget] = useState(edge?.target ?? null);
  const [label, setLabel] = useState(edge?.label ?? '');
  const [kind, setKind] = useState<Connection['kind']>(edge?.kind ?? 'dependency');
  return (
    <form onSubmit={event => {
      event.preventDefault();
      if (source && target && label.trim()) onUpdate({
        id: edge?.id ?? crypto.randomUUID(), source, target, label: label.trim(), kind,
      });
    }}>
      <Stack gap="sm">
        <Select label="接続元" value={source} onChange={setSource} data={options} disabled={disabled} required />
        <Select label="接続先" value={target} onChange={setTarget} data={options} disabled={disabled} required />
        <Select label="接続の種類" value={kind} data={connectionOptions} disabled={disabled} allowDeselect={false}
          onChange={value => setKind(value === 'association' ? 'association' : 'dependency')} />
        <TextInput label="接続の用途" value={label} onChange={event => setLabel(event.currentTarget.value)}
          maxLength={80} disabled={disabled} required />
        <Group justify="flex-end">
          {edge && <Button type="button" variant="subtle" color="red" disabled={disabled}
            onClick={() => onRemove(edge.id)}>接続を削除</Button>}
          <Button type="submit" disabled={disabled || !source || !target || source === target || !label.trim()}>
            {edge ? '接続を更新' : '接続を追加'}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function RegionEditor({ region, disabled, onUpdate }: { region: string; disabled: boolean; onUpdate: (region: string) => void }) {
  const [value, setValue] = useState(region);
  return (
    <form onSubmit={event => { event.preventDefault(); onUpdate(value.trim()); }}>
      <Stack gap="sm">
        <TextInput label="AWS リージョン" value={value} disabled={disabled} maxLength={32}
          onChange={event => setValue(event.currentTarget.value)} required />
        <Button type="submit" disabled={disabled || !value.trim() || value.trim() === region}>リージョンを更新</Button>
      </Stack>
    </form>
  );
}

function ProposalReview({ base, proposed, busy, stale, onAccept, onDismiss }: {
  base: WorkspaceArchitecture; proposed: WorkspaceArchitecture;
  busy: boolean; stale: boolean; onAccept: () => void; onDismiss: () => void;
}) {
  function changes<T extends { id: string }>(before: T[], after: T[], describe: (value: T) => string) {
    const previous = new Map(before.map(value => [value.id, value]));
    const next = new Map(after.map(value => [value.id, value]));
    return [
      ...after.flatMap(value => {
        const old = previous.get(value.id);
        if (!old) return [`追加　${describe(value)}`];
        return JSON.stringify(old) === JSON.stringify(value) ? [] : [`変更　${describe(old)} → ${describe(value)}`];
      }),
      ...before.filter(value => !next.has(value.id)).map(value => `削除　${describe(value)}`),
    ];
  }
  const resourceLabels = new Map([...base.resources, ...proposed.resources].map(node => [node.id, node.name]));
  function describeResource(node: Resource) {
    const definition = resourceCatalog[node.kind];
    const details = [
      ...(node.name === definition.label ? [] : [definition.label]),
      ...(node.purpose ? [node.purpose] : []),
      ...(node.parentId ? [`所属 ${resourceLabels.get(node.parentId)}`] : []),
      ...node.settings.map(field => `${definition.settings.find(option => option.key === field.key)?.label ?? field.key} ${field.value}`),
    ];
    return details.length ? `${node.name}（${details.join('、')}）` : node.name;
  }
  const diff = [
    ...(base.region !== proposed.region ? [`リージョン　${base.region} → ${proposed.region}`] : []),
    ...changes(base.resources, proposed.resources, describeResource),
    ...changes(base.connections, proposed.connections, edge =>
      `${resourceLabels.get(edge.source)} → ${resourceLabels.get(edge.target)}（${edge.label}）`),
  ];
  return (
    <Card withBorder padding="md" className="workspace-inspector">
      <Stack gap="sm">
        <Title order={3}>提案の変更点</Title>
        {stale && <Alert color="orange">構成が更新されています。最新の状態から提案を作り直してください。</Alert>}
        {diff.length ? <ul className="workspace-diff">{diff.map((item, index) => <li key={index}>{item}</li>)}</ul>
          : <Text c="dimmed">構成の変更はありません。</Text>}
        <Group justify="flex-end">
          <Button variant="default" disabled={busy} onClick={onDismiss}>提案を閉じる</Button>
          <Button disabled={busy || stale || !diff.length} onClick={onAccept}>承認して下書きに反映</Button>
        </Group>
      </Stack>
    </Card>
  );
}
