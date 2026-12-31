// =============================================================
// turn.js — ターン管理
// ターンの順番：ターン開始 → AP回復（＋ランダムメール抽選） → カード使用／メール確認／アクセス → ターン終了
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Turn = {
  // ターン開始（AP回復までを行う）
  begin: function (game) {
    var player = game.state.players[game.state.current];
    var res = SBC.AP.refill(player);
    // 後攻は最初の攻撃を防ぐAPをまだ持っていないので、先攻の最初のターンだけAPを少なくする
    if (game.state.turnNumber === 1) {
      player.ap = Math.min(player.ap, SBC.Config.FIRST_TURN_AP);
      res.ap = player.ap;
    }
    game.state.phase = 'main';
    return res;
  },

  // ターン終了 → 相手のターンへ移行
  // 残ったAPはそのまま残り、相手ターン中の防御・カウンターに使える。
  // 自分の次のターン開始時に正常PCに応じた最大APへリセットされる（加算はしない）。
  end: function (game) {
    var s = game.state;
    var from = s.current;
    s.current = (s.current + 1) % s.players.length;
    s.turnNumber++;
    var res = SBC.Turn.begin(game);
    game.emit({
      type: 'turnChange',
      from: from,
      to: s.current,
      turnNumber: s.turnNumber,
      ap: res.ap,
      maxAp: res.max,
      overloadUsed: res.overloadUsed
    });

    // ランダムイベント：確率で次の手番プレイヤーへメールが届く
    if (!game.options.disableRandomMail && !SBC.Victory.isStalemate(s)) {
      var nextPlayer = s.players[s.current];
      if (nextPlayer.inbox.length < SBC.Config.MAX_INBOX) {
        var mail = SBC.Mail.maybeCreateRandom(game.options.rng);
        if (mail) {
          nextPlayer.inbox.push(mail);
          game.emit({
            type: 'mailArrived',
            player: s.current,
            mailUid: mail.uid,
            subject: mail.subject,
            sender: mail.sender,
            source: 'random'
          });
        }
      }
    }
  }
};
