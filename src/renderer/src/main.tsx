import '@mantine/core/styles.css';
import './styles.css';
import { ArchitectureDiagram } from './architecture-diagram';
import type { ResourceIcons } from '../../shared/architecture';
import { egressSources } from '../../shared/egress';
import { TrafficLab } from './traffic-lab';
import { Projects } from './projects';
import { GenerationHistory } from './generation-history';
import { GenerativeUi } from './generative-ui';
import { Conversation } from './conversation';
import { ModelSettings } from './models';
import { Workspace } from './workspace';
import {
  Alert, Badge, Button, Card, createTheme, Group, MantineProvider, Modal,
  Stack, Text, Title,
} from '@mantine/core';
import {
  createHashHistory, createRootRoute, createRoute, createRouter, Link, Outlet, RouterProvider, useNavigate,
} from '@tanstack/react-router';
import { atom, useAtom, useAtomValue } from 'jotai';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { asWorkspace, projectContext, type Project, type Proposal } from '../../shared/project';

const projectAtom = atom<Project | null>(null);
const activeProjectKey = 'archlab.active-project';
const dateTime = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });
const theme = createTheme({ primaryColor: 'indigo', defaultRadius: 'md' });

function Shell() {
  const [project, setProject] = useAtom(projectAtom);
  const [loadFailed, setLoadFailed] = useState(false);

  async function loadProject() {
    setLoadFailed(false);
    try {
      const lastId = Number(localStorage.getItem(activeProjectKey));
      const id = Number.isSafeInteger(lastId) && lastId > 0 ? lastId : undefined;
      setProject(await window.project.read(id).catch(error => {
        if (id !== undefined) return window.project.read();
        throw error;
      }));
    } catch {
      setLoadFailed(true);
    }
  }

  useEffect(() => { void loadProject(); }, []);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand"><span aria-hidden="true" className="brand-mark">A</span>ArchLab</div>
        <nav className="navigation" aria-label="プロジェクト">
          <Link to="/projects">プロジェクト</Link>
          <Link to="/" activeOptions={{ exact: true }}>構成</Link>
          <Link to="/network">通信経路</Link>
          <Link to="/conversation">会話</Link>
          <Link to="/history">変更履歴</Link>
        </nav>
        <ModelSettings />
        {project && <Badge variant="light" color="gray">{projectContext(project).architecture.region}</Badge>}
      </header>
      <main className="content">
        {project ? <Outlet key={project.id} /> : loadFailed ? (
          <Alert color="red" title="プロジェクトを開けませんでした">
            <Button mt="sm" variant="default" onClick={() => void loadProject()}>再試行</Button>
          </Alert>
        ) : <Text role="status">プロジェクトを読み込み中…</Text>}
      </main>
    </div>
  );
}

function Overview() {
  const [project, setProject] = useAtom(projectAtom);
  const [editing, setEditing] = useState(false);
  if (!project) return null;
  if (!editing && !project.draft && project.architecture.schemaVersion === 1) {
    return <LegacyOverview onEdit={() => setEditing(true)} />;
  }
  const { architecture, revisionId } = projectContext(project);
  return (
    <Stack gap="lg">
      <div className="page-heading">
        <Group justify="space-between" align="start">
          <Title order={1}>{project.name}</Title>
          <Badge variant="outline" color="gray">Revision {revisionId}</Badge>
        </Group>
        <Text mt="xs" c="dimmed">{architecture.region}</Text>
      </div>
      <Workspace project={project} onProject={next =>
        setProject(current => current?.id === next.id ? next : current)} />
    </Stack>
  );
}

