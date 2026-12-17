// =============================================================
// effects.js — カード効果の処理（ゲームロジック）
//
// cards.js の effect.kind ごとに、処理を1つずつ用意している。
//   canUse(game, player, effect)    … 使える状態か（使えないなら理由の文字列を返す）
//   apply(game, player, effect)     … 自分のターンに使ったときの処理
//   respond(game, player, effect)   … 相手の攻撃を受けたときに使ったときの処理
// 画面表示の処理（ui.js）はここを呼ばない。ここも画面には触らない。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Effects = {
  // 攻撃：相手サーバーへダメージ。相手には防御・カウンターの機会が1回ある
  attack: {
    apply: function (game, player, effect) {
      game.startAttack(player.index, effect.damage);
    }
  },

  // ファイアウォール：次に受ける攻撃のダメージを減らす（重ねて使うと軽減量が加算される）
  shield: {
    apply: function (game, player, effect) {
      player.shield += effect.amount;
      game.log(player.name + 'のファイアウォールが起動（次の攻撃を' + effect.amount + '軽減）');
    },
    respond: function (game, player, effect) {
      // 攻撃の処理より先に shield を足すので、この攻撃に効く
      player.shield += effect.amount;
      game.log(player.name + 'がファイアウォールで防御（' + effect.amount + '軽減）');
    }
  },

  // バックアップ：自分のHPを回復
  heal: {
    apply: function (game, player, effect) {
      var healed = SBC.HP.heal(player, effect.amount);
      game.log(player.name + 'のサーバーがHPを' + healed + '回復');
    }
  },

  // 反撃プログラム：相手の攻撃を防ぎ、攻撃してきた相手にダメージ
  counter: {
    respond: function (game, player, effect) {
      var attacker = game.state.players[game.state.pending.attacker];
      game.state.pending.blocked = true;
      SBC.HP.takeDirect(attacker, effect.damage);
      game.log(player.name + 'の反撃プログラム！攻撃を防ぎ、' + attacker.name + 'に' + effect.damage + 'ダメージ');
    }
  },

  // カード取得：中央サーバーから引く
  draw: {
    canUse: function (game) {
      return game.state.deck.length > 0 ? null : '中央サーバーの山札がありません';
    },
    apply: function (game, player, effect) {
      for (var i = 0; i < effect.amount; i++) game.drawFromServer(player);
    }
  }
};
