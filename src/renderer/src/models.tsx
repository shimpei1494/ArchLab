import { Alert, Button, Group, Modal, NativeSelect, Stack, Text } from '@mantine/core';
import { atom, useAtom, useAtomValue } from 'jotai';
import { useEffect, useState } from 'react';
import { resolveChoice, supported, type Choice, type ModelInfo, type Preferences, type Purpose } from '../../shared/models';
import { codexFailureMessage } from './codex-notice';

const settings = atom<Preferences>({});
const catalog = atom<ModelInfo[]>([]);
const labels = {
  default: '既定', explain: '質問・解説', design: '構成案・レビュー', analysis: 'リポジトリ分析', form: 'UI 生成',
};

function Picker({ label, choice, onChange, fallback, disabled }: {
  label: string; choice?: Choice; onChange: (value?: Choice) => void; fallback: string; disabled?: boolean;
}) {
  const models = useAtomValue(catalog);
  const current = models.find(m => m.model === choice?.model);
  return <Group gap="xs" align="end" wrap="nowrap">
    <NativeSelect size="xs" flex={2} label={label} value={choice?.model ?? ''} disabled={disabled}
      onChange={event => onChange(event.target.value ? { model: event.target.value } : undefined)}>
      <option value="">{fallback}</option>
      {choice && !current && <option value={choice.model}>{choice.model}（要確認）</option>}
      {models.map(m => <option key={m.model} value={m.model}>{m.displayName}</option>)}
    </NativeSelect>
    {choice && <NativeSelect size="xs" flex={1} label={label + 'の推論'} value={choice.effort ?? ''}
      disabled={disabled} onChange={event => onChange({ model: choice.model, effort: event.target.value || undefined })}>
      <option value="">自動</option>
      {choice.effort && !current?.efforts.includes(choice.effort) && <option value={choice.effort}>要確認</option>}
      {current?.efforts.map(e => <option key={e}>{e}</option>)}
    </NativeSelect>}
  </Group>;
}

function useModelList() {
  const [, setModels] = useAtom(catalog);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  async function refresh() {
    setError('');
    setLoading(true);
    try {
      const result = await window.codex.models();
      if (result.status === 'listed') setModels(result.models);
      else {
        setModels([]);
        setError(codexFailureMessage(result, '一覧を取得'));
      }
    } catch { setError('モデル一覧を取得できませんでした。'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  return { refresh, error, loading };
}

export function ModelSettings() {
  const [saved, setSaved] = useAtom(settings);
  const [draft, setDraft] = useState<Preferences | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => { void window.codex.preferences().then(setSaved).catch(() => setError(true)); }, []);
  return <>
    <Button size="xs" variant="default" onClick={() => setDraft(saved)}>AI 設定</Button>
    <Modal opened={!!draft} onClose={() => setDraft(null)} title="AI モデルの個人設定" size="lg">
      {error && <Alert color="red">設定を読み書きできませんでした。</Alert>}
      {draft && <SettingsForm draft={draft} setDraft={setDraft} save={async () => {
        try {
          await window.codex.setPreferences(draft);
          setSaved(draft);
          setError(false);
          setDraft(null);
        } catch { setError(true); }
      }} />}
    </Modal>
  </>;
}

function SettingsForm({ draft, setDraft, save }: {
  draft: Preferences; setDraft: (draft: Preferences) => void; save: () => void;
}) {
  const { refresh, error, loading } = useModelList();
  const models = useAtomValue(catalog);
  const invalid = Object.values(draft).some(value => value && !supported(models, value));
  return <Stack>
    <Text size="sm">この端末の全プロジェクトに適用します。送信時に一度だけ変更できます。</Text>
    {error && <Alert color="orange">{error}</Alert>}
    {(Object.keys(labels) as (keyof Preferences)[]).map(key =>
      <Picker key={key} label={labels[key]} choice={draft[key]}
        fallback={key === 'default' ? 'Codex に従う' : '既定を使用'}
        onChange={value => setDraft({ ...draft, [key]: value })} />)}
    {invalid && !loading && <Text c="orange" size="sm">利用できないモデルや推論レベルを選び直してください。</Text>}
    <Group justify="space-between">
      <Button variant="subtle" loading={loading} onClick={refresh}>一覧を更新</Button>
      <Button onClick={save} disabled={invalid || loading}>設定を保存</Button>
    </Group>
  </Stack>;
}

export function OneTimeModel({ purposes, choice, onChange, disabled }: {
  purposes: Purpose[]; choice?: Choice; onChange: (value?: Choice) => void; disabled?: boolean;
}) {
  const prefs = useAtomValue(settings);
  const { error, loading, refresh } = useModelList();
  const defaults = purposes.map(p => {
    const c = resolveChoice(prefs, p);
    return c ? [c.model, c.effort].filter(Boolean).join(' · ') : 'Codex の既定';
  });
  return <Stack gap={4}>
    <Picker label="今回のモデル" choice={choice} onChange={onChange} disabled={disabled}
      fallback={new Set(defaults).size === 1 ? defaults[0] : '用途別の設定を使用'} />
    {!choice && new Set(defaults).size > 1 && purposes.map((p,i) =>
      <Text size="xs" key={p}>{labels[p]}　{defaults[i]}</Text>)}
    {error && !loading && <Text size="xs" c="orange">{error} <button type="button" onClick={refresh}>再取得</button></Text>}
  </Stack>;
}