function LegacyOverview({ onEdit }: { onEdit: () => void }) {
  const [project, setProject] = useAtom(projectAtom);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ color: string; text: string } | null>(null);
  if (!project || project.architecture.schemaVersion !== 1) return null;
  const { architecture, revisions } = project;
  const wafEnabled = architecture.frontend.wafEnabled;

  async function applyProposal() {
    if (!proposal || saving) return;
    setSaving(true);
    try {
      const result = await window.project.apply(proposal);
      setProject(current => current?.id === result.project.id ? result.project : current);
      setProposal(null);
      setNotice(result.status === 'applied'
        ? { color: 'green', text: '変更を適用し、履歴に保存しました。' }
        : { color: 'yellow', text: '構成が更新されています。最新の構成を表示しました。' });
    } catch {
      setNotice({ color: 'red', text: '変更を適用できませんでした。再試行してください。' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Stack gap="xl">
      <div className="page-heading">
        <Group justify="space-between" align="start">
          <Title order={1}>{project.name}</Title>
          <Group gap="sm">
            <Badge variant="outline" color="gray">Revision {revisions[0].id}</Badge>
            <Button onClick={onEdit}>構成を編集・相談</Button>
          </Group>
        </Group>
        <Text mt="xs" c="dimmed">東京（{architecture.region}）の AWS アーキテクチャ</Text>
      </div>
      <ArchitectureDiagram architecture={architecture} />
      <section aria-labelledby="resources-heading">
        <Title id="resources-heading" order={2} mb="md">リソース構成</Title>
        <div className="resource-grid">
          <Resource label="フロントエンド" name={architecture.frontend.delivery}
            details={`${architecture.frontend.framework} · Amazon ${architecture.frontend.storage}`}>
            <Badge variant="light" color={wafEnabled ? 'green' : 'gray'}>
              AWS WAF {wafEnabled ? '有効' : '無効'}
            </Badge>
          </Resource>
          <Resource label="バックエンド" name={`Amazon ${architecture.backend.compute}`}
            details={`${architecture.backend.framework} · ${architecture.backend.instances} インスタンス`}>
            <Badge variant="light" color="gray">Multi-AZ {architecture.backend.multiAz ? '有効' : '無効'}</Badge>
          </Resource>
          <Resource label="データベース" name={`Amazon ${architecture.database.service}`} details="オンデマンドキャパシティ" />
        </div>
      </section>
      {notice && <Alert color={notice.color} role="status">{notice.text}</Alert>}
      <GenerativeUi projectId={project.id} enabled={wafEnabled} onSubmit={() => {
        if (wafEnabled) return;
        setNotice(null);
        setProposal({ projectId: project.id, baseRevision: revisions[0].id, operation: { type: 'enable-waf' } });
      }} />
      <Modal opened={proposal !== null} onClose={() => { if (!saving) setProposal(null); }} title="変更内容を確認"
        closeOnClickOutside={!saving} closeOnEscape={!saving} withCloseButton={!saving}>
        <Stack>
          <Text>CloudFront の AWS WAF を「無効」から「有効」に変更します。</Text>
          {notice?.color === 'red' && <Alert color="red">{notice.text}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" disabled={saving} onClick={() => setProposal(null)}>キャンセル</Button>
            <Button loading={saving} onClick={() => void applyProposal()}>承認して適用</Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}

function Resource({ label, name, details, children }: {
  label: string; name: string; details: string; children?: React.ReactNode;
}) {
  return (
    <Card component="article" padding="lg" withBorder>
      <Stack gap={6}>
        <Text size="sm" c="indigo" fw={700}>{label}</Text>
        <Title order={3}>{name}</Title>
        <Text size="sm" c="dimmed">{details}</Text>
        {children && <div className="resource-tag">{children}</div>}
      </Stack>
    </Card>
  );
}

function History() {
  const project = useAtomValue(projectAtom);
  if (!project) return null;
  return (
    <Stack gap="lg">
      <Title order={1}>変更履歴</Title>
      <ol className="history">
        {project.revisions.map((revision, index) => (
          <li key={revision.id}>
            <Card padding="lg" withBorder>
              <Group justify="space-between">
                <Group gap="sm">
                  <Badge variant="light">Revision {revision.id}</Badge>
                  {index === 0 && <Badge variant="outline" color="gray">現在の構成</Badge>}
                </Group>
                <Text component="time" dateTime={revision.createdAt} size="sm" c="dimmed">
                  {dateTime.format(new Date(revision.createdAt))}
                </Text>
              </Group>
              <Text mt="sm" fw={600}>{revision.description}</Text>
            </Card>
          </li>
        ))}
      </ol>
      <GenerationHistory projectId={project.id} />
    </Stack>
  );
}

const rootRoute = createRootRoute({ component: Shell, notFoundComponent: () => <Text>ページが見つかりません。</Text> });
const overviewRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Overview });
const historyRoute = createRoute({ getParentRoute: () => rootRoute, path: '/history', component: History });
const conversationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/conversation',
  component: function ProjectConversation() {
    const project = useAtomValue(projectAtom);
    return project && <Conversation project={project} />;
  },
});
const networkRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/network',
  component: function Network() {
    const project = useAtomValue(projectAtom);
    const [icons, setIcons] = useState<ResourceIcons>();
    useEffect(() => { void window.project.readIcons().then(setIcons).catch(() => {}); }, []);
    if (!project) return null;
    const { architecture, version } = projectContext(project);
    const graph = asWorkspace(architecture);
    return <Stack gap="lg">
      <div>
        <Title order={1}>通信経路シミュレーション</Title>
        <Text c="dimmed">{project.name} ・ {project.draft ? '下書き' : '保存済み'} ・ {architecture.region}</Text>
      </div>
      <TrafficLab key={version} graph={graph} icons={icons} sample={architecture.schemaVersion === 1}
        startNetwork={egressSources(graph).length > 0} />
    </Stack>;
  },
});
const projectsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects',
  component: function ProjectList() {
    const [project, setProject] = useAtom(projectAtom);
    const navigate = useNavigate();
    if (!project) return null;
    return <Projects active={project.id} onOpen={next => {
      localStorage.setItem(activeProjectKey, String(next.id));
      setProject(next);
      void navigate({ to: '/' });
    }} />;
  },
});
const router = createRouter({
  routeTree: rootRoute.addChildren([overviewRoute, networkRoute, conversationRoute, historyRoute, projectsRoute]),
  history: createHashHistory(),
});

declare module '@tanstack/react-router' {
  interface Register { router: typeof router }
}

createRoot(document.getElementById('root')!).render(
  <MantineProvider theme={theme} forceColorScheme="light">
    <RouterProvider router={router} />
  </MantineProvider>,
);
