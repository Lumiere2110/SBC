// =============================================================
// game.js — ゲームの進行役
// player / hp / ap / deck / effects / turn / victory をつなぎ、
// 画面（ui.js）から呼ばれる操作をまとめて提供する。画面には触らない。
//
// ■ ゲーム状態と演出の分離
//   操作（playCard など）を呼ぶと、数値の計算はその場で一度だけ行われ、
//   起きたことが「イベント」として state.events に順番に積まれる。
//   各イベントには、その時点の状態の写し（snap）が付いている。
//   画面はイベントを1つずつ再生し、snap を表示するので、
//   演出をゆっくり見せても、計算が二重に行われたり、表示と状態が食い違ったりしない。
//
// state.phase（いまの状況）
//   'main'     … 手番プレイヤーが行動中
//   'response' … 攻撃を受けたプレイヤーが防御・カウンターを選ぶ時間
//   'over'     … 決着した
// 各操作は { ok: true } または { ok: false, reason: '理由' } を返す。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Game = function (options) {
  this.options = options || {};
  this.reset();
};

SBC.Game.prototype = {
  // ---------- ゲーム開始・再戦 ----------
  reset: function () {
    var rng = this.options.rng;
    this.state = {
      players: [],
      deck: SBC.Deck.create(rng),
      current: 0,        // 手番プレイヤーの index
      turnNumber: 1,
      phase: 'main',
      pending: null,     // 処理待ちの攻撃 { attacker, defender, damage, blocked, counterDamage }
      winner: null,      // 勝者の index / 'draw' / null
      events: [],        // 起きたことの記録（画面はこれを順番に再生する）
      actionCount: 0     // 何回目の操作か（イベントを操作ごとにまとめるため）
    };
    for (var i = 0; i < SBC.Config.PLAYER_COUNT; i++) {
      this.state.players.push(SBC.Player.create(i));
    }
    // 初期手札を配る
    var self = this;
    this.state.players.forEach(function (pl) {
      for (var n = 0; n < SBC.Config.INITIAL_HAND; n++) {
        var id = SBC.Deck.draw(self.state.deck);
        if (id) pl.hand.push(id);
      }
    });
    SBC.Turn.begin(this);
  },

  // ---------- イベント ----------
  // 起きたことを1件記録する。その時点の状態の写し（snap）を付ける
  emit: function (event) {
    var s = this.state;
    event.id = s.events.length;
    event.action = s.actionCount;
    event.snap = this.snapshot();
    s.events.push(event);
    return event;
  },

  // 画面表示に使う状態の写し（あとで状態が変わっても、この写しは変わらない）
  snapshot: function () {
    var s = this.state;
    return {
      players: s.players.map(function (p) {
        return { hp: p.hp, ap: p.ap, shield: p.shield, hand: p.hand.slice(), discard: p.discard.slice() };
      }),
      deck: s.deck.length,
      current: s.current,
      turnNumber: s.turnNumber,
      phase: s.phase
    };
  },

  // いま操作するべきプレイヤー（攻撃を受けている間は防御側）
  actingPlayerIndex: function () {
    var s = this.state;
    return s.phase === 'response' ? s.pending.defender : s.current;
  },

  // ---------- 使えるかどうかの判定 ----------
  // playerIndex のプレイヤーが、手札の handIndex 番目を今使えるか。使えなければ理由を返す
  checkCard: function (playerIndex, handIndex) {
    var s = this.state;
    var player = s.players[playerIndex];
    var id = player.hand[handIndex];
    if (!id) return '手札にそのカードがありません';
    var def = SBC.CARDS[id];
    if (s.phase === 'over') return 'ゲームは終了しています';
    if (playerIndex !== this.actingPlayerIndex()) return 'いまは操作できません';

    if (s.phase === 'main' && def.timing === 'response') return '相手の攻撃を受けたときだけ使えます';
    if (s.phase === 'response' && def.timing === 'main') return '自分のターンにだけ使えます（攻撃を受けている今は使えません）';
    if (!SBC.AP.canAfford(player, def.ap)) {
      // 防御・カウンターは、前の自分のターンに使わずに残したAPを消費する
      if (s.phase === 'response') return 'APが足りないので防御できません（必要AP ' + def.ap + '・前のターンの残りAP ' + player.ap + '）';
      return 'APが足りません（必要AP ' + def.ap + '・残りAP ' + player.ap + '）';
    }

    var handler = SBC.Effects[def.effect.kind];
    if (handler.canUse) {
      var why = handler.canUse(this, player, def.effect);
      if (why) return why;
    }
    return null; // 使える
  },

  // 中央サーバーにアクセスできるか
  checkAccess: function (playerIndex) {
    var s = this.state;
    if (s.phase !== 'main' || playerIndex !== s.current) return '自分のターンにだけアクセスできます';
    if (s.deck.length === 0) return '中央サーバーの山札がありません';
    if (!SBC.AP.canAfford(s.players[playerIndex], SBC.Config.ACCESS_COST)) {
      return 'APが足りません（必要AP ' + SBC.Config.ACCESS_COST + '・残りAP ' + s.players[playerIndex].ap + '）';
    }
    return null;
  },

  // ---------- 操作：カードを使う ----------
  // 自分のターンなら通常の使用、攻撃を受けている最中なら防御・カウンターとして使う
  playCard: function (handIndex) {
    var s = this.state;
    var idx = this.actingPlayerIndex();
    var why = this.checkCard(idx, handIndex);
    if (why) return { ok: false, reason: why };

    s.actionCount++;
    var player = s.players[idx];
    var id = player.hand[handIndex];
    var def = SBC.CARDS[id];
    var isResponse = s.phase === 'response';

    // AP消費 → 手札から取り除く → 使用済みカード置き場へ
    var apBefore = player.ap;
    SBC.AP.spend(player, def.ap);
    player.hand.splice(handIndex, 1);
    player.discard.push(id);
    this.emit({ type: 'cardUsed', player: idx, cardId: id, apBefore: apBefore, apAfter: player.ap, response: isResponse });

    var handler = SBC.Effects[def.effect.kind];
    if (isResponse) {
      handler.respond(this, player, def.effect);
      this.resolveAttack();
    } else {
      handler.apply(this, player, def.effect);
      this.updateWinner();
    }
    return { ok: true };
  },

  // ---------- 操作：防御しない ----------
  pass: function () {
    var s = this.state;
    if (s.phase !== 'response') return { ok: false, reason: 'いまは防御のタイミングではありません' };
    s.actionCount++;
    this.emit({ type: 'pass', player: s.pending.defender });
    this.resolveAttack();
    return { ok: true };
  },

  // ---------- 操作：中央サーバーへアクセス ----------
  accessServer: function () {
    var s = this.state;
    var why = this.checkAccess(s.current);
    if (why) return { ok: false, reason: why };
    s.actionCount++;
    var player = s.players[s.current];
    var apBefore = player.ap;
    SBC.AP.spend(player, SBC.Config.ACCESS_COST);
    this.emit({ type: 'access', player: player.index, apBefore: apBefore, apAfter: player.ap });
    this.drawFromServer(player);
    return { ok: true };
  },

  // ---------- 操作：ターン終了 ----------
  endTurn: function () {
    var s = this.state;
    if (s.phase !== 'main') return { ok: false, reason: 'いまはターンを終了できません' };
    s.actionCount++;
    SBC.Turn.end(this);
    if (SBC.Victory.isStalemate(s)) {
      s.winner = 'draw';
      s.phase = 'over';
      this.emit({ type: 'gameOver', winner: 'draw' });
    }
    return { ok: true };
  },

  // ---------- 内部処理 ----------
  // 中央サーバーから1枚引いて手札へ。カード名は取得した本人にだけ見せる（画面側で判定）
  drawFromServer: function (player) {
    var id = SBC.Deck.draw(this.state.deck);
    if (!id) return null;
    player.hand.push(id);
    this.emit({ type: 'draw', player: player.index, cardId: id });
    return id;
  },

  // 攻撃開始：防御側に防御・カウンターの機会を渡す
  startAttack: function (attackerIndex, damage) {
    var s = this.state;
    var defender = (attackerIndex + 1) % s.players.length;
    s.pending = { attacker: attackerIndex, defender: defender, damage: damage, blocked: false, counterDamage: 0 };
    s.phase = 'response';
    this.emit({ type: 'attackDeclared', attacker: attackerIndex, defender: defender, damage: damage });
  },

  // 攻撃の結果を確定する（防御・カウンター・パスのあと）。ダメージ計算はここで一度だけ行う
  resolveAttack: function () {
    var s = this.state;
    var p = s.pending;
    var defender = s.players[p.defender];
    var attacker = s.players[p.attacker];
    s.pending = null;
    s.phase = 'main';

    if (p.blocked) {
      this.emit({ type: 'damageCalc', attacker: p.attacker, defender: p.defender, base: p.damage, reduced: 0, actual: 0, blocked: true });
    } else {
      var hpBefore = defender.hp;
      var shieldBefore = defender.shield;
      var r = SBC.HP.takeAttack(defender, p.damage);
      this.emit({ type: 'damageCalc', attacker: p.attacker, defender: p.defender, base: p.damage,
        shieldBefore: shieldBefore, reduced: r.reduced, actual: r.actual, blocked: false });
      this.emit({ type: 'hpChange', player: p.defender, before: hpBefore, after: defender.hp, cause: 'attack', amount: r.actual });
    }
    // 反撃プログラムの1ダメージ（攻撃ではないのでファイアウォールでは軽減されない）
    if (p.counterDamage > 0) {
      var aBefore = attacker.hp;
      SBC.HP.takeDirect(attacker, p.counterDamage);
      this.emit({ type: 'hpChange', player: p.attacker, before: aBefore, after: attacker.hp, cause: 'counter', amount: p.counterDamage });
    }
    this.updateWinner();
  },

  // 勝敗判定を行い、決着していれば phase を 'over' にする
  updateWinner: function () {
    var w = SBC.Victory.check(this.state);
    if (w !== null) {
      this.state.winner = w;
      this.state.phase = 'over';
      this.emit({ type: 'gameOver', winner: w });
    }
  }
};
