// =============================================================
// ai.js — CPU の考え方（ゲームロジック。画面には触らない）
//
// CPU が見てよいのは「公開情報」と「自分の手札」だけ。相手の手札は見ない（ズルをしない）。
// 次の1手を決めて返すだけで、実際の操作は ui.js が game.js を呼んで行う。
//
//   SBC.AI.decide(game, me) → 次の行動
//     { type: 'play', handIndex }  … カードを使う（自分のターン・防御どちらでも）
//     { type: 'access' }           … 中央サーバーにアクセス
//     { type: 'end' }              … ターン終了
//     { type: 'pass' }             … 防御しない
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.AI = (function () {
  // 手札から、条件に合い・今使えるカードの位置を探す（見つからなければ -1）
  function findCard(game, me, test) {
    var hand = game.state.players[me].hand;
    var best = -1;
    for (var i = 0; i < hand.length; i++) {
      if (game.checkCard(me, i) !== null) continue;
      var def = SBC.CARDS[hand[i]];
      if (!test(def)) continue;
      // 同じ条件なら、効果の大きい（APの高い）カードを優先
      if (best === -1 || def.ap > SBC.CARDS[hand[best]].ap) best = i;
    }
    return best;
  }

  // 条件に合い・今使えるカードのうち、いちばんAPの安いもの
  function findCheapest(game, me, test) {
    var hand = game.state.players[me].hand;
    var best = -1;
    for (var i = 0; i < hand.length; i++) {
      if (game.checkCard(me, i) !== null || !test(SBC.CARDS[hand[i]])) continue;
      if (best === -1 || SBC.CARDS[hand[i]].ap < SBC.CARDS[hand[best]].ap) best = i;
    }
    return best;
  }

  function has(game, me, kind) {
    return game.state.players[me].hand.some(function (id) { return SBC.CARDS[id].effect.kind === kind; });
  }

  // ---------- 相手の攻撃を受けたとき ----------
  function decideResponse(game, me) {
    // 1. 反撃プログラムがあれば、攻撃を防いで反撃する
    var i = findCard(game, me, function (d) { return d.effect.kind === 'counter'; });
    if (i >= 0) return { type: 'play', handIndex: i };
    // 2. ファイアウォールがあれば、ダメージを減らす
    i = findCard(game, me, function (d) { return d.effect.kind === 'shield'; });
    if (i >= 0) return { type: 'play', handIndex: i };
    return { type: 'pass' };
  }

  // ---------- 自分のターン ----------
  function decideMain(game, me) {
    var s = game.state;
    var self = s.players[me];
    var enemy = s.players[(me + 1) % s.players.length];

    // 相手のターン中の防御用に、APを2残しておくか（反撃・ファイアウォールを持っているとき）
    var reserve = (has(game, me, 'counter') || has(game, me, 'shield')) ? 2 : 0;
    var spare = function (cost) { return self.ap - cost >= reserve; };

    // 1. 倒せるなら、APを残さずに攻撃する（相手のファイアウォールも考える）
    var finisher = findCard(game, me, function (d) {
      return d.effect.kind === 'attack' && d.effect.damage - enemy.shield >= enemy.hp;
    });
    if (finisher >= 0) return { type: 'play', handIndex: finisher };

    // 2. HPが減っていたらバックアップで回復
    if (self.hp <= SBC.Config.MAX_HP - 3) {
      var heal = findCard(game, me, function (d) { return d.effect.kind === 'heal' && spare(d.ap); });
      if (heal >= 0 && self.hp <= SBC.Config.MAX_HP / 2) return { type: 'play', handIndex: heal };
    }

    // 3. 攻撃（防御用のAPを残せる範囲で）
    //    相手のAP（公開情報）が2以上 ＝ 防御されるかもしれない → 安い攻撃で様子を見る
    //    相手のAPが2未満 ＝ 防御できない → 強い攻撃
    var canBeBlocked = enemy.ap >= 2;
    var atk = findCard(game, me, function (d) { return d.effect.kind === 'attack' && spare(d.ap); });
    if (atk >= 0 && canBeBlocked) {
      var cheap = findCheapest(game, me, function (d) { return d.effect.kind === 'attack' && spare(d.ap); });
      if (cheap >= 0) atk = cheap;
    }
    if (atk >= 0) return { type: 'play', handIndex: atk };

    // 4. 攻撃カードがない・手札が少ないときはカードを補充する（カード取得カード → 中央サーバーの順）
    var noAttack = !has(game, me, 'attack');
    if ((noAttack || self.hand.length <= 3) && s.deck.length > 0) {
      var draw = findCard(game, me, function (d) { return d.effect.kind === 'draw' && spare(d.ap); });
      if (draw >= 0) return { type: 'play', handIndex: draw };
      if (game.checkAccess(me) === null && spare(SBC.Config.ACCESS_COST)) return { type: 'access' };
    }

    // 5. 少しでもHPが減っていて、APに余裕があれば回復
    if (self.hp <= SBC.Config.MAX_HP - 3) {
      var heal2 = findCard(game, me, function (d) { return d.effect.kind === 'heal' && spare(d.ap); });
      if (heal2 >= 0) return { type: 'play', handIndex: heal2 };
    }

    return { type: 'end' };
  }

  // いまの状況で、me（CPU）の次の行動を決める
  function decide(game, me) {
    var s = game.state;
    if (s.phase === 'response') return decideResponse(game, me);
    return decideMain(game, me);
  }

  // 決めた行動を実行する（結果は game の操作と同じ { ok, reason }）
  function perform(game, action) {
    switch (action.type) {
      case 'play': return game.playCard(action.handIndex);
      case 'access': return game.accessServer();
      case 'pass': return game.pass();
      default: return game.endTurn();
    }
  }

  return { decide: decide, perform: perform };
})();
