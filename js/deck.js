// =============================================================
// deck.js — 中央共有サーバーの山札
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Deck = {
  // cards.js の count に従って山札をつくり、シャッフルする
  // rng はテスト用に差し替えられる乱数関数（省略時は Math.random）
  create: function (rng) {
    rng = rng || Math.random;
    var deck = [];
    SBC.CARD_DEFS.forEach(function (def) {
      for (var i = 0; i < def.count; i++) deck.push(def.id);
    });
    // フィッシャー–イェーツのシャッフル
    for (var j = deck.length - 1; j > 0; j--) {
      var k = Math.floor(rng() * (j + 1));
      var tmp = deck[j]; deck[j] = deck[k]; deck[k] = tmp;
    }
    return deck;
  },

  // 1枚引く。山札が空なら null
  draw: function (deck) {
    return deck.length > 0 ? deck.pop() : null;
  }
};
