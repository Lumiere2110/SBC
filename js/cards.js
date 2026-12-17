// =============================================================
// cards.js — カードデータ（カードの名前・AP・効果はすべてここで管理）
//
// 新しいカードを追加するときは CARD_DEFS に1件足します。
//   id        : プログラム内で使う名前（英数字）
//   name      : 画面に出す名前
//   type      : 'attack' | 'defense' | 'counter' | 'special'（色分けに使う）
//   ap        : 使うのに必要なAP
//   effect    : 効果の種類と数値。処理の中身は effects.js にある
//   timing    : 'main'     … 自分のターンにだけ使える
//               'response' … 相手の攻撃を受けたときだけ使える
//               'both'     … どちらでも使える
//   count     : 中央サーバーの山札に入る枚数
//   target    : 使用対象（確認画面・演出で表示）
//   verb      : 確認画面の実行ボタンの文字
//   text      : ゲーム内での効果の説明（ゲームのルール）
//   real      : 元になった実際の技術の簡単な説明（ゲームのルールとは別物）
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

// カードの種類ごとの表示名
SBC.CARD_TYPES = {
  attack:  { label: '攻撃' },
  defense: { label: '防御' },
  counter: { label: 'カウンター' },
  special: { label: '特殊行動' }
};

// 使用タイミングの表示名
SBC.CARD_TIMINGS = {
  main:     '自分のターン',
  response: '相手の攻撃を受けたとき',
  both:     '自分のターン／相手の攻撃を受けたとき'
};

SBC.CARD_DEFS = [
  {
    id: 'basic_attack', name: '基本攻撃', type: 'attack', ap: 2,
    effect: { kind: 'attack', damage: 2 }, timing: 'main', count: 14,
    target: '相手の個人サーバー', verb: '攻撃を実行',
    text: '相手サーバーに2ダメージ。',
    real: '不正な通信を送りつけてサーバーに負荷をかけるような攻撃をイメージしています。'
  },
  {
    id: 'strong_attack', name: '強力攻撃', type: 'attack', ap: 3,
    effect: { kind: 'attack', damage: 4 }, timing: 'main', count: 10,
    target: '相手の個人サーバー', verb: '攻撃を実行',
    text: '相手サーバーに4ダメージ。',
    real: '大量の通信を集中させてサービスを止めようとする攻撃（DDoS攻撃など）をイメージしています。'
  },
  {
    id: 'firewall', name: 'ファイアウォール', type: 'defense', ap: 2,
    effect: { kind: 'shield', amount: 2 }, timing: 'both', count: 9,
    target: '自分の個人サーバー', verb: '防御を実行',
    text: '次に受ける攻撃のダメージを2減らす。相手の攻撃を受けたときに使うと、その攻撃に効く。',
    real: '実際のファイアウォールは、決めたルールに従って通信を通したり止めたりするしくみです。'
  },
  {
    id: 'backup', name: 'バックアップ', type: 'defense', ap: 2,
    effect: { kind: 'heal', amount: 3 }, timing: 'main', count: 9,
    target: '自分の個人サーバー', verb: '回復を実行',
    text: '自分のサーバーのHPを3回復（最大20）。',
    real: '実際のバックアップは、データの写しを別の場所に保存しておき、壊れたときに元に戻せるようにすることです。'
  },
  {
    id: 'counter_program', name: '反撃プログラム', type: 'counter', ap: 2,
    effect: { kind: 'counter', damage: 1 }, timing: 'response', count: 9,
    target: '相手の攻撃（防いだあと相手の個人サーバーへ）', verb: '反撃を実行',
    text: '相手の攻撃を防ぎ（ダメージ0）、相手に1ダメージ。',
    real: 'ゲーム用の架空の効果です。実際には攻撃者へ仕返しをすることは推奨されず、法律上の問題にもなります。'
  },
  {
    id: 'acquire', name: 'カード取得', type: 'special', ap: 2,
    effect: { kind: 'draw', amount: 1 }, timing: 'main', count: 9,
    target: '中央共有サーバー', verb: 'カードを取得',
    text: '中央サーバーからカードを1枚取得。',
    real: 'ゲーム用の行動です。共有サーバーからリソースを手に入れることを表しています。'
  }
];

// id からカード定義を引くための表（CARDS.firewall のように使う）
SBC.CARDS = {};
SBC.CARD_DEFS.forEach(function (def) { SBC.CARDS[def.id] = def; });
