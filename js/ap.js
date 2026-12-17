// =============================================================
// ap.js — AP（アクションポイント）管理
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.AP = {
  // ターン開始時：APを AP_PER_TURN に「する」（前のターンの残りは足さない＝持ち越さない）
  refill: function (player) {
    player.ap = Math.min(SBC.Config.MAX_AP, SBC.Config.AP_PER_TURN);
  },

  // 足りるかどうか
  canAfford: function (player, cost) {
    return player.ap >= cost;
  },

  // 消費する。足りなければ false を返して何もしない
  spend: function (player, cost) {
    if (!SBC.AP.canAfford(player, cost)) return false;
    player.ap -= cost;
    return true;
  }
};
