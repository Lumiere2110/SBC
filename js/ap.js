// =============================================================
// ap.js — AP（アクションポイント）管理
// 正常なPCが多いほど最大AP・ターン開始時の回復APが増える。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.AP = {
  // 現在の正常なPC台数に応じた最大AP（基本4 + 正常PC1台につき2、上限10）
  maxFor: function (player) {
    var healthy = SBC.Player.healthyPcCount(player);
    return Math.min(SBC.Config.MAX_AP, SBC.Config.BASE_AP + healthy * SBC.Config.AP_PER_PC);
  },

  // ターン開始時：最大APへリセット（前のターンの残りは加算しない）。過負荷があれば差し引く
  refill: function (player) {
    var max = SBC.AP.maxFor(player);
    var penalty = Math.min(player.overload || 0, Math.max(0, max - 1));
    player.overload = 0;
    player.overloadLoss = penalty; // このターンに過負荷で失ったAP（『バックアップ』で取り戻せる）
    player.ap = Math.max(1, max - penalty);
    return { ap: player.ap, max: max, overloadUsed: penalty };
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
  },

  // 増やす（現在の最大APまで）。PCが乗っ取られて残りAPが最大APを上回っているときも、減らしはしない
  gain: function (player, amount) {
    var max = SBC.AP.maxFor(player);
    var before = player.ap;
    player.ap = Math.max(before, Math.min(max, player.ap + amount));
    return player.ap - before;
  },

  // 強制的に減らす（0未満にはならない）
  lose: function (player, amount) {
    var before = player.ap;
    player.ap = Math.max(0, player.ap - amount);
    return before - player.ap;
  }
};
