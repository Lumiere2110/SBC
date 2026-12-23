// =============================================================
// victory.js — 勝敗判定
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Victory = {
  // HPが0以下のプレイヤーがいれば、その相手の勝利。
  // 戻り値：勝者の index、決着していなければ null
  check: function (state) {
    var p = state.players;
    if (SBC.HP.isDown(p[0])) return 1;
    if (SBC.HP.isDown(p[1])) return 0;
    return null;
  },

  // 山札が空で、どちらの手札にも直接攻撃カードがない＝もう誰もダメージを与えられないときは引き分け
  // （ゲームが進まなくなるのを防ぐための最低限の判定）
  isStalemate: function (state) {
    return state.deck.length === 0 &&
      state.players.every(function (pl) {
        return pl.hand.every(function (id) { return SBC.CARDS[id].effect.kind !== 'attack'; });
      });
  }
};
