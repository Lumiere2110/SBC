// =============================================================
// ui.js — 画面表示と入力の受け付け
// ゲームのルールや計算はここに書かない。game.js の操作を呼び、
// 結果の state を見て画面を描き直すだけにする。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.UI = (function () {
  var game;
  // 手札を見せている相手（null = 誰にも見せていない＝カバー表示中）
  var revealedFor = null;
  // 直前に見せたカード取得結果（同じ結果を二度出さないため）
  var shownDraw = null;
  var newCardFor = null; // 「NEW」印を付けるプレイヤー
  var returning = false;  // 防御のあと、攻撃側へ画面を戻すところか
  var lastPhase = null;   // 前回描画したときの phase

  var $ = function (id) { return document.getElementById(id); };
  var PLAYER_COLORS = ['var(--p0)', 'var(--p1)'];

  // ---------- 小さな部品 ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // PC の絵（SVG）
  function pcSvg(size) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5">' +
      '<rect x="6" y="8" width="52" height="34" rx="3"/><rect x="11" y="13" width="42" height="24" fill="currentColor" opacity=".15"/>' +
      '<path d="M24 50h16M32 42v8"/><path d="M15 20h14M15 26h22M15 32h10" stroke-width="2" opacity=".7"/></svg>';
  }
  // サーバーの絵（SVG）。big のときは中央サーバー用にLEDを点滅させる
  function serverSvg(w, h, big) {
    var units = big ? 6 : 3, rows = '';
    var uh = (h - 8) / units;
    for (var i = 0; i < units; i++) {
      var y = 4 + i * uh;
      rows += '<rect x="4" y="' + y + '" width="' + (w - 8) + '" height="' + (uh - 3) + '" rx="2"/>' +
        '<circle class="' + (big ? 'led' : '') + '" cx="' + (w - 14) + '" cy="' + (y + uh / 2 - 1) + '" r="2.5" fill="#4ade80" stroke="none"/>' +
        '<circle class="' + (big ? 'led' : '') + '" cx="' + (w - 22) + '" cy="' + (y + uh / 2 - 1) + '" r="2.5" fill="#22d3ee" stroke="none"/>' +
        '<path d="M12 ' + (y + uh / 2 - 1) + 'h' + (w * 0.4) + '" opacity=".6"/>';
    }
    return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" fill="none" stroke="currentColor" stroke-width="2">' + rows + '</svg>';
  }

  // カードの表面（cardId から作る）。opts.handIndex があれば使用ボタン付き
  function cardFace(cardId, opts) {
    opts = opts || {};
    var def = SBC.CARDS[cardId];
    var c = el('div', 'card t-' + def.type);
    var top = el('div', 'c-top');
    top.appendChild(el('span', 'c-type', SBC.CARD_TYPES[def.type].label));
    top.appendChild(el('span', 'c-ap', 'AP ' + def.ap));
    c.appendChild(top);
    c.appendChild(el('div', 'c-name', def.name));
    c.appendChild(el('div', 'c-text', def.text));
    c.appendChild(el('div', 'c-timing', '使用：' + SBC.CARD_TIMINGS[def.timing]));
    if (opts.handIndex !== undefined) {
      c.appendChild(el('div', 'c-why', opts.why || ''));
      var btns = el('div', 'c-buttons');
      var use = el('button', 'btn use', opts.response ? 'これで防ぐ' : '使う');
      use.type = 'button';
      use.disabled = !!opts.why;
      use.title = opts.why || '';
      use.addEventListener('click', function () { act(function () { return game.playCard(opts.handIndex); }); });
      var info = el('button', 'btn', '詳細');
      info.type = 'button';
      info.addEventListener('click', function () { showDetail(cardId); });
      btns.appendChild(use); btns.appendChild(info);
      c.appendChild(btns);
      if (opts.why) c.classList.add('disabled');
      else if (opts.response) c.classList.add('highlight');
    }
    return c;
  }

  // ---------- 操作の共通処理 ----------
  function act(fn) {
    newCardFor = null;
    var r = fn();
    if (!r.ok) $('access-note').textContent = r.reason;
    else $('access-note').textContent = '';
    render();
  }

  // ---------- 描画 ----------
  function render() {
    var s = game.state;
    var acting = game.actingPlayerIndex();
    // 操作するべき人が変わったら、カバーを出して手札を隠す
    if (s.phase !== 'over' && revealedFor !== null && revealedFor !== acting) {
      // 防御側から手番プレイヤーへ戻る（＝同じターンの続き）かどうか
      returning = s.phase === 'main' && lastPhase === 'response';
      revealedFor = null;
    }
    lastPhase = s.phase;

    renderTurnIndicator();
    s.players.forEach(function (_, i) { renderPlayer(i); });
    renderCenter();
    renderHand();
    renderOverlays();
  }

  function renderTurnIndicator() {
    var s = game.state;
    var box = $('turn-indicator');
    box.innerHTML = '';
    box.appendChild(el('span', 'num', 'ターン ' + s.turnNumber));
    var who = el('span', 'who', s.players[s.current].name + ' のターン');
    who.style.color = PLAYER_COLORS[s.current];
    box.appendChild(who);
  }

  function renderPlayer(i) {
    var s = game.state;
    var p = s.players[i];
    var panel = $('player-' + i);
    panel.innerHTML = '';
    panel.classList.toggle('active', s.current === i && s.phase !== 'over');

    var head = el('div', 'player-head');
    head.appendChild(el('h2', '', p.name));
    var tag;
    if (s.phase === 'response' && s.pending.defender === i) tag = el('span', 'tag defend', '防御タイミング');
    else if (s.current === i && s.phase !== 'over') tag = el('span', 'tag turn', '手番');
    else tag = el('span', 'tag', '待機中');
    head.appendChild(tag);
    panel.appendChild(head);

    // PC と 個人サーバー
    var low = p.hp <= SBC.Config.MAX_HP * 0.3;
    var dev = el('div', 'devices');
    dev.style.color = PLAYER_COLORS[i];
    var pc = el('div', 'device'); pc.innerHTML = pcSvg(58) + 'PC';
    var sv = el('div', 'device' + (low ? ' hurt' : '')); sv.innerHTML = serverSvg(54, 70, false) + '個人サーバー';
    if (low) sv.style.color = 'var(--danger)';
    dev.appendChild(pc); dev.appendChild(sv);
    panel.appendChild(dev);

    // HP（数値とゲージ）
    var hp = el('div', 'stat');
    var hpRow = el('div', 'stat-row');
    hpRow.appendChild(el('span', '', 'サーバーHP'));
    hpRow.appendChild(el('strong', '', Math.max(0, p.hp) + ' / ' + SBC.Config.MAX_HP));
    hp.appendChild(hpRow);
    var bar = el('div', 'bar' + (low ? ' low' : ''));
    var fill = el('div');
    fill.style.width = Math.max(0, p.hp) / SBC.Config.MAX_HP * 100 + '%';
    bar.appendChild(fill);
    hp.appendChild(bar);
    panel.appendChild(hp);

    // AP（数値と目盛り）
    var ap = el('div', 'stat');
    var apRow = el('div', 'stat-row');
    apRow.appendChild(el('span', '', 'AP'));
    apRow.appendChild(el('strong', '', p.ap + ' / ' + SBC.Config.MAX_AP));
    ap.appendChild(apRow);
    var pips = el('div', 'pips');
    for (var k = 0; k < SBC.Config.MAX_AP; k++) pips.appendChild(el('div', 'pip' + (k < p.ap ? ' on' : '')));
    ap.appendChild(pips);
    panel.appendChild(ap);

    if (p.shield > 0) panel.appendChild(el('div', 'shield', '🛡 ファイアウォール待機中：次の攻撃を ' + p.shield + ' 軽減'));

    // 手札（ここでは常に裏向き。表は下の手札エリアに本人にだけ出す）
    panel.appendChild(el('div', 'zone-title', '手札 ' + p.hand.length + ' 枚'));
    var backs = el('div', 'backs');
    p.hand.forEach(function () { backs.appendChild(el('div', 'card-back')); });
    if (!p.hand.length) backs.appendChild(el('span', 'empty', 'なし'));
    panel.appendChild(backs);

    // 使用済みカード置き場（公開）
    panel.appendChild(el('div', 'zone-title', '使用済みカード置き場 ' + p.discard.length + ' 枚（公開）'));
    var dis = el('div', 'discard');
    p.discard.slice().reverse().forEach(function (id) {
      var d = SBC.CARDS[id];
      dis.appendChild(el('span', 'chip t-' + d.type, d.name));
    });
    if (!p.discard.length) dis.appendChild(el('span', 'empty', 'なし'));
    panel.appendChild(dis);
  }

  function renderCenter() {
    var s = game.state;
    $('deck-count').textContent = s.deck.length;
    var btn = $('btn-access');
    btn.textContent = 'アクセスしてカードを1枚取得（AP ' + SBC.Config.ACCESS_COST + '）';
    var why = revealedFor === null ? 'いまは操作できません' : game.checkAccess(revealedFor);
    btn.disabled = !!why;
    btn.title = why || '';

    // ログ（カードの中身は取得した本人が見ているときだけ表示）
    var log = $('log');
    log.innerHTML = '';
    s.logs.forEach(function (e) {
      var mine = e.secretFor !== undefined && e.secretFor === revealedFor;
      var li = el('li', mine ? 'secret' : (e.text.indexOf('──') === 0 ? 'turn' : ''), mine ? e.secretText : e.text);
      log.appendChild(li);
    });
    log.scrollTop = log.scrollHeight;
  }

  function renderHand() {
    var s = game.state;
    var hand = $('hand');
    hand.innerHTML = '';
    var prompt = $('prompt');
    prompt.className = 'prompt';
    $('btn-pass').classList.add('hidden');
    $('btn-end').classList.remove('hidden');
    $('btn-end').disabled = true;

    if (revealedFor === null) {
      $('hand-title').textContent = '手札は表示されていません';
      prompt.textContent = '画面を交代してください';
      return;
    }
    var p = s.players[revealedFor];
    $('hand-title').textContent = p.name + ' の手札（' + p.hand.length + '枚）— あなたにだけ表示されています';

    var isResponse = s.phase === 'response';
    if (isResponse) {
      var atk = s.players[s.pending.attacker];
      prompt.className = 'prompt response';
      prompt.textContent = '⚠ 防御タイミング：' + atk.name + 'の攻撃（' + s.pending.damage + 'ダメージ）！ ' +
        '防御・カウンターのカードを1枚だけ使えます（残りAP ' + p.ap + '）。使わない場合は「防御しない」。';
      $('btn-pass').classList.remove('hidden');
      $('btn-end').classList.add('hidden');
    } else {
      prompt.textContent = 'あなたのターン：カードを使う／中央サーバーにアクセス。終わったら「ターン終了」。' +
        '残ったAPは相手のターン中の防御に使えます。';
      $('btn-end').disabled = s.phase !== 'main';
    }

    p.hand.forEach(function (id, idx) {
      var c = cardFace(id, { handIndex: idx, why: game.checkCard(revealedFor, idx), response: isResponse });
      if (newCardFor === revealedFor && idx === p.hand.length - 1) c.appendChild(el('span', 'new', 'NEW'));
      hand.appendChild(c);
    });
    if (!p.hand.length) hand.appendChild(el('span', 'empty', '手札がありません'));
  }

  function renderOverlays() {
    var s = game.state;

    // 勝敗画面
    var over = s.phase === 'over';
    $('result').classList.toggle('hidden', !over);
    if (over) {
      var t = $('result-title');
      if (s.winner === 'draw') { t.textContent = '引き分け'; t.style.color = 'var(--special)'; }
      else { t.textContent = s.players[s.winner].name + ' の勝利！'; t.style.color = PLAYER_COLORS[s.winner]; }
      $('result-detail').innerHTML = '';
      s.players.forEach(function (p) {
        $('result-detail').appendChild(el('div', '', p.name + '：サーバーHP ' + Math.max(0, p.hp)));
      });
      $('result-detail').appendChild(el('div', 'note', s.logs[s.logs.length - 1].text));
      $('cover').classList.add('hidden');
      $('draw-modal').classList.add('hidden');
      return;
    }

    // カバー（画面の受け渡し）
    var acting = game.actingPlayerIndex();
    var covered = revealedFor === null;
    $('cover').classList.toggle('hidden', !covered);
    if (covered) {
      var title = $('cover-title');
      title.style.color = PLAYER_COLORS[acting];
      var kind = $('cover-kind');
      if (s.phase === 'response') {
        kind.textContent = '⚠ 防御タイミング';
        title.textContent = s.players[acting].name + ' に画面を渡してください';
      } else {
        kind.textContent = 'ターン ' + s.turnNumber;
        title.textContent = returning ? s.players[acting].name + ' に画面を戻してください'
                                      : s.players[acting].name + ' の番です';
      }
      // 直前の出来事（公開情報だけ）
      var news = $('cover-news');
      news.innerHTML = '';
      s.logs.slice(-4).forEach(function (e) { news.appendChild(el('li', '', e.text)); });
      $('btn-reveal').textContent = s.players[acting].name + '：手札を表示する';
    }

    // カード取得の結果（取得した本人が見ているときだけ）
    var d = s.lastDraw;
    if (d && d !== shownDraw && d.player === revealedFor) {
      shownDraw = d;
      newCardFor = d.player;
      var box = $('draw-card');
      box.innerHTML = '';
      box.appendChild(cardFace(d.cardId));
      $('draw-modal').classList.remove('hidden');
      renderHand(); // NEW 印を付けるため
    }
  }

  // カードの詳細（ゲームの効果と、実際の技術の説明を分けて表示）
  function showDetail(cardId) {
    var def = SBC.CARDS[cardId];
    var body = $('detail-body');
    body.innerHTML = '';
    var wrap = el('div', 'draw-card');
    wrap.appendChild(cardFace(cardId));
    body.appendChild(wrap);
    var real = el('div', 'real');
    real.appendChild(el('div', '', '参考：実際の技術（ゲームの効果とは別物です）'));
    real.appendChild(el('div', '', def.real));
    body.appendChild(real);
    $('detail-modal').classList.remove('hidden');
  }

  // ルール画面のカード一覧（cards.js から自動で作る）
  function buildRulesCards() {
    var box = $('rules-cards');
    SBC.CARD_DEFS.forEach(function (def) {
      var rc = el('div', 'rc t-' + def.type);
      rc.appendChild(el('b', '', def.name + '（' + SBC.CARD_TYPES[def.type].label + '・AP' + def.ap + '）'));
      rc.appendChild(el('div', '', def.text + '　使用：' + SBC.CARD_TIMINGS[def.timing] + '　山札に' + def.count + '枚'));
      rc.appendChild(el('div', 'note', '参考：' + def.real));
      box.appendChild(rc);
    });
  }

  // ---------- 初期化 ----------
  function init() {
    game = new SBC.Game();
    buildRulesCards();
    $('btn-reveal').addEventListener('click', function () {
      revealedFor = game.actingPlayerIndex();
      returning = false;
      render();
    });
    $('btn-end').addEventListener('click', function () { act(function () { return game.endTurn(); }); });
    $('btn-pass').addEventListener('click', function () { act(function () { return game.pass(); }); });
    $('btn-access').addEventListener('click', function () { act(function () { return game.accessServer(); }); });
    $('btn-draw-ok').addEventListener('click', function () { $('draw-modal').classList.add('hidden'); });
    $('btn-detail-close').addEventListener('click', function () { $('detail-modal').classList.add('hidden'); });
    $('btn-rules').addEventListener('click', function () { $('rules-modal').classList.remove('hidden'); });
    $('btn-rules-close').addEventListener('click', function () { $('rules-modal').classList.add('hidden'); });
    $('btn-rematch').addEventListener('click', function () {
      game.reset();
      revealedFor = null; shownDraw = null; newCardFor = null; returning = false;
      $('access-note').textContent = '';
      render();
    });
    $('central-server').innerHTML = serverSvg(110, 130, true);
    $('central-server').style.color = 'var(--cyan)';
    render();
  }

  // テストや確認用に game を外から見られるようにしておく
  return { init: init, getGame: function () { return game; } };
})();

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', SBC.UI.init);
}
