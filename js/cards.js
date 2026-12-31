// =============================================================
// cards.js — カードデータ（カードの名前・AP・効果・短縮表示・アイコンID）
//
// targetScope: ドラッグ＆ドロップおよび確認画面での対象種別
//   'enemy_any'        … 相手の個人サーバー または 相手のPC
//   'enemy_server'     … 相手の個人サーバーのみ
//   'enemy_inbox'      … 相手の受信トレイ（メール送信攻撃）
//   'self_server'      … 自分の個人サーバー
//   'self_pc'          … 自分のPC（修復・防御）
//   'self_pc_slot'     … 自分のPC増設 または 乗っ取りPCの廃棄入替
//   'self_inbox'       … 自分の受信トレイの未解析メール
//   'central_vault'    … CENTRAL SERVER カード保管庫
//   'central_security' … CENTRAL SERVER セキュリティ管理室
//   'central'          … CENTRAL SERVER データベース／分析室
//   'response'         … 相手の攻撃に対するカウンター
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.CARD_TYPES = {
  attack:  { label: '攻撃' },
  defense: { label: '防御' },
  counter: { label: '反撃' },
  special: { label: '特殊' }
};

SBC.CARD_TIMINGS = {
  main:     '自ターン',
  response: '被攻撃時',
  both:     '自ターン／被攻撃時'
};

