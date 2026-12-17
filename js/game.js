// =============================================================
// game.js — ゲームの進行役
// player / hp / ap / deck / effects / turn / victory をつなぎ、
// 画面（ui.js）から呼ばれる操作をまとめて提供する。画面には触らない。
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
      pending: null,     // 処理待ちの攻撃 { attacker, defender, cardId, damage, blocked }
      winner: null,      // 勝者の index / 'draw' / null
      logs: []           // ログ { text, secretFor?, secretText? }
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
    this.log('ゲーム開始！各プレイヤーに手札を' + SBC.Config.INITIAL_HAND + '枚配りました');
    SBC.Turn.begin(this);
  },

  // ---------- ログ ----------
  // secretFor を付けると、その人にだけ secretText を見せ、他の人には text を見せる
  log: function (text, secretFor, secretText) {
    var entry = { text: text };
    if (secretFor !== undefined) { entry.secretFor = secretFor; entry.secretText = secretText; }
    this.state.logs.push(entry);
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
    if (s.phase === 'response' && def.timing === 'main') return '自分のターンにだけ使えます';
    if (!SBC.AP.canAfford(player, def.ap)) return 'APが足りません（必要AP ' + def.ap + '）';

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
      return 'APが足りません（必要AP ' + SBC.Config.ACCESS_COST + '）';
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

    var player = s.players[idx];
    var id = player.hand[handIndex];
    var def = SBC.CARDS[id];

    // AP消費 → 手札から取り除く → 使用済みカード置き場へ
    SBC.AP.spend(player, def.ap);
    player.hand.splice(handIndex, 1);
    player.discard.push(id);
    this.log(player.name + 'が『' + def.name + '』を使用（AP-' + def.ap + '）');

    var handler = SBC.Effects[def.effect.kind];
    if (s.phase === 'response') {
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
    if (this.state.phase !== 'response') return { ok: false, reason: 'いまは防御のタイミングではありません' };
    this.log(this.state.players[this.state.pending.defender].name + 'は防御しなかった');
    this.resolveAttack();
    return { ok: true };
  },

  // ---------- 操作：中央サーバーへアクセス ----------
  accessServer: function () {
    var s = this.state;
    var why = this.checkAccess(s.current);
    if (why) return { ok: false, reason: why };
    var player = s.players[s.current];
    SBC.AP.spend(player, SBC.Config.ACCESS_COST);
    this.log(player.name + 'が中央サーバーにアクセス（AP-' + SBC.Config.ACCESS_COST + '）');
    this.drawFromServer(player);
    return { ok: true };
  },

  // ---------- 操作：ターン終了 ----------
  endTurn: function () {
    if (this.state.phase !== 'main') return { ok: false, reason: 'いまはターンを終了できません' };
    SBC.Turn.end(this);
    if (SBC.Victory.isStalemate(this.state)) {
      this.state.winner = 'draw';
      this.state.phase = 'over';
      this.log('山札がなくなり、どちらも攻撃カードを持っていないため引き分け');
    }
    return { ok: true };
  },

  // ---------- 内部処理 ----------
  // 中央サーバーから1枚引いて手札へ。カード名は本人にだけ見えるログにする
  drawFromServer: function (player) {
    var id = SBC.Deck.draw(this.state.deck);
    if (!id) { this.log('中央サーバーの山札がありません'); return null; }
    player.hand.push(id);
    this.state.lastDraw = { player: player.index, cardId: id };
    this.log(player.name + 'が中央サーバーからカードを1枚取得',
      player.index, 'あなたは中央サーバーから『' + SBC.CARDS[id].name + '』を取得');
    return id;
  },

  // 攻撃開始：防御側に防御・カウンターの機会を渡す
  startAttack: function (attackerIndex, damage) {
    var s = this.state;
    var defender = (attackerIndex + 1) % s.players.length;
    s.pending = { attacker: attackerIndex, defender: defender, damage: damage, blocked: false };
    s.phase = 'response';
    this.log(s.players[defender].name + 'のサーバーへ' + damage + 'ダメージの攻撃！（防御タイミング）');
  },

  // 攻撃の結果を確定する（防御・カウンター・パスのあと）
  resolveAttack: function () {
    var s = this.state;
    var p = s.pending;
    var defender = s.players[p.defender];
    if (p.blocked) {
      this.log('攻撃は防がれた（ダメージ0）');
    } else {
      var r = SBC.HP.takeAttack(defender, p.damage);
      this.log(defender.name + 'のサーバーに' + r.actual + 'ダメージ' +
        (r.reduced > 0 ? '（ファイアウォールで' + r.reduced + '軽減）' : ''));
    }
    s.pending = null;
    s.phase = 'main';
    this.updateWinner();
  },

  // 勝敗判定を行い、決着していれば phase を 'over' にする
  updateWinner: function () {
    var w = SBC.Victory.check(this.state);
    if (w !== null) {
      this.state.winner = w;
      this.state.phase = 'over';
      this.log(this.state.players[w].name + 'の勝利！相手のサーバーが停止しました');
    }
  }
};
