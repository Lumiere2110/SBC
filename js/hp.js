// =============================================================
// hp.js — HP管理
// ダメージと回復の計算はここだけで行う。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.HP = {
  // 攻撃によるダメージ。待機中のファイアウォール（shield）で軽減し、shield は使い切る。
  // 戻り値：実際に受けたダメージと、軽減した量
  takeAttack: function (player, damage) {
    var reduced = Math.min(player.shield, damage);
    var actual = damage - reduced;
    player.shield = 0;                   // 「次に受ける攻撃」1回で効果はなくなる
    player.hp -= actual;
    return { actual: actual, reduced: reduced };
  },

  // 軽減できない直接ダメージ（反撃プログラムの1ダメージなど）
  takeDirect: function (player, damage) {
    player.hp -= damage;
    return damage;
  },

  // 回復。上限（MAX_HP）を超えない。戻り値：実際に回復した量
  heal: function (player, amount) {
    var before = player.hp;
    player.hp = Math.min(SBC.Config.MAX_HP, player.hp + amount);
    return player.hp - before;
  },

  // HPが0以下か（＝サーバー停止）
  isDown: function (player) {
    return player.hp <= 0;
  }
};