SBC.CARD_DEFS = [
  // ---------- 攻撃カード ----------
  {
    id: 'brute_force', name: 'ブルートフォース', type: 'attack', ap: 2,
    effect: { kind: 'attack', attackKind: 'brute_force', damage: 2, pcAttack: true }, timing: 'main', count: 8,
    targetScope: 'enemy_any',
    target: '相手サーバー / 相手PC', verb: '攻撃を実行',
    short: '🖥 -2ダメージ\n💻 PC乗っ取り',
    text: 'サーバーへ2ダメージ（FW軽減可）。PCへ使うと対象PCを乗っ取り（乗っ取り済みならサーバーへ2ダメージ）。',
    real: 'パスワードや鍵を総当たりで試して不正ログインを狙う攻撃です。'
  },
  {
    id: 'malware', name: 'マルウェア感染', type: 'attack', ap: 3,
    effect: { kind: 'attack', attackKind: 'malware', damage: 3, pcAttack: true, apPenalty: 1 }, timing: 'main', count: 6,
    targetScope: 'enemy_any',
    target: '相手サーバー / 相手PC', verb: '攻撃を実行',
    short: '🖥 -3ダメージ\n💻 PC乗っ取り＆AP-1',
    text: 'サーバーへ3ダメージ（FW軽減可）。PCへ使うと対象PCを乗っ取り＋相手AP-1（乗っ取り済みならサーバーへ2ダメージ）。',
    real: 'トロイの木馬などの不正プログラムを端末へ侵入させる攻撃です。'
  },
  {
    id: 'ddos', name: 'DDoS攻撃', type: 'attack', ap: 3,
    effect: { kind: 'attack', attackKind: 'ddos', damage: 3, overload: 2 }, timing: 'main', count: 6,
    targetScope: 'enemy_server', defendHint: 'ダメージを0にすれば過負荷（次ターンAP-2）も防げます',
    target: '相手サーバー', verb: 'DDoSを実行',
    short: '🖥 -3ダメージ\n⚡ 次ターンAP-2',
    text: '相手サーバーに3ダメージ＋過負荷（次ターン開始時の回復AP-2）。FWで軽減可。',
    real: '多数の端末から一斉に大量の通信を送り、サーバーや回線を使えなくする攻撃です。'
  },
  {
    id: 'sql_injection', name: 'SQLインジェクション', type: 'attack', ap: 3,
    effect: { kind: 'attack', attackKind: 'sql_injection', damage: 3, bypassFirewall: true, leakDeck: true }, timing: 'main', count: 6,
    targetScope: 'enemy_server',
    defendHint: 'ファイアウォールは効きません。WAFなら完全に防げます',
    target: '相手サーバー', verb: 'SQLiを実行',
    short: '🛡FW貫通 🖥 -3\n🔍 山札1枚を覗き見',
    text: '通常FWを貫通して3ダメージ＋山札の上1枚を覗き見。WAFで完全防御。',
    real: 'Webアプリへの入力に不正なDB命令を混ぜ、データを盗んだり書き換えたりする攻撃です。通常のWeb通信として届くため、ネットワークのFWだけでは防ぎにくいとされます。'
  },
  {
    id: 'ransomware', name: 'ランサムウェア', type: 'attack', ap: 4,
    effect: { kind: 'attack', attackKind: 'ransomware', damage: 3, pcAttack: true, ransomBonus: 2, apPenalty: 2 }, timing: 'main', count: 4,
    targetScope: 'enemy_any',
    target: '相手サーバー / 相手PC', verb: '実行する',
    short: '🖥 -3（乗っ取りPC有で-5貫通）\n💻 PC乗っ取り＆AP-2',
    text: 'サーバーへ3ダメージ（相手PCが乗っ取り中なら横展開で5ダメージ＆FW貫通）。PCへ使うと乗っ取り＋相手AP-2（乗っ取り済みならサーバーへ2ダメージ）。',
    real: 'データを暗号化し、元に戻すことと引き換えに身代金を要求するマルウェアです。感染PCを足場に、サーバーへ被害が広がることもあります。'
  },
  {
    id: 'phishing', name: 'フィッシング', type: 'attack', ap: 2,
    effect: { kind: 'send_mail', mailKind: 'phishing' }, timing: 'main', count: 6,
    targetScope: 'enemy_inbox',
    target: '相手の受信トレイ', verb: '偽メール送信',
    short: '✉ 偽メール送信\n開封で💻乗っ取り＆次攻撃+2',
    text: 'FW無視で相手の受信トレイに偽メールを送る。開封されるとPC乗っ取り＋次のサーバー攻撃+2＆FW貫通。',
    real: '正規の連絡を装ったメールなどで偽サイトへ誘導し、IDやパスワードを盗む手口です。添付ファイルで端末への感染を狙うこともあります。'
  },
  {
    id: 'social_eng', name: 'ソーシャルEng.', type: 'attack', ap: 2,
    effect: { kind: 'send_mail', mailKind: 'social_eng' }, timing: 'main', count: 5,
    targetScope: 'enemy_inbox',
    target: '相手の受信トレイ', verb: '偽装メール送信',
    short: '✉ 緊急偽装メール送信\n開封でAP-2＆手札漏洩',
    text: '相手の受信トレイに緊急偽装メールを送る。開封されると相手AP-2＋手札1枚がこちらに漏洩。',
    real: '人の焦りや信頼につけ込んで機密情報や操作を引き出す心理攻撃です。'
  },

  // ---------- 防御・カウンターカード ----------
  {
    id: 'firewall', name: 'ファイアウォール', type: 'defense', ap: 2,
    effect: { kind: 'shield', amount: 2 }, timing: 'both', count: 7,
    targetScope: 'self_server',
    target: '自ネットワーク領域', verb: 'FWを展開',
    short: '🛡 次のサーバー被弾 -2\n（※SQLi・メール貫通）',
    text: '次に受けるサーバー攻撃ダメージを2軽減（SQLインジェクション・メール攻撃は防げない）。',
    real: 'ネットワーク境界で不正通信を遮断する仕組みです。'
  },
  {
    id: 'waf', name: 'WAF', type: 'defense', ap: 2,
    effect: { kind: 'waf', amount: 1 }, timing: 'both', count: 6,
    targetScope: 'self_server',
    target: '自ネットワーク領域', verb: 'WAFを展開',
    short: '🧱 SQLi完全防御(0)\nほかの攻撃は -1軽減',
    text: '次に受けるサーバー攻撃がSQLインジェクションなら、ダメージと情報流出を完全に防ぐ。ほかの攻撃は1軽減（FW貫通の攻撃にも有効）。',
    real: 'Webアプリの通信内容を検査し、SQLインジェクション等を防ぎます。'
  },
  {
    id: 'edr', name: 'EDR駆除', type: 'defense', ap: 2,
    effect: { kind: 'edr' }, timing: 'both', count: 6,
    targetScope: 'self_pc',
    target: '自分のPC', verb: 'EDRを実行',
    short: '✨ 乗っ取りPCを修復\n🛡 PC攻撃を完全防御',
    text: '自ターンは乗っ取りPC1台を修復。PC攻撃を受けたときは侵入を完全防御。',
    real: 'PCの動きを監視・記録して不審な挙動を見つけ、隔離や調査、復旧を助ける仕組みです。'
  },
  {
    id: 'backup', name: 'バックアップ', type: 'defense', ap: 2,
    effect: { kind: 'heal', amount: 3 }, timing: 'main', count: 6,
    targetScope: 'self_server',
    target: '自分のサーバー', verb: '復元を実行',
    short: '💙 サーバーHP +3（最大10）\n⚡ 過負荷のAP減も回復',
    text: 'サーバーHPを3回復（最大10）。このターンにDDoSの過負荷で減ったAPを取り戻し、認証流出も解除する。',
    real: '安全な控えからサーバーを復旧し、障害や被害から回復します。'
  },
  {
    id: 'honeypot', name: 'ハニーポット', type: 'defense', ap: 3,
    effect: { kind: 'honeypot' }, timing: 'main', count: 5,
    targetScope: 'central_security',
    target: 'セキュリティ管理室（罠設置）', verb: 'ハニーポット設置',
    short: '🍯 中央サーバーに罠設置\n相手アクセス検知＆AP-1',
    text: 'CENTRAL SERVERに監視トラップを設置（最大2個）。相手が施設にアクセスすると検知通知＋相手AP-1。',
    real: 'あえて攻撃者を誘い込むおとりシステムを設置し、不正アクセスを早期検知する手法です。'
  },
  {
    id: 'counter_program', name: '反撃プログラム', type: 'counter', ap: 2,
    effect: { kind: 'counter', damage: 1 }, timing: 'response', count: 5,
    targetScope: 'response',
    target: '相手の攻撃', verb: '反撃を実行',
    short: '⛨ 攻撃を完全防御\n⚔ 相手サーバーに1ダメージ',
    text: '相手の攻撃（サーバー／PC両方）を防ぎ、相手サーバーに1ダメージ返す。',
    real: 'ゲーム用の架空効果です（実務では報復攻撃は推奨されず法的問題になります）。'
  },

  // ---------- 特殊行動カード ----------
  {
    id: 'summon_pc', name: 'PC召喚・入替', type: 'special', ap: 2,
    effect: { kind: 'summon_pc' }, timing: 'main', count: 6,
    targetScope: 'self_pc_slot',
    target: 'PC増設 / 乗っ取りPC', verb: 'PC召喚／入替',
    short: '💻 PC増設（最大AP+2＆AP+1）\n♻ 乗っ取りPC廃棄入替',
    text: '正常PCを1台召喚（上限3台・最大AP+2＆AP+1）。乗っ取りPCを選べば廃棄して新品へ入替（こちらもAP+1）。',
    real: '端末増設で処理能力を高めたり、侵害端末を廃棄してクリーンな端末へ入れ替える運用です。'
  },
  {
    id: 'mail_scan', name: 'メール解析', type: 'special', ap: 1,
    effect: { kind: 'mail_scan' }, timing: 'main', count: 6,
    targetScope: 'self_inbox',
    target: '受信トレイの未解析メール', verb: 'メール解析',
    short: '🔍 メール1通を安全検査\n正規／詐欺・罠を完全判別',
    text: '受信トレイの未解析メール1通を安全に検査し、正規か危険（詐欺／相手の罠）かを判別する。',
    real: '送信元認証やサンドボックス解析で、開く前に危険なメールを見抜きます。'
  },
  {
    id: 'card_search', name: 'カード検索', type: 'special', ap: 2,
    effect: { kind: 'card_search' }, timing: 'main', count: 5,
    targetScope: 'central_vault',
    target: 'カード保管庫（種類指定検索）', verb: 'カードを検索',
    short: '🔎 保管庫から種類指定検索\n欲しい系統を1枚取得',
    text: 'カード保管庫で種類（攻撃／防御／反撃／特殊）を指定し、山札から該当カードを1枚探して取得する。',
    real: '必要なセキュリティ資材や対策ツールを保管庫から目的に応じて検索・調達する行動です。'
  },
  {
    id: 'intel_card', name: '情報カード', type: 'special', ap: 1,
    effect: { kind: 'store_intel' }, timing: 'main', count: 0,
    targetScope: 'central',
    target: 'データベース / 情報分析室', verb: 'DBに保存',
    short: '💾 DBへ特殊情報として保存\n🔬 分析室で次攻撃+2＆貫通',
    text: 'データベースから取得する機密データ。使うとDBへ保存、情報分析室（AP2）で分析すると相手防御暴露＆次攻撃+2・FW貫通。',
    real: 'ログ断片や構成情報などのインテリジェンスデータ。分析で決定打になります。'
  },
  {
    id: 'acquire', name: 'カード取得', type: 'special', ap: 1,
    effect: { kind: 'draw', amount: 1 }, timing: 'main', count: 4,
    targetScope: 'central_vault',
    target: 'カード保管庫', verb: 'カード取得',
    short: '🃏 山札から1枚ドロー',
    text: 'カード保管庫（山札）からカードを1枚取得。',
    real: '共有施設から新しいリソースを補充する行動です。'
  }
];

SBC.CARDS = {};
SBC.CARD_DEFS.forEach(function (def) { SBC.CARDS[def.id] = def; });
