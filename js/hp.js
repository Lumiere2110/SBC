// =============================================================
// hp.js — HP管理
// ダメージと回復の計算はここだけで行う。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.HP = {
  // 攻撃によるダメージ。待機中のファイアウォール（shield）・WAF（waf）で軽減する。
  // opts: { attackKind, bypassFirewall }
  takeAttack: function (player, damage, opts) {
    opts = opts || {};
    var attackKind = opts.attackKind || 'normal';
    var bypassFirewall = !!opts.bypassFirewall;

    // SQLインジェクションは WAF があれば完全にブロック（0ダメージ）
    if (attackKind === 'sql_injection' && player.waf > 0) {
      player.waf = 0;
      return { actual: 0, reduced: damage, fwReduced: 0, wafReduced: damage, wafBlocked: true, fwBypassed: false };
    }

    var remaining = damage;
    var fwReduced = 0;
    var wafReduced = 0;
    var fwBypassed = false;

    if (player.shield > 0) {
      if (bypassFirewall) {
        fwBypassed = true; // 通常FWをすり抜ける（FW自体は消費されない）
      } else {
        fwReduced = Math.min(player.shield, remaining);
        remaining -= fwReduced;
        player.shield = 0; // 1回の攻撃で使い切る
      }
    }

    if (player.waf > 0 && remaining > 0) {
      wafReduced = Math.min(player.waf, remaining);
      remaining -= wafReduced;
      player.waf = 0;
    }

    player.hp -= remaining;
    return {
      actual: remaining,
      reduced: fwReduced + wafReduced,
      fwReduced: fwReduced,
      wafReduced: wafReduced,
      wafBlocked: false,
      fwBypassed: fwBypassed
    };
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
