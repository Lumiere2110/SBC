// =============================================================
// turn.js — ターン管理
// ターンの順番：ターン開始 → AP回復 → カード使用・中央サーバーへのアクセス → ターン終了 → 相手へ
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Turn = {
  // ターン開始（AP回復までを行う）
  begin: function (game) {
    var player = game.state.players[game.state.current];
    SBC.AP.refill(player);
    game.state.phase = 'main';
    game.log('── ターン' + game.state.turnNumber + '：' + player.name + 'のターン（AP' + player.ap + '）');
  },

  // ターン終了 → 相手のターンへ移行
  // 残ったAPはそのまま残り、相手ターン中の防御・カウンターに使える。
  // 自分の次のターン開始時に AP_PER_TURN へリセットされる（加算はしない）。
  end: function (game) {
    var s = game.state;
    game.log(s.players[s.current].name + 'がターン終了');
    s.current = (s.current + 1) % s.players.length;
    s.turnNumber++;
    SBC.Turn.begin(game);
  }
};
