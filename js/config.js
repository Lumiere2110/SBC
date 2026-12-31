// =============================================================
// config.js — ゲームルールの数値をまとめた場所
// ルールを調整したいときは、まずここの数値を変更してください。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Config = {
  PLAYER_COUNT: 2,      // プレイヤー人数（ローカル1対1）
  INITIAL_HP: 10,       // 個人サーバーの初期HP（耐久値）
  MAX_HP: 10,           // HPの上限（バックアップで回復しても超えない）
  BASE_AP: 4,           // 基本AP（これに正常PC1台あたり AP_PER_PC を加算）
  FIRST_TURN_AP: 4,     // 先攻の最初のターンだけのAP（先攻が有利になりすぎないように）
  AP_PER_PC: 2,         // 正常なPC1台ごとに増える最大AP・回復AP
  INITIAL_PCS: 1,       // 初期PC台数（1台 → 初期最大APは 4+2 = 6）
  MAX_PCS: 3,           // 所持できるPCの上限（3台 → 最大AP 10）
  MAX_AP: 10,           // APの絶対上限
  AP_PER_TURN: 6,       // 基準となる初期AP（互換性用）
  ACCESS_COST: 2,       // カード保管庫（カードを引く）のAP
  FACILITY_COST: 2,     // CENTRAL SERVER各施設アクション（情報取得・過去ログ調査・カード交換・罠設置等）のAP
  MAX_HONEYPOTS: 2,     // 1プレイヤーが設置できるハニーポットの上限
  MAX_CENTRAL_DEF: 2,   // 中央サーバー防御強化の上限
  MAX_SAVED_INFO: 3,    // データベースに保存できる特殊情報の上限
  INITIAL_HAND: 5,      // ゲーム開始時に配る手札の枚数
  RESPONSES_PER_ATTACK: 1, // 攻撃1回に対して使える防御・カウンターの回数
  MAX_INBOX: 4,         // 受信トレイに保持できるメールの最大数
  RANDOM_MAIL_CHANCE: 0.6, // ターン開始時にランダムメールが届く確率
  OVERLOAD_PENALTY: 2   // DDoS攻撃による次ターンAP減少量
};
