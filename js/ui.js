// =============================================================
// ui.js — 画面表示と入力の受け付け
//
// ・ゲームのルールや計算はここに書かない。game.js の操作を呼ぶだけ。
// ・操作の結果はイベントとして game.state.events に積まれる。
//   それを playback.js が1つずつ取り出し、ここで表示・演出する。
// ・盤面（HP・APなど）は「いま表示しているイベントの時点の状態（snap）」を描く。
//   そのため演出をゆっくり見せても、表示と実際の状態が食い違わない。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.UI = (function () {
  var game, pb;
  var revealedFor = null; // 手札を見せている相手（null = カバー表示中）
  var coverFrom = 0;      // カバーに「直前に起きたこと」として出すイベントの始まり
  var confirmCtx = null;  // 確認画面で選んでいるもの
  var animTimer = null;
  // 対戦モード：null（未選択）/ 'cpu'（あなた＝プレイヤー1 対 CPU＝プレイヤー2）/ 'pvp'（2人対戦）
  var mode = null;
  var CPU = 1;            // CPU が操作するプレイヤーの index
  var cpuTimer = null;
  function isCpuTurn() {
    return mode === 'cpu' && game.state.phase !== 'over' && game.actingPlayerIndex() === CPU;
  }

  var $ = function (id) { return document.getElementById(id); };
  var PLAYER_COLORS = ['var(--p0)', 'var(--p1)'];
  var name = function (i) { return SBC.Describe.name(i); };

  // 演出の長さ（ミリ秒）。この間「次へ」は押せない
  var FX_TIME = {
    cardUsed: 600, attackDeclared: 1000, shieldUp: 900, counter: 900, damageCalc: 500,
    hpChange: 1100, heal: 1100, access: 500, draw: 700, pass: 300, turnChange: 300, gameOver: 400
  };

  // ---------- 小さな部品 ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function pcSvg(size) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5">' +
      '<rect x="6" y="8" width="52" height="34" rx="3"/><rect x="11" y="13" width="42" height="24" fill="currentColor" opacity=".15"/>' +
      '<path d="M24 50h16M32 42v8"/><path d="M15 20h14M15 26h22M15 32h10" stroke-width="2" opacity=".7"/></svg>';
  }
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

  // カードの表面
  function cardFace(cardId, big) {
    var def = SBC.CARDS[cardId];
    var c = el('div', 'card t-' + def.type + (big ? ' big' : ''));
    var top = el('div', 'c-top');
    top.appendChild(el('span', 'c-type', SBC.CARD_TYPES[def.type].label));
    top.appendChild(el('span', 'c-ap', 'AP ' + def.ap));
    c.appendChild(top);
    c.appendChild(el('div', 'c-name', def.name));
    c.appendChild(el('div', 'c-text', def.text));
    c.appendChild(el('div', 'c-timing', '使用：' + SBC.CARD_TIMINGS[def.timing]));
    return c;
  }

  // ---------- いま表示する状態 ----------
  // 再生中ならそのイベントの時点の写し、そうでなければ実際の状態
  function viewState() {
    var ev = currentLiveEvent();
    return ev ? ev.snap : game.snapshot();
  }
  function currentLiveEvent() {
    return pb.showing !== null ? game.state.events[pb.showing] : null;
  }
  // 画面に出し終えた（または表示中の）最後のイベントの index
  function lastShownIndex() {
    return pb.showing !== null ? pb.showing : pb.acked;
  }
  function isIdle() { return !pb.isPlaying() && !pb.isReviewing(); }

  // ---------- 描画 ----------
  // anim: { player, hp } … HPの演出中、そのプレイヤーのHPを一時的にこの値で描く
  function render(anim) {
    var v = viewState();
    renderTurnIndicator(v);
    renderPlayer(0, v, anim);
    renderPlayer(1, v, anim);
    renderCenter(v);
    renderLog();
    renderBottom();
    renderOverlays();
    scheduleCpu();
  }

  // ---------- CPU ----------
  // CPU の番で、イベントをすべて見終えていたら、少し考えてから1手だけ行う。
  // 行動のイベントを見終えると再び render → scheduleCpu が呼ばれ、次の1手に進む。
  // （「戻る」で振り返っている間や演出中は、CPU は待つ）
  function scheduleCpu() {
    if (cpuTimer || !isIdle() || !isCpuTurn()) return;
    var mark = game.state.events.length;
    var think = pb.speed === 'fast' ? 400 : 1000;
    cpuTimer = setTimeout(function () {
      cpuTimer = null;
      // 待っている間に状況が変わっていたら何もしない（二重に行動しないため）
      if (!isIdle() || !isCpuTurn() || game.state.events.length !== mark) { render(); return; }
      var r = SBC.AI.perform(game, SBC.AI.decide(game, CPU));
      if (!r.ok) r = game.state.phase === 'response' ? game.pass() : game.endTurn(); // 念のための保険
      if (r.ok) pb.sync(); else render();
    }, think);
  }
  function stopCpu() {
    clearTimeout(cpuTimer);
    cpuTimer = null;
  }

  // モードを選んで新しい対戦を始める
  function startGame(m) {
    stopCpu();
    clearTimeout(animTimer);
    mode = m;
    SBC.Describe.setNames(m === 'cpu' ? ['あなた', 'CPU'] : ['プレイヤー1', 'プレイヤー2']);
    game.reset();
    pb.reset();
    revealedFor = m === 'cpu' ? 0 : null; // CPU戦では画面の受け渡しをしない（あなたの手札だけ表示）
    coverFrom = 0;
    closeConfirm();
    $('mode-label').textContent = m === 'cpu' ? 'CPU対戦' : '2人対戦';
    $('mode').classList.add('hidden');
    render();
  }
  function openModeSelect(canCancel) {
    $('mode-cancel-wrap').classList.toggle('hidden', !canCancel);
    $('mode').classList.remove('hidden');
  }

  function renderTurnIndicator(v) {
    var box = $('turn-indicator');
    box.innerHTML = '';
    box.appendChild(el('span', 'num', 'ターン ' + v.turnNumber));
    var who = el('span', 'who', name(v.current) + ' のターン');
    who.style.color = PLAYER_COLORS[v.current];
    box.appendChild(who);
  }

  // イベントに合わせて、パネルに付ける目印（攻撃対象・防御中など）
  function markFor(i) {
    var ev = currentLiveEvent();
    if (!ev) return '';
    switch (ev.type) {
      case 'attackDeclared': return i === ev.defender ? 'targeted' : (i === ev.attacker ? 'attacking' : '');
      case 'damageCalc': return i === ev.defender ? 'targeted' : '';
      case 'hpChange': return i === ev.player ? 'damaged' : '';
      case 'shieldUp': case 'counter': return i === ev.player ? 'shielded' : '';
      case 'heal': return i === ev.player ? 'healed' : '';
      case 'cardUsed': return i === ev.player ? 'acting' : '';
    }
    return '';
  }

  function renderPlayer(i, v, anim) {
    var p = v.players[i];
    var hpShown = anim && anim.player === i ? anim.hp : p.hp;
    var panel = $('player-' + i);
    panel.innerHTML = '';
    panel.className = 'player-panel p' + i + (v.current === i && v.phase !== 'over' ? ' active' : '');

    var head = el('div', 'player-head');
    head.appendChild(el('h2', '', name(i)));
    var tag;
    var pendingDef = v.phase === 'response' ? (v.current + 1) % 2 : null;
    if (pendingDef === i) tag = el('span', 'tag defend', '防御タイミング');
    else if (v.current === i && v.phase !== 'over') tag = el('span', 'tag turn', '手番');
    else tag = el('span', 'tag', '待機中');
    if (mode === 'cpu' && i === CPU && isIdle() && isCpuTurn()) tag = el('span', 'tag turn thinking', '考え中…');
    if (mode === 'cpu' && i === CPU) head.firstChild.textContent = name(i) + ' 🤖';
    head.appendChild(tag);
    panel.appendChild(head);

    // PC と 個人サーバー
    var low = hpShown <= SBC.Config.MAX_HP * 0.3;
    var mark = markFor(i);
    var dev = el('div', 'devices');
    dev.style.color = PLAYER_COLORS[i];
    var pc = el('div', 'device pc' + (mark === 'attacking' || mark === 'acting' ? ' glow' : ''));
    pc.innerHTML = pcSvg(58) + 'PC';
    var sv = el('div', 'device server' + (low ? ' hurt' : '') + (mark ? ' ' + mark : ''));
    sv.id = 'server-' + i;
    sv.innerHTML = serverSvg(54, 70, false) + '個人サーバー';
    if (low) sv.style.color = 'var(--danger)';
    if (mark === 'targeted') sv.appendChild(el('div', 'mark-label', '攻撃対象'));
    dev.appendChild(pc); dev.appendChild(sv);
    panel.appendChild(dev);

    // HP（数値とゲージ）
    var hp = el('div', 'stat');
    var hpRow = el('div', 'stat-row');
    hpRow.appendChild(el('span', '', 'サーバーHP'));
    var hpNum = el('strong', '', Math.max(0, hpShown) + ' / ' + SBC.Config.MAX_HP);
    hpNum.id = 'hp-num-' + i;
    hpRow.appendChild(hpNum);
    hp.appendChild(hpRow);
    var bar = el('div', 'bar' + (low ? ' low' : ''));
    var fill = el('div');
    fill.id = 'hp-bar-' + i;
    fill.style.width = Math.max(0, hpShown) / SBC.Config.MAX_HP * 100 + '%';
    bar.appendChild(fill);
    hp.appendChild(bar);
    panel.appendChild(hp);

    // AP（数値と目盛り）
    var ap = el('div', 'stat');
    var apRow = el('div', 'stat-row');
    // 相手のターン中に見えているAPは「前のターンの残り」＝防御・カウンターに使えるAP
    apRow.appendChild(el('span', '', v.current === i ? 'AP' : 'AP（前のターンの残り・防御用）'));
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

  function renderCenter(v) {
    $('deck-count').textContent = v.deck;
    var btn = $('btn-access');
    btn.textContent = 'アクセスしてカードを1枚取得（AP ' + SBC.Config.ACCESS_COST + '）';
    // 再生中・カバー中は押せない。理由は確認画面で出すので、条件を満たさなくても押せる
    btn.disabled = !isIdle() || revealedFor === null || game.state.phase !== 'main' || revealedFor !== game.state.current;
    var ev = currentLiveEvent();
    $('central-server').classList.toggle('active', !!ev && (ev.type === 'access' || ev.type === 'draw'));
  }

  // 戦闘ログ：同じ操作・同じプレイヤーのイベントを1つのまとまりにし、新しいまとまりを上に出す
  function renderLog() {
    var events = game.state.events;
    var last = lastShownIndex();
    var blocks = [];
    for (var i = 0; i <= last; i++) {
      var ev = events[i];
      var who = SBC.Describe.actor(ev);
      var lines = SBC.Describe.logLines(ev, revealedFor);
      if (!lines.length) continue;
      var b = blocks[blocks.length - 1];
      if (!b || b.action !== ev.action || b.who !== who) {
        b = { action: ev.action, who: who, lines: [] };
        blocks.push(b);
      }
      b.lines = b.lines.concat(lines);
    }
    var log = $('log');
    log.innerHTML = '';
    if (!blocks.length) log.appendChild(el('div', 'empty', 'まだ何も起きていません'));
    blocks.reverse().forEach(function (b, n) {
      var box = el('div', 'log-block' + (n === 0 ? ' newest' : ''));
      var h = el('div', 'log-who', b.who === null ? '【システム】' : '【' + name(b.who) + '】');
      if (b.who !== null) h.style.color = PLAYER_COLORS[b.who];
      box.appendChild(h);
      b.lines.forEach(function (t) { box.appendChild(el('div', 'log-line', t)); });
      log.appendChild(box);
    });
    log.scrollTop = 0;
  }

  // 下部：イベント表示（再生中・振り返り中） または 手札
  function renderBottom() {
    var s = game.state;
    var prompt = $('prompt');
    prompt.className = 'prompt';

    // 進行ボタン
    $('btn-next').disabled = !pb.canNext();
    $('btn-back').disabled = !pb.canBack();
    var idle = isIdle();
    var canAct = idle && revealedFor !== null && s.phase !== 'over' && revealedFor === game.actingPlayerIndex();
    $('btn-end').classList.toggle('hidden', canAct && s.phase === 'response');
    $('btn-end').disabled = !(canAct && s.phase === 'main');
    $('btn-end').title = canAct ? '' : 'イベントを最後まで確認してから終了できます';
    $('btn-pass').classList.toggle('hidden', !(canAct && s.phase === 'response'));

    var stageEv = pb.isReviewing() ? s.events[pb.reviewing] : currentLiveEvent();
    $('stage').classList.toggle('hidden', !stageEv);
    $('hand-wrap').classList.toggle('hidden', !!stageEv);

    if (stageEv) {
      renderStage(stageEv, pb.isReviewing());
      if (pb.isReviewing()) {
        prompt.className = 'prompt review';
        prompt.textContent = '過去のイベントを表示中です（ゲームの状態は戻っていません）。「次へ」で新しいほうへ戻ります。';
      } else if (pb.busy) {
        prompt.textContent = '演出中…';
      } else if (pb.speed === 'manual') {
        prompt.className = 'prompt wait';
        prompt.textContent = '内容を確認したら「次へ」を押してください。';
      } else {
        prompt.textContent = '自動で進みます（' + SBC.SPEEDS[pb.speed].label + '）。「戻る」で見直すと自動進行は止まります。';
      }
      return;
    }
    renderHand(prompt);
  }

  function renderStage(ev, reviewing) {
    var events = game.state.events;
    var same = events.filter(function (e) { return e.action === ev.action; });
    var step = same.indexOf(ev) + 1;
    $('stage').className = 'stage' + (reviewing ? ' reviewing' : '');
    $('stage-step').textContent = (reviewing ? '【振り返り】' : '') + 'ステップ ' + step + ' / ' + same.length;
    $('stage-title').textContent = SBC.Describe.title(ev);
    var ul = $('stage-lines');
    ul.innerHTML = '';
    SBC.Describe.lines(ev, revealedFor).forEach(function (t) { ul.appendChild(el('li', '', t)); });

    // 左側の大きな表示
    var box = $('stage-card');
    box.innerHTML = '';
    if (ev.type === 'cardUsed') {
      box.appendChild(cardFace(ev.cardId, true));
    } else if (ev.type === 'draw') {
      if (revealedFor === ev.player) box.appendChild(cardFace(ev.cardId, true));
      else box.appendChild(el('div', 'card-back big'));
    } else {
      box.appendChild(bigInfo(ev));
    }
  }

  // カード以外のイベントで、左側に大きく出す要点
  function bigInfo(ev) {
    var b = el('div', 'big-info');
    var main = '', sub = '';
    switch (ev.type) {
      case 'attackDeclared': main = '⚔ ' + ev.damage; sub = name(ev.defender) + 'のサーバーへ'; break;
      case 'shieldUp': main = '🛡 −' + ev.amount; sub = ev.response ? 'この攻撃を軽減' : '次の攻撃を軽減'; break;
      case 'counter': main = '⛨ 0'; sub = '攻撃を防いだ'; break;
      case 'pass': main = '—'; sub = '防御なし'; break;
      case 'damageCalc':
        main = ev.blocked ? '0' : (ev.reduced > 0 ? ev.base + '−' + ev.reduced + '=' + ev.actual : String(ev.actual));
        sub = 'ダメージ'; break;
      case 'hpChange': main = Math.max(0, ev.before) + '→' + Math.max(0, ev.after); sub = name(ev.player) + 'のHP'; break;
      case 'heal': main = ev.hpBefore + '→' + ev.hpAfter; sub = name(ev.player) + 'のHP'; break;
      case 'access': main = 'AP −' + SBC.Config.ACCESS_COST; sub = '中央サーバー'; break;
      case 'turnChange': main = 'ターン ' + ev.turnNumber; sub = name(ev.to) + 'へ'; break;
      case 'gameOver': main = ev.winner === 'draw' ? '引き分け' : '勝利'; sub = ev.winner === 'draw' ? '' : name(ev.winner); break;
    }
    b.appendChild(el('div', 'big-main', main));
    b.appendChild(el('div', 'big-sub', sub));
    return b;
  }

  function renderHand(prompt) {
    var s = game.state;
    var hand = $('hand');
    hand.innerHTML = '';
    if (revealedFor === null) {
      $('hand-title').textContent = '手札は表示されていません';
      prompt.textContent = '画面を交代してください';
      return;
    }
    var p = s.players[revealedFor];
    $('hand-title').textContent = name(revealedFor) + ' の手札（' + p.hand.length + '枚）— あなたにだけ表示されています。カードを選ぶと確認画面が出ます。';
    // 防御タイミングで、しかも防御するのが手札を見ている本人のとき
    var isResponse = s.phase === 'response' && game.actingPlayerIndex() === revealedFor;
    if (s.phase === 'over') {
      prompt.textContent = 'ゲーム終了';
    } else if (isCpuTurn()) {
      prompt.textContent = s.phase === 'response'
        ? 'CPU が防御を考えています…'
        : 'CPU のターンです。CPU が考えています…（CPU の行動も1つずつ表示されます）';
    } else if (isResponse) {
      prompt.className = 'prompt response';
      prompt.textContent = '⚠ 防御タイミング：' + name(s.pending.attacker) + 'の攻撃（' + s.pending.damage + 'ダメージ）！ ' +
        '防御・カウンターのカードを1枚まで使えます（前のターンの残りAP ' + p.ap + ' を消費。足りなければ防御できません）。使わないなら「防御しない」。時間制限はありません。';
    } else {
      prompt.textContent = 'あなたのターン：カードを選ぶ／中央サーバーにアクセス。終わったら「ターン終了」。残ったAPは相手のターン中の防御に使えます。';
    }
    p.hand.forEach(function (id, idx) {
      var why = game.checkCard(revealedFor, idx);
      var c = cardFace(id, false);
      c.classList.add('selectable');
      if (why) c.classList.add('disabled');
      else if (isResponse) c.classList.add('highlight');
      c.appendChild(el('div', 'c-why', why ? '✕ ' + why : '▶ 選んで確認'));
      c.tabIndex = 0;
      c.addEventListener('click', function () { openConfirm({ kind: 'card', handIndex: idx, cardId: id }); });
      c.addEventListener('keydown', function (e) { if (e.key === 'Enter') openConfirm({ kind: 'card', handIndex: idx, cardId: id }); });
      hand.appendChild(c);
    });
    if (!p.hand.length) hand.appendChild(el('span', 'empty', '手札がありません'));
  }

  function renderOverlays() {
    var s = game.state;
    var idle = isIdle();

    // 勝敗画面：決着のイベントを見終えてから出す
    var over = s.phase === 'over' && idle;
    $('result').classList.toggle('hidden', !over);
    if (over) {
      var t = $('result-title');
      if (s.winner === 'draw') { t.textContent = '引き分け'; t.style.color = 'var(--special)'; }
      else { t.textContent = name(s.winner) + ' の勝利！'; t.style.color = PLAYER_COLORS[s.winner]; }
      $('result-detail').innerHTML = '';
      s.players.forEach(function (p, i) {
        $('result-detail').appendChild(el('div', '', name(i) + '：サーバーHP ' + Math.max(0, p.hp)));
      });
      $('cover').classList.add('hidden');
      return;
    }

    // カバー（画面の受け渡し）：2人対戦のときだけ。イベントを最後まで見終えてから出す
    var acting = game.actingPlayerIndex();
    if (mode === 'pvp' && idle && revealedFor !== null && revealedFor !== acting) revealedFor = null;
    var covered = mode === 'pvp' && idle && revealedFor === null;
    $('cover').classList.toggle('hidden', !covered);
    if (!covered) return;

    var events = s.events;
    var lastEv = events[events.length - 1];
    var title = $('cover-title');
    title.style.color = PLAYER_COLORS[acting];
    if (s.phase === 'response') {
      $('cover-kind').textContent = '⚠ 防御タイミング';
      title.textContent = name(acting) + ' に画面を渡してください';
    } else if (!lastEv || lastEv.type === 'turnChange') {
      $('cover-kind').textContent = 'ターン ' + s.turnNumber;
      title.textContent = name(acting) + ' の番です';
    } else {
      $('cover-kind').textContent = '防御の結果が出ました';
      title.textContent = name(acting) + ' に画面を戻してください';
    }
    var news = $('cover-news');
    news.innerHTML = '';
    var items = [];
    for (var i = coverFrom; i < events.length; i++) {
      var who = SBC.Describe.actor(events[i]);
      SBC.Describe.logLines(events[i], null).forEach(function (t) {
        items.push((who === null ? '' : name(who) + '：') + t);
      });
    }
    items.slice(-10).forEach(function (t) { news.appendChild(el('li', '', t)); });
    if (!items.length) news.appendChild(el('li', '', 'ゲーム開始。各プレイヤーに手札を' + SBC.Config.INITIAL_HAND + '枚配りました。'));
    $('btn-reveal').textContent = name(acting) + '：手札を表示する';
  }

  // ---------- 確認画面 ----------
  function openConfirm(ctx) {
    if (!isIdle() || revealedFor === null) return;
    var s = game.state;
    var p = s.players[revealedFor];
    ctx.eventCount = s.events.length; // 確認画面を開いた時点の状態の目印
    confirmCtx = ctx;
    var box = $('confirm-card'), info = $('confirm-info');
    box.innerHTML = ''; info.innerHTML = '';
    var why, rows, okLabel;
    if (ctx.kind === 'card') {
      var def = SBC.CARDS[ctx.cardId];
      why = game.checkCard(revealedFor, ctx.handIndex);
      box.appendChild(cardFace(ctx.cardId, true));
      $('confirm-kind').textContent = s.phase === 'response' ? '防御・カウンターの確認' : 'カード使用の確認';
      rows = [
        ['カード名', def.name],
        ['種類', SBC.CARD_TYPES[def.type].label],
        ['消費AP', def.ap + (s.phase === 'response' ? '（前のターンの残りAP ' : '（いまのAP ') + p.ap + (why ? '' : ' → 使用後 ' + (p.ap - def.ap)) + '）'],
        ['効果', def.text],
        ['使用対象', SBC.Describe.targetText(ctx.cardId, revealedFor)],
        ['使えるとき', SBC.CARD_TIMINGS[def.timing]],
        ['参考（実際の技術）', def.real + '　※ゲームの効果とは別物です']
      ];
      okLabel = def.verb;
    } else {
      why = game.checkAccess(revealedFor);
      var sv = el('div', 'big-info');
      sv.innerHTML = serverSvg(90, 110, true);
      sv.style.color = 'var(--cyan)';
      box.appendChild(sv);
      $('confirm-kind').textContent = '中央サーバーへのアクセスの確認';
      rows = [
        ['行動', '中央共有サーバーにアクセス'],
        ['消費AP', SBC.Config.ACCESS_COST + '（いまのAP ' + p.ap + (why ? '' : ' → 使用後 ' + (p.ap - SBC.Config.ACCESS_COST)) + '）'],
        ['効果', '山札からカードを1枚取得（取ったカードはあなたにだけ見えます）'],
        ['使用対象', '中央共有サーバー（山札 残り' + s.deck.length + '枚）']
      ];
      okLabel = 'アクセスする';
    }
    rows.forEach(function (r) {
      info.appendChild(el('dt', '', r[0]));
      info.appendChild(el('dd', '', r[1]));
    });
    $('confirm-why').textContent = why ? '使えません：' + why : '';
    var ok = $('btn-confirm-ok');
    ok.textContent = okLabel;
    ok.disabled = !!why;
    $('confirm').classList.remove('hidden');
  }

  function closeConfirm() {
    confirmCtx = null;
    $('confirm').classList.add('hidden');
  }

  // 確認画面の「実行」：1回だけ実行する（連打・状態が変わったあとの実行は無視）
  function runConfirm() {
    var ctx = confirmCtx;
    closeConfirm();
    if (!ctx || ctx.eventCount !== game.state.events.length || !isIdle()) return;
    var r;
    if (ctx.kind === 'card') {
      if (game.state.players[revealedFor].hand[ctx.handIndex] !== ctx.cardId) return;
      r = game.playCard(ctx.handIndex);
    } else {
      r = game.accessServer();
    }
    if (r.ok) pb.sync(); else render();
  }

  // ---------- 演出 ----------
  // イベントを表示し、演出が終わったら playback に知らせる
  function showEvent(ev, opts) {
    clearTimeout(animTimer);
    var hpAnim = null;
    if (!opts.replay && ev.type === 'hpChange') hpAnim = { player: ev.player, from: ev.before, to: ev.after };
    if (!opts.replay && ev.type === 'heal') hpAnim = { player: ev.player, from: ev.hpBefore, to: ev.hpAfter };
    render(hpAnim ? { player: hpAnim.player, hp: hpAnim.from } : null);

    if (opts.replay) { pb.finished(ev.id); return; }

    // 一度だけ流す演出
    if (ev.type === 'cardUsed') $('stage-card').firstChild.classList.add('pop');
    if (ev.type === 'attackDeclared') fireBeam(ev.attacker, ev.defender);
    if (ev.type === 'shieldUp' || ev.type === 'counter') addFx('server-' + ev.player, 'fx-shield');
    if (ev.type === 'hpChange') {
      addFx('server-' + ev.player, 'fx-hit');
      floatText('server-' + ev.player, '−' + ev.amount, 'dmg');
    }
    if (ev.type === 'heal' && ev.amount > 0) {
      addFx('server-' + ev.player, 'fx-heal');
      floatText('server-' + ev.player, '+' + ev.amount, 'heal');
    }
    if (hpAnim) tweenHp(hpAnim.player, hpAnim.from, hpAnim.to, FX_TIME.hpChange - 200);

    var id = ev.id;
    animTimer = setTimeout(function () { pb.finished(id); }, FX_TIME[ev.type] || 400);
  }

  function addFx(id, cls) {
    var e = $(id);
    if (e) e.classList.add(cls);
  }
  function floatText(id, text, cls) {
    var e = $(id);
    if (!e) return;
    var f = el('div', 'float ' + cls, text);
    e.appendChild(f);
  }
  // HPの数字とゲージを from から to へ少しずつ変える（表示だけ。状態はすでに確定している）
  function tweenHp(player, from, to, ms) {
    var start = performance.now();
    (function step(now) {
      var t = Math.min(1, (now - start) / ms);
      var v = Math.round(from + (to - from) * t);
      var num = $('hp-num-' + player), bar = $('hp-bar-' + player);
      if (!num || !bar) return;
      num.textContent = Math.max(0, v) + ' / ' + SBC.Config.MAX_HP;
      bar.style.width = Math.max(0, v) / SBC.Config.MAX_HP * 100 + '%';
      if (t < 1) requestAnimationFrame(step);
    })(start);
  }
  // 攻撃側のPCから攻撃対象のサーバーへ光線を飛ばす
  function fireBeam(from, to) {
    var a = $('player-' + from).getBoundingClientRect();
    var b = $('server-' + to).getBoundingClientRect();
    var beam = $('beam');
    var x1 = from === 0 ? a.right : a.left, x2 = b.left + b.width / 2;
    var y = b.top + b.height / 2;
    beam.style.top = y + 'px';
    beam.style.left = Math.min(x1, x2) + 'px';
    beam.style.width = Math.abs(x2 - x1) + 'px';
    beam.className = 'beam ' + (from === 0 ? 'ltr' : 'rtl');
    void beam.offsetWidth; // アニメーションをやり直すため
    beam.classList.add('go');
    setTimeout(function () { beam.className = 'beam hidden'; }, 900);
  }

  // ---------- 初期化 ----------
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

  function init() {
    game = new SBC.Game();
    pb = new SBC.Playback(function () { return game.state.events; }, {
      show: showEvent,
      review: function () { render(); },
      idle: function () { render(); },
      changed: function () { render(); }
    });
    buildRulesCards();

    $('btn-reveal').addEventListener('click', function () {
      revealedFor = game.actingPlayerIndex();
      coverFrom = game.state.events.length;
      render();
    });
    // 「次へ」は、押したときに表示していたイベントの番号を渡す（連打しても1つずつ）
    $('btn-next').addEventListener('click', function () { if (!pb.next(pb.token())) render(); });
    $('btn-back').addEventListener('click', function () { if (!pb.back()) render(); });
    $('btn-end').addEventListener('click', function () {
      if (!isIdle()) return;
      // 成功したら sync が最初のイベントを表示する（そこで描画される）
      if (game.endTurn().ok) pb.sync(); else render();
    });
    $('btn-pass').addEventListener('click', function () {
      if (!isIdle()) return;
      if (game.pass().ok) pb.sync(); else render();
    });
    $('btn-access').addEventListener('click', function () { openConfirm({ kind: 'access' }); });
    $('btn-confirm-ok').addEventListener('click', runConfirm);
    $('btn-confirm-cancel').addEventListener('click', closeConfirm);
    $('speed').addEventListener('change', function () { pb.setSpeed(this.value); render(); });
    $('btn-rules').addEventListener('click', function () { $('rules-modal').classList.remove('hidden'); });
    $('btn-rules-close').addEventListener('click', function () { $('rules-modal').classList.add('hidden'); });
    $('btn-rematch').addEventListener('click', function () { startGame(mode); });
    $('btn-to-mode').addEventListener('click', function () { openModeSelect(false); });
    $('btn-mode').addEventListener('click', function () { openModeSelect(game.state.phase !== 'over'); });
    $('btn-mode-cancel').addEventListener('click', function () { $('mode').classList.add('hidden'); });
    $('btn-mode-cpu').addEventListener('click', function () { startGame('cpu'); });
    $('btn-mode-pvp').addEventListener('click', function () { startGame('pvp'); });
    $('central-server').innerHTML = serverSvg(90, 96, true);
    $('central-server').style.color = 'var(--cyan)';
    render();
    openModeSelect(false); // 最初にモードを選ぶ
  }

  return { init: init, getGame: function () { return game; }, getPlayback: function () { return pb; } };
})();

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', SBC.UI.init);
}
