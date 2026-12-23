// =============================================================
// cards.js — カードデータ（カードの名前・AP・効果はすべてここで管理）
//
// targetScope: ドラッグ＆ドロップおよび確認画面での対象種別
//   'enemy_any'    … 相手の個人サーバー または 相手のPC
//   'enemy_server' … 相手の個人サーバーのみ
//   'enemy_inbox'  … 相手の受信トレイ（メール送信攻撃）
//   'self_server'  … 自分の個人サーバー
//   'self_pc'      … 自分のPC（修復・防御）
//   'self_pc_slot' … 自分のPC増設 または 乗っ取りPCの廃棄入替
//   'self_inbox'   … 自分の受信トレイの未解析メール
//   'response'     … 相手の攻撃に対するカウンター
//   'central'      … 中央共有サーバー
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
  // ---------- 攻撃カード（すべて実在のサイバー攻撃手法） ----------
  {
    id: 'brute_force', name: 'ブルートフォース攻撃', type: 'attack', ap: 2,
    effect: { kind: 'attack', attackKind: 'brute_force', damage: 2, pcAttack: true }, timing: 'main', count: 8,
    targetScope: 'enemy_any',
    target: '相手の個人サーバー または 相手のPC', verb: '総当たり攻撃を実行',
    text: '【サーバーへ】2ダメージ（FWで軽減可）。【PCへ】認証を総当たりで突破し対象PCを乗っ取る（乗っ取り済みならサーバーへ2ダメージ）。',
    real: 'パスワードや暗号鍵のあらゆる組み合わせを自動で試し続け、不正ログインを狙う総当たり攻撃です。'
  },
  {
    id: 'malware', name: 'マルウェア感染', type: 'attack', ap: 3,
    effect: { kind: 'attack', attackKind: 'malware', damage: 3, pcAttack: true, apPenalty: 1 }, timing: 'main', count: 6,
    targetScope: 'enemy_any',
    target: '相手の個人サーバー または 相手のPC', verb: 'マルウェアを仕込む',
    text: '【サーバーへ】3ダメージ（FWで軽減可）。【PCへ】不正プログラムを仕込み対象PCを乗っ取り＋相手APを1奪う。',
    real: 'ウイルスやトロイの木馬などの不正プログラムを端末やサーバーへ侵入させ、乗っ取りや破壊を行う攻撃です。'
  },
  {
    id: 'ddos', name: 'DDoS攻撃', type: 'attack', ap: 3,
    effect: { kind: 'attack', attackKind: 'ddos', damage: 3, overload: 2 }, timing: 'main', count: 6,
    targetScope: 'enemy_server',
    target: '相手の個人サーバー', verb: 'DDoS攻撃を実行',
    text: '相手サーバーに3ダメージ＋過負荷を付与（相手は次のターン開始時の回復AP-2）。ファイアウォールで軽減可能。',
    real: '大量の端末から一斉にアクセスを集中させ、サーバーの処理能力や帯域を枯渇させる攻撃です。'
  },
  {
    id: 'sql_injection', name: 'SQLインジェクション', type: 'attack', ap: 3,
    effect: { kind: 'attack', attackKind: 'sql_injection', damage: 3, bypassFirewall: true, leakDeck: true }, timing: 'main', count: 6,
    targetScope: 'enemy_server',
    target: '相手の個人サーバー', verb: 'SQLiを実行',
    text: '通常ファイアウォールを貫通して3ダメージ＋山札の上1枚を覗き見。WAFで完全防御（0ダメージ）。',
    real: 'Webアプリの入力欄に不正なデータベース命令を混ぜ、通常のネットワークFWをすり抜けて情報を奪う攻撃です。'
  },
  {
    id: 'ransomware', name: 'ランサムウェア', type: 'attack', ap: 4,
    effect: { kind: 'attack', attackKind: 'ransomware', damage: 3, pcAttack: true, ransomBonus: 2, apPenalty: 2 }, timing: 'main', count: 4,
    targetScope: 'enemy_any',
    target: '相手の個人サーバー または 相手のPC', verb: 'ランサムウェアを実行',
    text: '【サーバーへ】3ダメージ（相手のPCが乗っ取り中なら横展開で5ダメージ＆FW貫通）。【PCへ】乗っ取り＋相手AP-2。',
    real: '端末やサーバーのデータを暗号化して業務を止めるマルウェアです。感染PCからサーバーへ横展開することがあります。'
  },
  {
    id: 'phishing', name: 'フィッシング', type: 'attack', ap: 2,
    effect: { kind: 'send_mail', mailKind: 'phishing' }, timing: 'main', count: 6,
    targetScope: 'enemy_inbox',
    target: '相手の受信トレイ（偽装メール送信）', verb: '偽メールを送信',
    text: 'FWを無視して相手の受信トレイに巧妙な偽メールを送る。相手が開くとPC1台が乗っ取られ、次のこちらの攻撃+2。',
    real: '正規の連絡を装ったメールでURLや添付ファイルを開かせ、認証情報奪取や端末乗っ取りを狙う攻撃です。'
  },
  {
    id: 'social_eng', name: 'ソーシャルエンジニアリング', type: 'attack', ap: 2,
    effect: { kind: 'send_mail', mailKind: 'social_eng' }, timing: 'main', count: 5,
    targetScope: 'enemy_inbox',
    target: '相手の受信トレイ（なりすましメール送信）', verb: '偽装メールを送信',
    text: '相手の受信トレイに緊急連絡を装うメールを送る。相手が開くと相手AP-2＋相手の手札1枚をこちらに公開。',
    real: '技術的な穴ではなく、人の焦りや信頼につけ込んで機密情報や操作を引き出す心理的な攻撃手法です。'
  },

  // ---------- 防御・カウンターカード ----------
  {
    id: 'firewall', name: 'ファイアウォール', type: 'defense', ap: 2,
    effect: { kind: 'shield', amount: 2 }, timing: 'both', count: 7,
    targetScope: 'self_server',
    target: '自分の個人サーバー', verb: 'FWを展開',
    text: '次に受けるサーバー攻撃のダメージを2軽減（DDoS等に有効。SQLインジェクション・メール攻撃は防げない）。',
    real: 'ネットワーク境界でルールに従って不正な通信を遮断する仕組みです。正規ポート経由の攻撃にはWAF等が必要です。'
  },
  {
    id: 'waf', name: 'WAF', type: 'defense', ap: 2,
    effect: { kind: 'waf', amount: 2 }, timing: 'both', count: 6,
    targetScope: 'self_server',
    target: '自分の個人サーバー', verb: 'WAFを展開',
    text: '次のサーバー攻撃を2軽減。相手がSQLインジェクションならダメージと情報流出を完全に防ぐ（0ダメージ）。',
    real: 'Web Application Firewall。Webアプリの通信内容まで検査し、SQLインジェクション等の攻撃を防ぎます。'
  },
  {
    id: 'edr', name: 'EDR / ウイルス駆除', type: 'defense', ap: 2,
    effect: { kind: 'edr' }, timing: 'both', count: 6,
    targetScope: 'self_pc',
    target: '自分のPC', verb: 'EDRを実行',
    text: '【自分ターン】乗っ取られたPC1台を正常に修復。【PC攻撃を受けたとき】そのPC乗っ取り攻撃を完全防御。',
    real: 'PC（エンドポイント）の不審な挙動を監視・検知し、マルウェア感染の阻止や隔離・駆除を行う仕組みです。'
  },
  {
    id: 'backup', name: 'バックアップ', type: 'defense', ap: 2,
    effect: { kind: 'heal', amount: 3 }, timing: 'main', count: 6,
    targetScope: 'self_server',
    target: '自分の個人サーバー', verb: 'バックアップ復元',
    text: '自分のサーバーのHPを3回復（最大10）。さらにDDoS過負荷・認証流出などの異常状態も解除する。',
    real: '安全な場所に保管したデータの写しからサーバーを復旧し、障害やランサムウェア被害から回復します。'
  },
  {
    id: 'counter_program', name: '反撃プログラム', type: 'counter', ap: 2,
    effect: { kind: 'counter', damage: 1 }, timing: 'response', count: 5,
    targetScope: 'response',
    target: '相手の攻撃（防いだあと相手の個人サーバーへ）', verb: '反撃を実行',
    text: '相手の攻撃（サーバー／PCどちらでも）を防ぎ（ダメージ0）、相手サーバーに1ダメージ。',
    real: 'ゲーム用の架空の効果です。実際には攻撃者への報復攻撃は推奨されず、法的問題にもなります。'
  },

  // ---------- 特殊行動カード ----------
  {
    id: 'summon_pc', name: 'PC召喚・入替', type: 'special', ap: 2,
    effect: { kind: 'summon_pc' }, timing: 'main', count: 6,
    targetScope: 'self_pc_slot',
    target: '自分のPC増設スロット または 乗っ取りPC', verb: 'PCを召喚／入替',
    text: '新しい正常PCを1台召喚（上限3台・最大AP+2＆AP+1）。乗っ取りPCを選べば古いPCを捨てて新品に入替できる。',
    real: '端末を増設して処理能力を高めたり、侵害された古い端末を廃棄してクリーンな端末へ入れ替える運用を表します。'
  },
  {
    id: 'mail_scan', name: 'メール解析', type: 'special', ap: 1,
    effect: { kind: 'mail_scan' }, timing: 'main', count: 6,
    targetScope: 'self_inbox',
    target: '自分の受信トレイの未解析メール', verb: 'メールを解析',
    text: '受信トレイのメール1通を安全に検査し、正規メール（報酬）か詐欺／相手の罠メールかを完全に判別する。',
    real: 'メールヘッダー・送信元認証（SPF/DKIM/DMARC）・サンドボックス解析で、開く前に危険を見抜く対策です。'
  },
  {
    id: 'intel_card', name: '情報カード', type: 'special', ap: 1,
    effect: { kind: 'store_intel' }, timing: 'main', count: 0,
    targetScope: 'central',
    target: 'CENTRAL SERVER（データベースへ保存／情報分析室で分析）', verb: 'DBに保存する',
    text: 'データベースから取得する機密データ。そのまま使うとDBへ特殊情報として保存でき、情報分析室（AP2）で分析すると相手の防御暴露＆次の攻撃+2・FW貫通！',
    real: 'ログ断片や構成情報などのインテリジェンスデータ。単体でも保管価値があり、分析することで攻撃や防御の決定打になります。'
  },
  {
    id: 'acquire', name: 'カード取得', type: 'special', ap: 2,
    effect: { kind: 'draw', amount: 1 }, timing: 'main', count: 4,
    targetScope: 'central',
    target: '中央共有サーバー', verb: 'カードを取得',
    text: '中央サーバーからカードを1枚取得。',
    real: 'ゲーム用の行動です。共有サーバーからリソースを手に入れることを表しています。'
  }
];

// id からカード定義を引くための表（CARDS.firewall のように使う）
SBC.CARDS = {};
SBC.CARD_DEFS.forEach(function (def) { SBC.CARDS[def.id] = def; });
