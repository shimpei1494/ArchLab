import { Card, Stack, Text, Title } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import type { WorkspaceArchitecture } from '../../shared/architecture';
import { asWorkspace, type LegacyArchitecture } from '../../shared/project';
import { autoArrange, WorkspaceDiagram } from './workspace-diagram';

export function ArchitectureDiagram({ architecture }: { architecture: LegacyArchitecture }) {
  const graph = useMemo(() => asWorkspace(architecture), [architecture]);
  const [layout, setLayout] = useState<{ graph: WorkspaceArchitecture; positions: WorkspaceArchitecture['positions']; fallback?: boolean }>();

  useEffect(() => {
    let active = true;
    void autoArrange(graph).then(positions => {
      if (active) setLayout({ graph, positions });
    }).catch(() => {
      if (active) setLayout({ graph, positions: [], fallback: true });
    });
    return () => { active = false; };
  }, [graph]);

  const current = layout?.graph === graph ? layout : undefined;
  return (
    <Stack component="section" aria-labelledby="diagram-heading" gap="sm">
      <Title id="diagram-heading" order={2}>AWS 構成図</Title>
      {current ? <WorkspaceDiagram compact architecture={{ ...graph, positions: current.positions }} editable={false} />
        : <Card withBorder><Text role="status">構成図を配置中…</Text></Card>}
      <Text size="sm" c="dimmed">
        矢印はアプリケーションの論理的な依存関係、点線は WAF の関連付けを示します。VPC 内の通信経路は別途評価します。
        {current?.fallback && ' 自動配置を利用できなかったため、既定の配置を表示しています。'}
      </Text>
    </Stack>
  );
}
