import type { CodexFailure } from '../../shared/codex';

export function codexFailureMessage(result: CodexFailure, action: 'フォームを生成' | '回答を生成' | '分析' | '一覧を取得') {
  if (result.status === 'login-required') return '先にターミナルで npm run probe:codex -- login を実行してください。';
  if (result.status === 'unavailable') return 'Codex CLI が見つかりません。未インストールの場合は npm install -g @openai/codex を実行してください。インストール済みの場合は PATH または ARCHLAB_CODEX_BIN を確認し、同じターミナルからアプリを起動してください。';
  if (result.status === 'cancelled') return '生成を停止しました。';
  if (result.status === 'failed') {
    if (result.stage === 'model/unavailable') return '指定モデルまたは推論レベルが利用できません。AI 設定で更新し、選び直してください。';
    if (result.stage === 'busy') return '別の Codex 処理が実行中です。終了後に再試行してください。';
    const detail = [result.stage, result.code].filter(value => value !== undefined).join(' / ');
    if (detail) return `Codex で${action}できませんでした（${detail}）。`;
  }
  return `Codex で${action}できませんでした。`;
}
