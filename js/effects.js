// =============================================================
// effects.js — カード効果の処理（ゲームロジック）
//
// cards.js の effect.kind ごとに、処理を1つずつ用意している。
//   canUse(game, player, effect)    … 使える状態か（使えないなら理由の文字列を返す）
//   apply(game, player, effect)     … 自分のターンに使ったときの処理
//   respond(game, player, effect)   … 相手の攻撃を受けたときに使ったときの処理
//
// 数値の計算はここで「一度だけ」行い、起きたことは game.emit() でイベントとして記録する。
// 画面（ui.js）はそのイベントを順番に再生するだけで、ここは画面には触らない。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Effects = {
  // 攻撃：攻撃を宣言する。ダメージの計算は、相手が防御・カウンターを選んだあと（game.resolveAttack）
  attack: {
    apply: function (game, player, effect) {
      game.startAttack(player.index, effect.damage);
    }
  },

  // ファイアウォール：次に受ける攻撃のダメージを減らす（重ねて使うと軽減量が加算される）
  // 攻撃を受けたときに使うと、ダメージ計算より先に shield が増えるので、その攻撃に効く
  shield: {
    apply: function (game, player, effect) {
      player.shield += effect.amount;
      game.emit({ type: 'shieldUp', player: player.index, amount: effect.amount, shieldAfter: player.shield, response: false });
    },
    respond: function (game, player, effect) {
      player.shield += effect.amount;
      game.emit({ type: 'shieldUp', player: player.index, amount: effect.amount, shieldAfter: player.shield, response: true });
    }
  },

  // バックアップ：自分のHPを回復
  heal: {
    apply: function (game, player, effect) {
      var before = player.hp;
      var healed = SBC.HP.heal(player, effect.amount);
      game.emit({ type: 'heal', player: player.index, amount: healed, hpBefore: before, hpAfter: player.hp });
    }
  },

  // 反撃プログラム：相手の攻撃を防ぐ。相手への1ダメージは、ダメージ計算のあと（game.resolveAttack）で与える
  counter: {
    respond: function (game, player, effect) {
      var pending = game.state.pending;
      pending.blocked = true;
      pending.counterDamage = effect.damage;
      game.emit({ type: 'counter', player: player.index, attacker: pending.attacker, damage: effect.damage });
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
