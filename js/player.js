// =============================================================
// player.js — プレイヤー情報
// 1人分のデータ（HP・AP・PC一覧・受信トレイ・手札・防御状態など）をつくる。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Player = {
  // 新しいプレイヤーのデータをつくる
  create: function (index) {
    var pcs = [];
    for (var i = 1; i <= SBC.Config.INITIAL_PCS; i++) {
      pcs.push({ id: i, name: 'PC-' + i, status: 'normal' });
    }
    return {
      index: index,                       // 0 = プレイヤー1, 1 = プレイヤー2
      name: 'プレイヤー' + (index + 1),
      hp: SBC.Config.INITIAL_HP,          // 個人サーバーのHP
      ap: 0,                              // 現在のAP（ターン開始時に回復）
      pcs: pcs,                           // 所持しているPCの配列（status: 'normal' | 'hijacked'）
      nextPcId: SBC.Config.INITIAL_PCS + 1,
      hand: [],                           // 手札（カードidの配列）
      field: [],                          // フィールド設置カード（SBC.Field で管理）
      discard: [],                        // 使用済みカード置き場（カードidの配列・両者に公開）
      shield: 0,                          // ファイアウォールで待機中のダメージ軽減量
      waf: 0,                             // WAFで待機中のダメージ軽減量（SQLi完全防御）
      overload: 0,                        // DDoSによる次ターン開始時のAP減少量
      overloadLoss: 0,                    // このターンの開始時に過負荷で失ったAP（『バックアップ』で回復できる量）
      authLeaked: false,                  // フィッシングによる認証流出（次の相手サーバー攻撃+2）
      weaknessFound: false,               // 情報分析室で暴いた弱点（次の自分のサーバー攻撃+2＆FW貫通）
      inbox: [],                          // 受信トレイ（メールの配列）
      intel: []                           // 取得した有力情報（本人だけ閲覧可能）
    };
  },

  healthyPcCount: function (player) {
    var n = 0;
    player.pcs.forEach(function (pc) { if (pc.status === 'normal') n++; });
    return n;
  },

  hijackedPcIndices: function (player) {
    var list = [];
    player.pcs.forEach(function (pc, idx) { if (pc.status === 'hijacked') list.push(idx); });
    return list;
  },

  hasHijackedPc: function (player) {
    return player.pcs.some(function (pc) { return pc.status === 'hijacked'; });
  },

  addPc: function (player) {
    if (player.pcs.length >= SBC.Config.MAX_PCS) return null;
    var pc = { id: player.nextPcId++, name: 'PC-' + (player.nextPcId - 1), status: 'normal' };
    player.pcs.push(pc);
    return pc;
  },

  replacePc: function (player, pcIndex) {
    var old = player.pcs[pcIndex];
    if (!old) return null;
    var fresh = { id: player.nextPcId++, name: 'PC-' + (player.nextPcId - 1), status: 'normal' };
    player.pcs[pcIndex] = fresh;
    return { oldPc: old, newPc: fresh };
  }
};
