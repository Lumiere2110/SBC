// =============================================================
// ui.js — 画面表示・ドラッグ＆ドロップ・入力の受け付け
//
// ・ゲームのルールや計算はここに書かない。game.js の操作を呼ぶだけ。
// ・操作の結果はイベントとして game.state.events に積まれる。
//   それを playback.js が1つずつ取り出し、ここで表示・演出する。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.UI = (function () {
  var game, pb;
  var revealedFor = null; // 手札を見せている相手（null = カバー表示中）
  var coverFrom = 0;      // カバーに「直前に起きたこと」として出すイベントの始まり
  var confirmCtx = null;  // 確認画面で選んでいるもの
  var mailModalUid = null;// 開いているメール確認モーダルの mailUid
  var dragCtx = null;     // ドラッグ中のカード { handIndex, cardId }
  var animTimer = null;
  var toastTimer = null;
  var beamTimer = null;   // 攻撃光線を消すタイマー
  var replaying = false;  // 「戻る」から現在のイベントへ戻った直後の連打防止中
  var lastLogIndex = -2;  // 前回ログを描画した最後のイベント番号（スクロール維持用）
  var logFilter = 'all';  // 戦闘ログのフィルタ（'all' | 'battle' | 'central' | 'mail'）
  var mode = null;        // null / 'cpu' / 'pvp'
  var CPU = 1;
  var cpuTimer = null;

  function isCpuTurn() {
    return mode === 'cpu' && game.state.phase !== 'over' && game.actingPlayerIndex() === CPU;
  }
  function isModalOpen() {
    return !$('rules-modal').classList.contains('hidden') ||
      !$('mode').classList.contains('hidden') ||
      !$('confirm').classList.contains('hidden') ||
      !$('mail-modal').classList.contains('hidden') ||
      !$('log-modal').classList.contains('hidden');
  }
  function cancelFx() {
    if (beamTimer !== null) { clearTimeout(beamTimer); beamTimer = null; }
    var beam = $('beam');
    if (beam) beam.className = 'beam hidden';
  }
  function syncPause() {
    var paused = isModalOpen();
    if (pb) pb.setPaused(paused);
    if (paused) stopCpu();
    else { skipHidden(); scheduleCpu(); }
  }
  // 相手の非公開行動は見せる内容がないので、「次へ」を押させずに自動で進める
  function skipHidden() {
    if (!pb || pb.showing === null || pb.busy || pb.paused || pb.isReviewing()) return;
    if (SBC.Describe.isHidden(currentLiveEvent(), revealedFor)) pb.next(pb.showing);
  }

  var $ = function (id) { return document.getElementById(id); };
  var PLAYER_COLORS = ['var(--p0)', 'var(--p1)'];
  var name = function (i) { return SBC.Describe.name(i); };

  // 演出の長さ（ミリ秒）。この間「次へ」は押せない
  var FX_TIME = {
    cardUsed: 600, attackDeclared: 1000, shieldUp: 900, wafUp: 900, edrBlock: 900,
    counter: 900, damageCalc: 500, hpChange: 1100, heal: 1100, overloadApplied: 700,
    pcSummoned: 800, pcReplaced: 800, pcHijacked: 900, pcCleaned: 800,
    mailArrived: 700, mailSent: 900, mailScanned: 700, mailOpened: 600, mailDeleted: 400,
    apChange: 700, intelGained: 700, access: 500, draw: 700, pass: 300, turnChange: 400, gameOver: 400,
    centralAccess: 550, honeypotTriggered: 1000, infoCardGained: 700, infoSaved: 700,
    centralBlocked: 900, cardExchanged: 750, analysisComplete: 900, logsInvestigated: 800,
    tracesAnalyzed: 800, honeypotPlaced: 750, intrusionDetected: 800, centralFortified: 800,
    cardDiscardedFromField: 900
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

  // カードの表面（専用SVGアイコン＋簡潔な効果表示）
  function cardFace(cardId, big, userIndex, target) {
    var def = SBC.CARDS[cardId];
    var c = el('div', 'card t-' + def.type + (big ? ' big' : ''));
    var top = el('div', 'c-top');
    top.appendChild(el('span', 'c-type', SBC.CARD_TYPES[def.type].label));
    top.appendChild(el('span', 'c-ap', 'AP ' + def.ap));
    c.appendChild(top);
    var iconWrap = el('div', 'c-icon');
    iconWrap.innerHTML = SBC.CardIcons.svg(cardId, big ? 48 : 34);
    c.appendChild(iconWrap);
    c.appendChild(el('div', 'c-name', def.name));
    c.appendChild(el('div', 'c-text', big ? def.text : (def.short || def.text)));
    if (big) {
      var tText = userIndex !== undefined ? SBC.Describe.targetText(cardId, userIndex, target) : def.target;
      c.appendChild(el('div', 'c-target', '対象：' + tText));
    }
    c.appendChild(el('div', 'c-timing', SBC.CARD_TIMINGS[def.timing]));
    return c;
  }

  // ---------- いま表示する状態 ----------
  function viewState() {
    var ev = currentLiveEvent();
    return ev ? ev.snap : game.snapshot();
  }
  function currentLiveEvent() {
    return pb.showing !== null ? game.state.events[pb.showing] : null;
  }
  function lastShownIndex() {
    return pb.showing !== null ? pb.showing : pb.acked;
  }
  function isIdle() { return !pb.isPlaying() && !pb.isReviewing(); }

  // ---------- 描画 ----------
  function render(anim, exitingCard) {
    // 2人対戦で操作する人が替わったら、盤面を描く前に手札などを隠す
    if (mode === 'pvp' && isIdle() && revealedFor !== null && revealedFor !== game.actingPlayerIndex()) revealedFor = null;
    var v = viewState();
    renderTurnIndicator(v);
    renderPlayer(0, v, anim, exitingCard);
    renderPlayer(1, v, anim, exitingCard);
    renderCenter(v);
    renderLog();
    renderBottom();
    renderOverlays();
    scheduleCpu();
  }

  // ---------- CPU ----------
  function scheduleCpu() {
    if (cpuTimer || !isIdle() || !isCpuTurn() || isModalOpen()) return;
    var mark = game.state.events.length;
    var think = pb.speed === 'fast' ? 400 : 1000;
    cpuTimer = setTimeout(function () {
      cpuTimer = null;
      if (!isIdle() || !isCpuTurn() || isModalOpen() || game.state.events.length !== mark) { render(); return; }
      var r = SBC.AI.perform(game, SBC.AI.decide(game, CPU));
      if (!r.ok) r = game.state.phase === 'response' ? game.pass() : game.endTurn();
      if (r.ok) pb.sync(); else render();
    }, think);
  }
  function stopCpu() {
    clearTimeout(cpuTimer);
    cpuTimer = null;
  }

  function startGame(m) {
    stopCpu();
    clearTimeout(animTimer);
    clearTimeout(toastTimer);
    if ($('toast')) $('toast').classList.add('hidden');
    cancelFx();
    clearDropHighlights();
    replaying = false;
    lastLogIndex = -2;
    mode = m;
    SBC.Describe.setNames(m === 'cpu' ? ['あなた', 'CPU'] : ['プレイヤー1', 'プレイヤー2']);
    game.reset();
    pb.reset();
    revealedFor = m === 'cpu' ? 0 : null;
    coverFrom = 0;
    closeConfirm();
    closeMailModal();
    $('mode-label').textContent = m === 'cpu' ? 'CPU対戦' : '2人対戦';
    $('mode').classList.add('hidden');
    syncPause();
    render();
  }
  function openModeSelect(canCancel) {
    $('mode-cancel-wrap').classList.toggle('hidden', !canCancel);
    $('mode').classList.remove('hidden');
    syncPause();
  }

  function renderTurnIndicator(v) {
    var box = $('turn-indicator');
    box.innerHTML = '';
    box.appendChild(el('span', 'num', 'ターン ' + v.turnNumber));
    var who = el('span', 'who', name(v.current) + ' のターン');
    who.style.color = PLAYER_COLORS[v.current];
    box.appendChild(who);
  }

  function markFor(i) {
    var ev = currentLiveEvent();
    if (!ev || SBC.Describe.isHidden(ev, revealedFor)) return '';
    switch (ev.type) {
      case 'attackDeclared':
        if (i === ev.defender) return ev.targetType === 'pc' ? 'pc-targeted' : 'targeted';
        return i === ev.attacker ? 'attacking' : '';
      case 'damageCalc': return i === ev.defender && ev.targetType !== 'pc' ? 'targeted' : '';
      case 'hpChange': return i === ev.player ? 'damaged' : '';
      case 'shieldUp': case 'wafUp': case 'counter': case 'edrBlock': return i === ev.player ? 'shielded' : '';
      case 'heal': return i === ev.player ? 'healed' : '';
      case 'cardUsed': return i === ev.player ? 'acting' : '';
    }
    return '';
  }

  function renderPlayer(i, v, anim, exitingCard) {
    var p = v.players[i];
    var hpShown = anim && anim.player === i ? (anim.to !== undefined ? anim.to : anim.hp) : p.hp;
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

    // PC一覧 と 個人サーバー
    var low = hpShown <= SBC.Config.MAX_HP * 0.3;
    var mark = markFor(i);
    var ev = currentLiveEvent();
    var dev = el('div', 'devices');
    dev.style.color = PLAYER_COLORS[i];

    var pcGroup = el('div', 'pc-group');
    p.pcs.forEach(function (pc, pcIdx) {
      var isHijacked = pc.status === 'hijacked';
      var pcTargeted = mark === 'pc-targeted' && ev && ev.pcIndex === pcIdx;
      var pcEl = el('div', 'device pc' + (isHijacked ? ' hijacked' : '') + (mark === 'attacking' || mark === 'acting' ? ' glow' : '') + (pcTargeted ? ' targeted' : ''));
      pcEl.id = 'pc-' + i + '-' + pcIdx;
      pcEl.innerHTML = pcSvg(44) + '<div>' + pc.name + '</div>';
      pcEl.appendChild(el('span', 'pc-badge ' + (isHijacked ? 'bad' : 'ok'), isHijacked ? '乗っ取り中' : '正常'));
      if (pcTargeted) pcEl.appendChild(el('div', 'mark-label', 'PC攻撃対象'));
      pcGroup.appendChild(pcEl);
    });
    if (p.pcs.length < SBC.Config.MAX_PCS) {
      var slot = el('div', 'pc-add-slot', '＋ PC増設\n(' + p.pcs.length + '/' + SBC.Config.MAX_PCS + ')');
      slot.id = 'pc-add-' + i;
      pcGroup.appendChild(slot);
    }
    dev.appendChild(pcGroup);

    var sv = el('div', 'device server' + (low ? ' hurt' : '') + (mark && mark !== 'pc-targeted' ? ' ' + mark : ''));
    sv.id = 'server-' + i;
    sv.innerHTML = serverSvg(50, 64, false) + '個人サーバー';
    if (low) sv.style.color = 'var(--danger)';
    if (mark === 'targeted') sv.appendChild(el('div', 'mark-label', '攻撃対象'));
    dev.appendChild(sv);
    panel.appendChild(dev);

    // HP（数値とゲージ：減少分は赤、増加分は青で強調表示）
    var diff = anim && anim.player === i ? anim : null;
    var hpVal = diff ? Math.max(0, diff.to) : Math.max(0, hpShown);
    var hp = el('div', 'stat');
    var hpRow = el('div', 'stat-row');
    hpRow.appendChild(el('span', '', 'サーバーHP'));
    var hpRight = el('span', '');
    var hpNum = el('strong', '', hpVal + ' / ' + SBC.Config.MAX_HP);
    hpNum.id = 'hp-num-' + i;
    hpRight.appendChild(hpNum);
    if (diff && diff.to < diff.from) {
      hpRight.appendChild(el('span', 'hp-delta loss', '−' + (diff.from - diff.to)));
    } else if (diff && diff.to > diff.from) {
      hpRight.appendChild(el('span', 'hp-delta gain', '+' + (diff.to - diff.from)));
    }
    hpRow.appendChild(hpRight);
    hp.appendChild(hpRow);
    var bar = el('div', 'bar' + (hpVal <= SBC.Config.MAX_HP * 0.3 ? ' low' : ''));
    var fill = el('div', 'bar-fill');
    fill.id = 'hp-bar-' + i;
    var basePct = (diff && diff.to > diff.from ? Math.max(0, diff.from) : hpVal) / SBC.Config.MAX_HP * 100;
    fill.style.width = basePct + '%';
    bar.appendChild(fill);
    if (diff && diff.to < diff.from) {
      var lossBar = el('div', 'bar-diff loss');
      lossBar.style.left = (Math.max(0, diff.to) / SBC.Config.MAX_HP * 100) + '%';
      lossBar.style.width = ((Math.max(0, diff.from) - Math.max(0, diff.to)) / SBC.Config.MAX_HP * 100) + '%';
      bar.appendChild(lossBar);
    } else if (diff && diff.to > diff.from) {
      var gainBar = el('div', 'bar-diff gain');
      gainBar.style.left = (Math.max(0, diff.from) / SBC.Config.MAX_HP * 100) + '%';
      gainBar.style.width = ((Math.max(0, diff.to) - Math.max(0, diff.from)) / SBC.Config.MAX_HP * 100) + '%';
      bar.appendChild(gainBar);
    }
    hp.appendChild(bar);
    panel.appendChild(hp);

    // AP（数値と目盛り：正常なPC台数に応じて上限が変化）
    var maxAp = p.maxAp || SBC.Config.AP_PER_TURN;
    var ap = el('div', 'stat');
    var apRow = el('div', 'stat-row');
    apRow.appendChild(el('span', '', v.current === i ? 'AP' : 'AP（防御用）'));
    apRow.appendChild(el('strong', '', p.ap + ' / ' + maxAp));
    ap.appendChild(apRow);
    var pips = el('div', 'pips');
    for (var k = 0; k < Math.max(maxAp, p.ap); k++) pips.appendChild(el('div', 'pip' + (k < p.ap ? ' on' : '')));
    ap.appendChild(pips);
    panel.appendChild(ap);

    // 🃏 設置カードエリア（サーバー近くのTCGフィールド＋ネットワーク状態）
    // 自分の設置カードは表向き、相手の設置カードは裏向きで秘匿する
    var isSelfView = revealedFor === i;
    var netZone = el('div', 'network-zone');
    netZone.id = 'network-' + i;
    var netHead = el('div', 'network-head');
    netHead.appendChild(el('span', '', '🛡 設置カードエリア（FIELD）'));
    // 再生中の表示は少し前の状態なので、もう開いた・削除したメールは受信トレイから除く
    var inbox = p.inbox.filter(function (m) {
      return game.state.players[i].inbox.some(function (now) { return now.uid === m.uid; });
    });
    var fieldList = p.field || [];
    netHead.appendChild(el('span', 'network-sub', fieldList.length + ' 枚' + (isSelfView ? '（表向き）' : '（裏向き・非公開）')));
    netZone.appendChild(netHead);

    var fcWrap = el('div', 'field-cards');
    fcWrap.id = 'field-' + i;
    fieldList.forEach(function (fc) {
      if (isSelfView) {
        var def = SBC.CARDS[fc.cardId];
        var fCard = el('div', 'field-card faceup t-' + def.type);
        fCard.title = def.name + '：' + def.text;
        var ic = el('div', 'fc-icon');
        ic.innerHTML = SBC.CardIcons.svg(fc.cardId, 26);
        fCard.appendChild(ic);
        fCard.appendChild(el('div', 'fc-name', def.name));
        fCard.appendChild(el('span', 'fc-state', fc.zone === 'central_security' ? '中央監視' : '有効'));
        fcWrap.appendChild(fCard);
      } else {
        // 相手の設置カードはカードIDや種類を一切DOMに出さず裏向き表示
        var back = el('div', 'field-card facedown');
        back.appendChild(el('div', 'fc-back-mark', '?'));
        back.appendChild(el('div', 'fc-back-label', '設置カード'));
        fcWrap.appendChild(back);
      }
    });
    // 効果終了して使用済み置き場へ移動するカードの退場アニメーション
    if (exitingCard && exitingCard.player === i) {
      var exDef = SBC.CARDS[exitingCard.cardId];
      var exCard = el('div', 'field-card faceup exiting t-' + exDef.type);
      var exIc = el('div', 'fc-icon');
      exIc.innerHTML = SBC.CardIcons.svg(exitingCard.cardId, 26);
      exCard.appendChild(exIc);
      exCard.appendChild(el('div', 'fc-name', exDef.name));
      exCard.appendChild(el('span', 'fc-state', '終了→使用済み'));
      fcWrap.appendChild(exCard);
    }
    if (!fcWrap.childNodes.length) {
      fcWrap.appendChild(el('div', 'field-empty', isSelfView ? '防御カードをここへドロップして設置' : '設置カードなし'));
    }
    netZone.appendChild(fcWrap);

    // ネットワーク境界の補助状態（強化FW・弱点解析・過負荷・認証流出）
    var badges = el('div', 'status-badges');
    if (isSelfView && p.shield > 0) badges.appendChild(el('span', 'shield', '🛡 FW軽減 −' + p.shield));
    if (isSelfView && p.waf > 0) badges.appendChild(el('span', 'shield waf', '🧱 WAF有効 −' + p.waf));
    if (isSelfView && p.weaknessFound) badges.appendChild(el('span', 'shield weak', '🎯 次攻撃+2＆貫通'));
    if (p.overload > 0) badges.appendChild(el('span', 'shield overload', '⚡ 過負荷 −' + p.overload));
    if (p.authLeaked) badges.appendChild(el('span', 'shield warn', '🔑 認証流出'));
    if (badges.childNodes.length) netZone.appendChild(badges);
    panel.appendChild(netZone);

    // 受信トレイ（本人のメールはいつでも開ける）
    var inboxBox = el('div', 'inbox-box');
    inboxBox.id = 'inbox-' + i;
    var ibHead = el('div', 'inbox-head');
    ibHead.appendChild(el('span', '', '✉ 受信トレイ（' + inbox.length + '/' + SBC.Config.MAX_INBOX + '）'));
    if (revealedFor === i && inbox.length > 0 && game.state.phase !== 'over') {
      ibHead.appendChild(el('span', '', 'いつでも開封可'));
    }
    inboxBox.appendChild(ibHead);
    var ibList = el('div', 'inbox-list');
    if (!inbox.length) {
      ibList.appendChild(el('span', 'empty', 'メールなし'));
    } else {
      var canOpenMail = revealedFor === i && game.state.phase !== 'over';
      inbox.forEach(function (mail) {
        var btn = el('button', 'mail-item' + (revealedFor === i && mail.inspected ? (mail.safe ? ' safe' : ' danger') : ''));
        btn.type = 'button';
        btn.id = 'mail-item-' + mail.uid;
        btn.disabled = !canOpenMail;
        if (revealedFor === i) {
          var tagCls = mail.inspected ? (mail.safe ? 'safe' : 'danger') : 'unknown';
          var tagTxt = mail.inspected ? (mail.safe ? '安全' : '危険') : '未解析';
          btn.appendChild(el('span', 'mail-tag ' + tagCls, tagTxt));
          btn.appendChild(el('span', 'mail-sub', mail.subject));
          if (canOpenMail) {
            btn.addEventListener('click', function () { openMailModal(mail.uid); });
          }
        } else {
          btn.appendChild(el('span', 'mail-tag unknown', '非公開'));
          btn.appendChild(el('span', 'mail-sub', '受信メール'));
        }
        ibList.appendChild(btn);
      });
    }
    inboxBox.appendChild(ibList);
    panel.appendChild(inboxBox);

    // 取得した有力な情報（本人にだけ表示）
    if (revealedFor === i && p.intel && p.intel.length > 0) {
      var intel = el('div', 'intel-box');
      intel.appendChild(el('div', '', '🔍 取得情報（新しい順・その時点のもの）'));
      p.intel.slice(0, 3).forEach(function (t) { intel.appendChild(el('div', 'intel-row', '・' + t)); });
      panel.appendChild(intel);
    }

    // 手札（裏向き）
    panel.appendChild(el('div', 'zone-title', '手札 ' + p.hand.length + ' 枚'));
    var backs = el('div', 'backs');
    p.hand.forEach(function () { backs.appendChild(el('div', 'card-back')); });
    if (!p.hand.length) backs.appendChild(el('span', 'empty', 'なし'));
    panel.appendChild(backs);

    // 使用済みカード置き場（TCGルール：効果が終わったカードは両者に表向きで公開）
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
    var ev = currentLiveEvent();
    var evVisible = !!ev && !SBC.Describe.isHidden(ev, revealedFor);
    $('central-server').classList.toggle('active', evVisible && (ev.type === 'access' || ev.type === 'draw' || ev.type === 'centralAccess' || ev.type === 'honeypotTriggered'));

    // 自分のCENTRAL SERVER設置状況（ハニーポット・中央防御・DB保存情報・攻撃痕跡）
    var st = $('central-status');
    st.innerHTML = '';
    if (v.central && revealedFor !== null) {
      var myHp = v.central.honeypots[revealedFor] || 0;
      var myDef = v.central.defense[revealedFor] || 0;
      var myDb = (v.central.savedInfo[revealedFor] || []).length;
      st.appendChild(el('span', 'cstat db', '🗄 DB保存：' + myDb + '/' + SBC.Config.MAX_SAVED_INFO));
      st.appendChild(el('span', 'cstat trap', '🍯 ハニーポット：' + myHp + '/' + SBC.Config.MAX_HONEYPOTS));
      st.appendChild(el('span', 'cstat def', '🛡 中央防御：Lv.' + myDef));
      st.appendChild(el('span', 'cstat', '🔎 攻撃痕跡：' + v.central.traceCount + '件'));
    }

    // 4つの共有施設（データベース／カード保管庫／情報分析室／セキュリティ管理室）
    var roomsEl = $('central-rooms');
    roomsEl.innerHTML = '';
    var canClick = isIdle() && revealedFor !== null && game.state.phase === 'main' && revealedFor === game.state.current;
    SBC.Central.ROOMS.forEach(function (room) {
      var card = el('div', 'room-card' + (evVisible && ev.roomId === room.id ? ' room-active' : ''));
      card.id = 'room-' + room.id;
      card.appendChild(el('div', 'room-title', room.icon + ' ' + room.name));
      var actWrap = el('div', 'room-actions');
      room.actions.forEach(function (act) {
        var btn = el('button', 'room-btn');
        btn.type = 'button';
        btn.disabled = !canClick;
        var why = canClick ? game.checkCentralAction(revealedFor, act.id) : null;
        if (why) btn.classList.add('btn-dim');
        btn.title = why ? 'クリックして理由を確認：' + why : act.desc;
        btn.appendChild(el('span', '', act.label));
        var badgeTxt = act.requiresCard ? '要カード AP' + act.cost : 'AP' + act.cost;
        btn.appendChild(el('span', 'room-ap' + (act.requiresCard ? ' req-card' : ''), badgeTxt));
        btn.addEventListener('click', function () {
          if (act.requiresCard) {
            var idxInHand = game.state.players[revealedFor].hand.indexOf(act.requiresCard);
            if (idxInHand >= 0) {
              openConfirm({ kind: 'card', handIndex: idxInHand, cardId: act.requiresCard });
              return;
            }
          }
          openConfirm({ kind: 'central', actionId: act.id });
        });
        actWrap.appendChild(btn);
      });
      card.appendChild(actWrap);
      roomsEl.appendChild(card);
    });
  }

  // 短い通知トースト（重要な行動を画面上部に一時表示）
  function showToast(entry) {
    if (!entry) return;
    var t = $('toast');
    if (!t) return;
    var whoPrefix = entry.who !== null ? '【' + name(entry.who) + '】' : '';
    t.textContent = entry.icon + ' ' + whoPrefix + entry.text;
    t.className = 'toast tone-' + entry.tone;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 2200);
  }

  // コンパクト通知バー＆詳細ログモーダル更新（フィールド中心UI・ログ依存を軽減）
  function collectLogRows(filterCat) {
    var events = game.state.events;
    var last = lastShownIndex();
    var rows = [];
    if (mode === 'pvp' && revealedFor === null) return rows; // 画面の受け渡し中は、どちらの行動も出さない
    for (var i = 0; i <= last; i++) {
      var ev = events[i];
      var entry = SBC.Describe.logEntry(ev, revealedFor);
      if (!entry) continue;
      if (filterCat !== 'all' && entry.cat !== filterCat && entry.cat !== 'system') continue;
      rows.push({ entry: entry, turn: ev.snap ? ev.snap.turnNumber : 1 });
    }
    return rows;
  }

  function buildLogRows(targetEl, filterCat) {
    if (!targetEl) return;
    var rows = collectLogRows(filterCat);
    targetEl.innerHTML = '';
    if (!rows.length) {
      targetEl.appendChild(el('div', 'empty', 'ログなし'));
      return;
    }
    rows.reverse().forEach(function (r, n) {
      var row = el('div', 'log-row tone-' + r.entry.tone + (n === 0 ? ' newest' : ''));
      row.appendChild(el('span', 'log-t', 'T' + r.turn));
      if (r.entry.who !== null) {
        var who = el('span', 'log-who-dot', name(r.entry.who));
        who.style.color = PLAYER_COLORS[r.entry.who];
        row.appendChild(who);
      }
      row.appendChild(el('span', 'log-msg', r.entry.icon + ' ' + r.entry.text));
      targetEl.appendChild(row);
    });
  }

  function renderLog() {
    var allRows = collectLogRows('all');
    var countEl = $('log-count');
    if (countEl) countEl.textContent = String(allRows.length);
    var notice = $('recent-notice');
    if (notice) {
      if (allRows.length > 0) {
        var latest = allRows[allRows.length - 1].entry;
        var whoStr = latest.who !== null ? name(latest.who) + '：' : '';
        notice.textContent = latest.icon + ' ' + whoStr + latest.text;
      } else {
        notice.textContent = 'フィールドを見て戦況を確認できます';
      }
    }
    if (!$('log-modal').classList.contains('hidden')) {
      buildLogRows($('log-full'), logFilter);
    }
    lastLogIndex = lastShownIndex();
  }

  // 下部：イベント表示 または 手札
  function renderBottom() {
    var s = game.state;
    var prompt = $('prompt');
    prompt.className = 'prompt';

    var canNext = pb.canNext();
    $('btn-next').disabled = !canNext;
    $('btn-next').classList.toggle('waiting', canNext && !pb.isReviewing() && pb.speed === 'manual');
    $('btn-back').disabled = !pb.canBack();
    var idle = isIdle();
    var canAct = idle && revealedFor !== null && s.phase !== 'over' && revealedFor === game.actingPlayerIndex();
    $('btn-end').classList.toggle('hidden', canAct && s.phase === 'response');
    $('btn-end').disabled = !(canAct && s.phase === 'main');
    if (!idle) $('btn-end').title = 'イベントを最後まで確認してから終了できます';
    else if (isCpuTurn()) $('btn-end').title = 'CPU の行動中は終了できません';
    else if (s.phase === 'response') $('btn-end').title = '防御タイミング中はターンを終了できません';
    else $('btn-end').title = '';
    $('btn-pass').classList.toggle('hidden', !(canAct && s.phase === 'response'));

    var stageEv = pb.isReviewing() ? s.events[pb.reviewing] : currentLiveEvent();
    $('stage').classList.toggle('hidden', !stageEv);
    $('hand-wrap').classList.toggle('hidden', !!stageEv);

    if (stageEv) {
      renderStage(stageEv, pb.isReviewing());
      if (pb.isReviewing()) {
        prompt.className = 'prompt review';
        prompt.textContent = '過去のイベントを表示中です（ゲームの状態は戻っていません）。「次へ」で新しいほうへ戻ります。';
      } else if (pb.busy && !replaying) {
        prompt.textContent = '演出中…';
      } else if (pb.speed === 'manual') {
        prompt.className = 'prompt wait';
        prompt.textContent = '内容を確認したら「次へ」を押してください。';
      } else {
        prompt.textContent = '自動で進みます（' + SBC.SPEEDS[pb.speed].label + '）。「次へ」ですぐ進める／「戻る」で見直すと自動進行は止まります。';
      }
      return;
    }
    renderHand(prompt);
  }

  function renderStage(ev, reviewing) {
    var hidden = SBC.Describe.isHidden(ev, revealedFor);
    var events = game.state.events;
    var same = events.filter(function (e) { return e.action === ev.action; });
    var idx = same.indexOf(ev);
    var step = idx + 1;
    $('stage').className = 'stage' + (reviewing ? ' reviewing' : '');
    $('stage-step').textContent = (reviewing ? '【振り返り】' : '') + (hidden ? '相手の行動' : 'ステップ ' + step + ' / ' + same.length);
    var pills = $('stage-pills');
    pills.innerHTML = '';
    if (!hidden) {
      same.forEach(function (e, k) {
        var cls = 'stage-pill' + (k === idx ? ' current' : (k < idx ? ' done' : ''));
        pills.appendChild(el('span', cls, SBC.Describe.title(e, revealedFor)));
      });
    }
    $('stage-title').textContent = SBC.Describe.title(ev, revealedFor);
    var ul = $('stage-lines');
    ul.innerHTML = '';
    SBC.Describe.lines(ev, revealedFor).forEach(function (t) { ul.appendChild(el('li', '', t)); });

    var wait = SBC.SPEEDS[pb.speed].wait;
    var showAuto = !reviewing && !pb.busy && !pb.paused && wait !== null && !hidden;
    var autoWrap = $('stage-auto');
    autoWrap.classList.toggle('hidden', !showAuto);
    if (showAuto) {
      var autoBar = $('stage-auto-bar');
      autoBar.style.animation = 'none';
      void autoBar.offsetWidth;
      autoBar.style.animation = 'autoShrink ' + wait + 'ms linear forwards';
    }

    var box = $('stage-card');
    box.innerHTML = '';
    if (hidden) {
      box.appendChild(el('div', 'card-back big'));
    } else if (ev.type === 'cardUsed') {
      box.appendChild(cardFace(ev.cardId, true, ev.player, ev.target));
    } else if (ev.type === 'draw') {
      if (revealedFor === ev.player) box.appendChild(cardFace(ev.cardId, true, ev.player));
      else box.appendChild(el('div', 'card-back big'));
    } else {
      box.appendChild(bigInfo(ev));
    }
  }

  function bigInfo(ev) {
    var b = el('div', 'big-info');
    var main = '', sub = '';
    switch (ev.type) {
      case 'attackDeclared':
        main = ev.targetType === 'pc' ? '💻 侵入' : '⚔ ' + ev.damage;
        sub = ev.targetType === 'pc' ? name(ev.defender) + 'の ' + ev.pcName + ' へ' : name(ev.defender) + 'のサーバーへ';
        break;
      case 'shieldUp': main = '🛡 −' + ev.amount; sub = ev.response ? 'この攻撃を軽減' : '次の攻撃を軽減'; break;
      case 'wafUp': main = '🧱 WAF'; sub = 'SQLi完全防御／−' + ev.amount; break;
      case 'edrBlock': main = '🛡 EDR'; sub = ev.pcName + 'への侵入を遮断'; break;
      case 'counter': main = '⛨ 0'; sub = '攻撃を防いだ'; break;
      case 'pass': main = '—'; sub = '防御なし'; break;
      case 'damageCalc':
        if (ev.blocked) main = '0';
        else if (ev.wafBlocked) main = 'WAF 0';
        else main = ev.reduced > 0 ? ev.base + '−' + ev.reduced + '=' + ev.actual : String(ev.actual);
        sub = 'ダメージ'; break;
      case 'hpChange': main = Math.max(0, ev.before) + '→' + Math.max(0, ev.after); sub = name(ev.player) + 'のHP'; break;
      case 'heal': main = ev.hpBefore + '→' + ev.hpAfter; sub = name(ev.player) + 'のHP'; break;
      case 'overloadApplied': main = '⚡ −' + ev.amount; sub = name(ev.defender) + 'の次ターンAP'; break;
      case 'pcSummoned': main = '💻 ＋1'; sub = ev.pcName + '（最大AP ' + ev.maxApAfter + '）'; break;
      case 'pcReplaced': main = '♻ 入替'; sub = ev.oldName + '→' + ev.newName; break;
      case 'pcHijacked': main = '☠ 乗っ取り'; sub = ev.pcName + '（最大AP ' + ev.maxApAfter + '）'; break;
      case 'pcCleaned': main = '✨ 修復'; sub = ev.pcName + ' が正常化'; break;
      case 'mailArrived': main = '✉ 着信'; sub = name(ev.player) + 'の受信トレイ'; break;
      case 'mailSent': main = '✉ 送信'; sub = name(ev.defender) + 'へ偽装メール'; break;
      case 'mailScanned': main = ev.safe ? '✅ 安全' : '⚠ 危険'; sub = 'メール解析'; break;
      case 'mailOpened': main = ev.safe ? '🎁 正規' : '💀 罠'; sub = 'メール開封'; break;
      case 'mailDeleted': main = '🗑 削除'; sub = 'メールを破棄'; break;
      case 'apChange': main = (ev.delta >= 0 ? '+' : '−') + Math.abs(ev.delta) + ' AP'; sub = ev.before + '→' + ev.after; break;
      case 'intelGained': main = '🔍 情報'; sub = name(ev.player) + 'が取得'; break;
      case 'access': main = 'AP −' + SBC.Config.ACCESS_COST; sub = '中央サーバー'; break;
      case 'centralAccess': main = '🏢 ' + ev.roomName; sub = ev.label; break;
      case 'honeypotTriggered': main = '🍯 検知!'; sub = ev.roomName + '（AP−' + ev.apLost + '）'; break;
      case 'infoCardGained': main = '🗂 情報'; sub = '情報カード取得'; break;
      case 'infoSaved': main = '💾 保存'; sub = ev.label; break;
      case 'centralBlocked': main = '🛡 遮断'; sub = '中央防御が作動'; break;
      case 'cardExchanged': main = '🔄 交換'; sub = 'カード保管庫'; break;
      case 'analysisComplete': main = '🔬 分析'; sub = '弱点特定（+2＆FW貫通）'; break;
      case 'logsInvestigated': main = '📜 調査'; sub = '過去ログ開示'; break;
      case 'tracesAnalyzed': main = '🔎 痕跡'; sub = 'FW +1＆DB保存'; break;
      case 'honeypotPlaced': main = '🍯 設置'; sub = 'フィールドに設置 (' + ev.count + ')'; break;
      case 'cardDiscardedFromField': main = '📤 終了'; sub = SBC.CARDS[ev.cardId].name + ' → 使用済みへ'; break;
      case 'intrusionDetected': main = '📡 検知'; sub = '罠解除 ' + ev.disarmed + '個'; break;
      case 'centralFortified': main = '🏰 強化'; sub = '中央防御 Lv.' + ev.defenseLevel; break;
      case 'turnChange': main = 'ターン ' + ev.turnNumber; sub = name(ev.to) + 'へ'; break;
      case 'gameOver': main = ev.winner === 'draw' ? '引き分け' : '勝利'; sub = ev.winner === 'draw' ? '' : name(ev.winner); break;
    }
    b.appendChild(el('div', 'big-main', main));
    b.appendChild(el('div', 'big-sub', sub));
    return b;
  }

  // ---------- ドラッグ＆ドロップ ----------
  function clearDropHighlights() {
    dragCtx = null;
    document.querySelectorAll('.drop-target').forEach(function (node) {
      node.classList.remove('drop-target', 'drop-hover');
      node.ondragover = null;
      node.ondragleave = null;
      node.ondrop = null;
      var hint = node.querySelector('.drop-hint');
      if (hint) hint.remove();
    });
    document.querySelectorAll('.card.dragging').forEach(function (n) { n.classList.remove('dragging'); });
  }

  function makeDropTarget(node, label, targetObj) {
    if (!node) return;
    node.classList.add('drop-target');
    var hint = el('div', 'drop-hint', label);
    node.appendChild(hint);
    node.ondragover = function (e) {
      e.preventDefault();
      node.classList.add('drop-hover');
    };
    node.ondragleave = function () {
      node.classList.remove('drop-hover');
    };
    node.ondrop = function (e) {
      e.preventDefault();
      var ctx = dragCtx;
      clearDropHighlights();
      if (!ctx) return;
      if (targetObj && targetObj.__centralAction) {
        openConfirm({ kind: 'central', actionId: targetObj.__centralAction });
      } else {
        openConfirm({ kind: 'card', handIndex: ctx.handIndex, cardId: ctx.cardId, target: targetObj });
      }
    };
  }

  function highlightDropTargets(handIndex, cardId) {
    clearDropHighlights();
    if (!isIdle() || revealedFor === null) return;
    var def = SBC.CARDS[cardId];
    var me = revealedFor;
    var enemy = (me + 1) % 2;
    var s = game.state;
    var selfP = s.players[me];
    var enemyP = s.players[enemy];

    dragCtx = { handIndex: handIndex, cardId: cardId };

    if (s.phase === 'response') {
      if (def.effect.kind === 'edr') {
        makeDropTarget($('pc-' + me + '-' + s.pending.pcIndex), 'ドロップでPC防御', {});
      } else {
        makeDropTarget($('network-' + me), 'ドロップで防御・反撃', {});
        makeDropTarget($('server-' + me), 'ドロップで防御・反撃', {});
      }
      return;
    }

    switch (def.targetScope) {
      case 'enemy_any':
        makeDropTarget($('server-' + enemy), 'ドロップ：サーバー攻撃', { targetType: 'server' });
        enemyP.pcs.forEach(function (pc, idx) {
          makeDropTarget($('pc-' + enemy + '-' + idx), 'ドロップ：' + pc.name + '攻撃', { targetType: 'pc', pcIndex: idx, pcName: pc.name });
        });
        break;
      case 'enemy_server':
        makeDropTarget($('server-' + enemy), 'ドロップ：サーバー攻撃', { targetType: 'server' });
        break;
      case 'enemy_inbox':
        makeDropTarget($('inbox-' + enemy), 'ドロップ：偽メール送信', { targetType: 'inbox' });
        break;
      case 'self_server':
        if (def.effect.kind === 'shield' || def.effect.kind === 'waf') {
          makeDropTarget($('field-' + me), 'ドロップ：フィールドへ設置', {});
        } else {
          makeDropTarget($('server-' + me), 'ドロップ：サーバーへ適用', {});
        }
        break;
      case 'self_pc':
        selfP.pcs.forEach(function (pc, idx) {
          if (pc.status === 'hijacked') {
            makeDropTarget($('pc-' + me + '-' + idx), 'ドロップ：' + pc.name + '修復', { pcIndex: idx, pcName: pc.name });
          }
        });
        break;
      case 'self_pc_slot':
        if (selfP.pcs.length < SBC.Config.MAX_PCS) {
          makeDropTarget($('pc-add-' + me), 'ドロップ：新品PC召喚', { mode: 'add' });
        }
        selfP.pcs.forEach(function (pc, idx) {
          if (pc.status === 'hijacked') {
            makeDropTarget($('pc-' + me + '-' + idx), 'ドロップ：廃棄して入替', { mode: 'replace', pcIndex: idx, pcName: pc.name });
          }
        });
        break;
      case 'self_inbox':
        selfP.inbox.forEach(function (mail) {
          if (!mail.inspected) {
            makeDropTarget($('mail-item-' + mail.uid), 'ドロップ：メール解析', { mailUid: mail.uid, subject: mail.subject });
          }
        });
        break;
      case 'central_vault':
        makeDropTarget($('room-vault'), def.id === 'card_search' ? 'ドロップ：種類検索' : 'ドロップ：カード取得', {});
        break;
      case 'central_security':
        makeDropTarget($('field-' + me), 'ドロップ：フィールドへ設置（AP3）', {});
        makeDropTarget($('room-security'), 'ドロップ：セキュリティ管理室へ設置（AP3）', {});
        break;
      case 'central':
        if (def.id === 'intel_card') {
          makeDropTarget($('room-database'), 'ドロップ：DBへ保存（AP1）', {});
          if (game.checkCentralAction(me, 'analysis_intel') === null) {
            makeDropTarget($('room-analysis'), 'ドロップ：情報分析（AP2）', { __centralAction: 'analysis_intel' });
          }
        } else {
          makeDropTarget($('room-vault'), 'ドロップ：カード取得', {});
        }
        break;
    }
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
    $('hand-title').textContent = name(revealedFor) + 'の手札（' + p.hand.length + '枚）— ドラッグ または クリック';
    var isResponse = s.phase === 'response' && game.actingPlayerIndex() === revealedFor;
    if (s.phase === 'over') {
      prompt.textContent = 'ゲーム終了';
    } else if (isCpuTurn()) {
      prompt.textContent = s.phase === 'response' ? 'CPUが防御を検討中…' : 'CPUのターン（行動は非公開）';
    } else if (isResponse) {
      prompt.className = 'prompt response';
      var atkTarget = s.pending.targetType === 'pc'
        ? '『' + SBC.Describe.attackName(s.pending.attackKind) + '』' + s.pending.pcName + 'への侵入'
        : '『' + SBC.Describe.attackName(s.pending.attackKind) + '』サーバーへ（' + s.pending.damage + 'ダメージ' + (s.pending.bypassFirewall ? '・FW貫通' : '') + '）';
      prompt.textContent = '⚠ 防御タイミング：' + atkTarget + '（防御AP ' + p.ap + '）';
      var hintTxt = SBC.Describe.attackHint(s.pending.attackKind, s.pending.targetType);
      if (hintTxt) prompt.textContent += ' ' + hintTxt;
    } else {
      prompt.textContent = (s.turnNumber === 1 ? '先攻の最初のターンだけAPは' + SBC.Config.FIRST_TURN_AP + 'です。' : '') + 'あなたのターン：カード使用・CENTRAL SERVER施設・受信トレイ確認 →「ターン終了」';
    }
    p.hand.forEach(function (id, idx) {
      var why = game.checkCard(revealedFor, idx);
      // DBが満杯でも、情報カードは情報分析室へ直接ドラッグできる
      if (why && id === 'intel_card' && game.checkCentralAction(revealedFor, 'analysis_intel') === null) why = null;
      var c = cardFace(id, false);
      c.classList.add('selectable');
      if (why) c.classList.add('disabled');
      else {
        c.classList.add('draggable-hint');
        if (isResponse) c.classList.add('highlight');
        c.draggable = true;
        c.addEventListener('dragstart', function (e) {
          c.classList.add('dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(idx));
          }
          highlightDropTargets(idx, id);
          $('prompt').textContent = 'ドラッグ中：黄色く光っている対象（PC・サーバー・受信トレイなど）へドロップしてください。';
        });
        c.addEventListener('dragend', function () {
          clearDropHighlights();
          renderBottom();
        });
      }
      c.appendChild(el('div', 'c-why', why ? '✕ ' + why : '▶ ドラッグ または クリック'));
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

    var over = s.phase === 'over' && idle;
    $('result').classList.toggle('hidden', !over);
    if (over) {
      var t = $('result-title');
      if (s.winner === 'draw') { t.textContent = '引き分け'; t.style.color = 'var(--special)'; }
      else { t.textContent = name(s.winner) + ' の勝利！'; t.style.color = PLAYER_COLORS[s.winner]; }
      $('result-detail').innerHTML = '';
      s.players.forEach(function (p, i) {
        $('result-detail').appendChild(el('div', '', name(i) + '：サーバーHP ' + Math.max(0, p.hp) + '（正常PC ' + SBC.Player.healthyPcCount(p) + '/' + p.pcs.length + '）'));
      });
      $('cover').classList.add('hidden');
      return;
    }

    var acting = game.actingPlayerIndex();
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
    } else if (!lastEv || lastEv.type === 'turnChange' || lastEv.type === 'mailArrived') {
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
      // この画面は前の人にも見えるので、次の人だけが知ってよいこと（引いたカード・調査結果など）は出さない
      if (SBC.Describe.isHidden(events[i], (acting + 1) % 2)) continue;
      var who = SBC.Describe.actor(events[i]);
      SBC.Describe.logLines(events[i], acting).forEach(function (t) {
        items.push((who === null ? '' : name(who) + '：') + t);
      });
    }
    items.slice(-10).forEach(function (t) { news.appendChild(el('li', '', t)); });
    if (!items.length) news.appendChild(el('li', '', 'ゲーム開始。各プレイヤーに手札を' + SBC.Config.INITIAL_HAND + '枚配りました。'));
    $('btn-reveal').textContent = name(acting) + '：手札を表示する';
  }

  // ---------- 確認画面のターゲット選択肢を生成 ----------
  function buildTargetOptions(cardId, me) {
    var def = SBC.CARDS[cardId];
    var s = game.state;
    var selfP = s.players[me];
    var enemy = (me + 1) % 2;
    var enemyP = s.players[enemy];
    var opts = [];

    if (s.phase === 'response') return opts;

    if (def.targetScope === 'enemy_any') {
      opts.push({ label: '🛡 ' + name(enemy) + 'の個人サーバー', value: { targetType: 'server' } });
      enemyP.pcs.forEach(function (pc, idx) {
        opts.push({
          label: '💻 ' + name(enemy) + 'の ' + pc.name + (pc.status === 'hijacked' ? '（乗っ取り済→追撃2）' : '（乗っ取り）'),
          value: { targetType: 'pc', pcIndex: idx, pcName: pc.name }
        });
      });
    } else if (def.targetScope === 'self_pc_slot') {
      if (selfP.pcs.length < SBC.Config.MAX_PCS) {
        opts.push({ label: '＋ 新しいPCを召喚（最大AP+2）', value: { mode: 'add' } });
      }
      selfP.pcs.forEach(function (pc, idx) {
        if (pc.status === 'hijacked') {
          opts.push({ label: '♻ ' + pc.name + '（乗っ取り中）を捨てて新品に入替', value: { mode: 'replace', pcIndex: idx, pcName: pc.name } });
        }
      });
    } else if (def.targetScope === 'self_pc') {
      selfP.pcs.forEach(function (pc, idx) {
        if (pc.status === 'hijacked') {
          opts.push({ label: '✨ ' + pc.name + ' をEDRで修復', value: { pcIndex: idx, pcName: pc.name } });
        }
      });
    } else if (def.targetScope === 'self_inbox') {
      selfP.inbox.forEach(function (mail) {
        if (!mail.inspected) {
          opts.push({ label: '✉ ' + mail.subject, value: { mailUid: mail.uid, subject: mail.subject } });
        }
      });
    } else if (def.id === 'card_search') {
      ['attack', 'defense', 'special', 'counter'].forEach(function (t) {
        var cnt = s.deck.filter(function (id) { return SBC.CARDS[id].type === t; }).length;
        opts.push({ label: SBC.CARD_TYPES[t].label + 'カード（残 ' + cnt + '枚）', value: { cardType: t } });
      });
    }
    return opts;
  }

  function buildCentralOptions(actionId, me) {
    var s = game.state;
    var selfP = s.players[me];
    var opts = [];
    if (actionId === 'vault_search') {
      if (selfP.hand.indexOf('card_search') < 0) return opts; // カードがないときは山札の内訳を見せない
      ['attack', 'defense', 'special', 'counter'].forEach(function (t) {
        var cnt = s.deck.filter(function (id) { return SBC.CARDS[id].type === t; }).length;
        opts.push({ label: SBC.CARD_TYPES[t].label + 'カード（山札 ' + cnt + '枚）', value: { cardType: t } });
      });
    } else if (actionId === 'vault_exchange') {
      selfP.hand.forEach(function (id, idx) {
        opts.push({ label: (idx + 1) + '. ' + SBC.CARDS[id].name + '（AP' + SBC.CARDS[id].ap + '）を交換', value: { handIndex: idx } });
      });
    }
    return opts;
  }

  function sameTarget(a, b) {
    if (!a && !b) return true;
    if (!a || !b) return false;
    return a.targetType === b.targetType && a.pcIndex === b.pcIndex && a.mode === b.mode &&
      a.mailUid === b.mailUid && a.cardType === b.cardType && a.handIndex === b.handIndex;
  }

  // ---------- 確認画面 ----------
  function openConfirm(ctx) {
    if (!isIdle() || revealedFor === null) return;
    var s = game.state;
    ctx.eventCount = s.events.length;
    if (ctx.kind === 'card') {
      var opts = buildTargetOptions(ctx.cardId, revealedFor);
      if (!ctx.target && opts.length > 0) ctx.target = opts[0].value;
      ctx.targetOptions = opts;
    } else if (ctx.kind === 'central') {
      var cOpts = buildCentralOptions(ctx.actionId, revealedFor);
      if (!ctx.target && cOpts.length > 0) ctx.target = cOpts[0].value;
      ctx.targetOptions = cOpts;
    }
    confirmCtx = ctx;
    renderConfirm();
    $('confirm').classList.remove('hidden');
    syncPause();
  }

  // 使えるけれど効果がない・損をする使い方の注意（禁止はしない）
  function usageNote(ctx) {
    var s = game.state;
    var p = s.players[revealedFor];
    if (ctx.kind === 'central') {
      if (ctx.actionId === 'analysis_intel' && p.weaknessFound) return '「次攻撃+2＆FW貫通」はすでに有効です。もう一度分析しても重なりません。';
      return '';
    }
    var kind = SBC.CARDS[ctx.cardId].effect.kind;
    if (s.phase === 'response') {
      if (kind === 'shield' && s.pending.bypassFirewall) return 'この攻撃はファイアウォールを貫通するため、今回のダメージは減りません（設置したカードは次の攻撃まで残ります）。';
      return '';
    }
    if ((kind === 'shield' && p.shield > 0) || (kind === 'waf' && p.waf > 0)) return 'すでに同じ防御が有効です。重ねた分も、次に効いた1回の攻撃でまとめて消費されます。';
    if (kind === 'heal' && p.hp >= SBC.Config.MAX_HP && !p.overloadLoss && !p.authLeaked) return 'HPは最大で、解除する異常もありません。いま使っても効果がありません。';
    return '';
  }

  function renderConfirm() {
    var ctx = confirmCtx;
    if (!ctx) return;
    var s = game.state;
    var p = s.players[revealedFor];
    var box = $('confirm-card'), info = $('confirm-info'), tBox = $('confirm-targets');
    box.innerHTML = ''; info.innerHTML = ''; tBox.innerHTML = '';
    tBox.classList.add('hidden');
    var why, rows, okLabel;

    if (ctx.kind === 'card') {
      var def = SBC.CARDS[ctx.cardId];
      why = game.checkCard(revealedFor, ctx.handIndex, ctx.target);
      box.appendChild(cardFace(ctx.cardId, true, revealedFor, ctx.target));
      $('confirm-kind').textContent = s.phase === 'response' ? '防御・カウンターの確認' : 'カード使用の確認';
      rows = [
        ['カード名', def.name],
        ['種類', SBC.CARD_TYPES[def.type].label],
        ['消費AP', def.ap + (s.phase === 'response' ? '（前のターンの残りAP ' : '（いまのAP ') + p.ap + (why ? '' : ' → 使用後 ' + (p.ap - def.ap)) + '）'],
        ['効果', def.text],
        ['使用対象', SBC.Describe.targetText(ctx.cardId, revealedFor, ctx.target)],
        ['使えるとき', SBC.CARD_TIMINGS[def.timing]],
        ['参考（実際の技術）', def.real + '　※ゲームの効果とは別物です']
      ];
      okLabel = def.verb;

      if (ctx.targetOptions && ctx.targetOptions.length > 1) {
        tBox.classList.remove('hidden');
        tBox.appendChild(el('div', 'confirm-targets-title', '対象を選んでください（ドラッグ先を変更することもできます）：'));
        var list = el('div', 'target-options');
        ctx.targetOptions.forEach(function (opt) {
          var b = el('button', 'target-opt' + (sameTarget(ctx.target, opt.value) ? ' selected' : ''), opt.label);
          b.type = 'button';
          b.addEventListener('click', function () {
            ctx.target = opt.value;
            renderConfirm();
          });
          list.appendChild(b);
        });
        tBox.appendChild(list);
      }
    } else if (ctx.kind === 'central') {
      var act = SBC.Central.ACTIONS[ctx.actionId];
      why = game.checkCentralAction(revealedFor, ctx.actionId, ctx.target);
      var svC = el('div', 'big-info');
      svC.innerHTML = serverSvg(86, 102, true);
      svC.style.color = 'var(--special)';
      box.appendChild(svC);
      $('confirm-kind').textContent = 'CENTRAL SERVER：' + act.roomName;
      rows = [
        ['施設', act.roomName],
        ['アクション', act.label],
        ['消費AP', act.cost + '（いまのAP ' + p.ap + (why ? '' : ' → 使用後 ' + (p.ap - act.cost)) + '）'],
        ['効果', act.desc],
        ['山札 / 保存情報', '山札 ' + s.deck.length + '枚 ／ DB保存 ' + s.central.savedInfo[revealedFor].length + '/' + SBC.Config.MAX_SAVED_INFO + '件']
      ];
      okLabel = act.label + 'を実行';

      if (ctx.targetOptions && ctx.targetOptions.length > 0) {
        tBox.classList.remove('hidden');
        tBox.appendChild(el('div', 'confirm-targets-title', ctx.actionId === 'vault_exchange' ? '交換して山札に戻す手札を選んでください：' : '探すカードの種類を選んでください：'));
        var cList = el('div', 'target-options');
        ctx.targetOptions.forEach(function (opt) {
          var b = el('button', 'target-opt' + (sameTarget(ctx.target, opt.value) ? ' selected' : ''), opt.label);
          b.type = 'button';
          b.addEventListener('click', function () {
            ctx.target = opt.value;
            renderConfirm();
          });
          cList.appendChild(b);
        });
        tBox.appendChild(cList);
      }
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
    var note = why ? '' : usageNote(ctx);
    $('confirm-why').textContent = why ? '使えません：' + why : (note ? '⚠ ' + note : '');
    $('confirm-why').classList.toggle('caution', !!note);
    var ok = $('btn-confirm-ok');
    ok.textContent = okLabel;
    ok.disabled = !!why;
  }

  function closeConfirm() {
    confirmCtx = null;
    $('confirm').classList.add('hidden');
    syncPause();
  }

  function runConfirm() {
    var ctx = confirmCtx;
    closeConfirm();
    if (!ctx || ctx.eventCount !== game.state.events.length || !isIdle()) return;
    var r;
    if (ctx.kind === 'card') {
      if (game.state.players[revealedFor].hand[ctx.handIndex] !== ctx.cardId) return;
      r = game.playCard(ctx.handIndex, ctx.target);
    } else if (ctx.kind === 'central') {
      r = game.centralAction(ctx.actionId, ctx.target);
    } else {
      r = game.accessServer();
    }
    if (r.ok) pb.sync(); else render();
  }

  // ---------- 受信メール確認モーダル（いつでも開ける） ----------
  function openMailModal(mailUid) {
    if (revealedFor === null || game.state.phase === 'over') return;
    var p = game.state.players[revealedFor];
    var mail = p.inbox.filter(function (m) { return m.uid === mailUid; })[0];
    if (!mail) return;
    mailModalUid = mailUid;
    $('mail-subject').textContent = mail.subject;
    $('mail-sender').textContent = '差出人：' + mail.sender;
    $('mail-preview').textContent = mail.preview;
    var scanBox = $('mail-scan-box');
    if (mail.inspected) {
      scanBox.className = 'mail-scan-box ' + (mail.safe ? 'safe' : 'danger');
      scanBox.textContent = '【解析済】' + mail.trueSummary;
    } else {
      scanBox.className = 'mail-scan-box unscanned';
      scanBox.textContent = '【未解析】安全か危険か未確認です。『メール解析』カードで開く前に判別できます。';
    }
    $('mail-modal').classList.remove('hidden');
    syncPause();
  }

  // メール操作のあと：ほかのイベントの再生中なら、結果はその続きに表示される
  function afterMail(r) {
    var playing = pb.isPlaying();
    if (r.ok) pb.sync();
    if (!r.ok || playing) render();
    if (r.ok && playing) showToast({ icon: '✉', who: null, tone: 'mail', text: '受け付けました。結果はいまの表示の続きに出ます' });
  }

  function closeMailModal() {
    mailModalUid = null;
    $('mail-modal').classList.add('hidden');
    syncPause();
  }

  // ---------- 演出 ----------
  function showEvent(ev, opts) {
    clearTimeout(animTimer);
    cancelFx();
    clearDropHighlights();
    replaying = !!opts.replay;
    var isHiddenEv = SBC.Describe.isHidden(ev, revealedFor);
    var hpAnim = null;
    if (!opts.replay && !isHiddenEv && ev.type === 'hpChange' && ev.amount > 0) hpAnim = { player: ev.player, from: ev.before, to: ev.after };
    if (!opts.replay && !isHiddenEv && ev.type === 'heal' && ev.amount > 0) hpAnim = { player: ev.player, from: ev.hpBefore, to: ev.hpAfter };
    var exitingCard = (!opts.replay && !isHiddenEv && ev.type === 'cardDiscardedFromField')
      ? { player: ev.player, cardId: ev.cardId, uid: ev.uid }
      : null;
    // HP変化時は減少分（赤）・増加分（青）の差分バー、設置終了時は退場アニメーション付きで描画
    render(hpAnim ? hpAnim : null, exitingCard);

    if (!opts.replay && !isHiddenEv) {
      var toastEntry = SBC.Describe.logEntry(ev, revealedFor);
      if (toastEntry && toastEntry.tone !== 'turn') showToast(toastEntry);
    }

    var id = ev.id;
    if (opts.replay) {
      animTimer = setTimeout(function () { replaying = false; pb.finished(id); }, 250);
      return;
    }

    // 相手の非公開行動は演出を見せず、短い待機後に自動で次のイベントへ進める（skipHidden）
    if (SBC.Describe.isHidden(ev, revealedFor)) {
      animTimer = setTimeout(function () { pb.finished(id); }, 450);
      return;
    }

    if (ev.type === 'cardUsed' && $('stage-card').firstChild) $('stage-card').firstChild.classList.add('pop');
    if (ev.type === 'attackDeclared') {
      var targetEl = ev.targetType === 'pc' ? $('pc-' + ev.defender + '-' + ev.pcIndex) : $('server-' + ev.defender);
      fireBeamTo($('player-' + ev.attacker), targetEl, ev.attacker, ev.targetType === 'pc' ? 'counter' : '');
    }
    if (ev.type === 'mailSent') {
      fireBeamTo($('player-' + ev.attacker), $('inbox-' + ev.defender), ev.attacker, 'counter');
    }
    if (ev.type === 'edrBlock') addFx('pc-' + ev.player + '-' + ev.pcIndex, 'fx-shield');
    if (ev.type === 'shieldUp' || ev.type === 'wafUp' || ev.type === 'counter') {
      addFx('server-' + ev.player, 'fx-shield');
    }
    if (ev.type === 'pcHijacked') {
      addFx('pc-' + ev.defender + '-' + ev.pcIndex, 'fx-hit');
      floatText('pc-' + ev.defender + '-' + ev.pcIndex, '乗っ取り!', 'dmg');
    }
    if (ev.type === 'pcCleaned') {
      addFx('pc-' + ev.player + '-' + ev.pcIndex, 'fx-heal');
      floatText('pc-' + ev.player + '-' + ev.pcIndex, '修復!', 'heal');
    }
    if (ev.type === 'hpChange') {
      if (ev.amount > 0) {
        if (ev.cause === 'counter') {
          var fromP = (ev.player + 1) % 2;
          fireBeamTo($('player-' + fromP), $('server-' + ev.player), fromP, 'counter');
        }
        addFx('server-' + ev.player, 'fx-hit');
        floatText('server-' + ev.player, '−' + ev.amount, 'dmg');
      } else {
        floatText('server-' + ev.player, ev.wafBlocked ? 'WAF防御!' : '0（軽減）', 'block');
      }
    }
    if (ev.type === 'heal' && ev.amount > 0) {
      addFx('server-' + ev.player, 'fx-heal');
      floatText('server-' + ev.player, '+' + ev.amount, 'heal');
    }
    var dur = (ev.type === 'hpChange' && ev.amount === 0) ? 700 : (FX_TIME[ev.type] || 400);
    animTimer = setTimeout(function () { pb.finished(id); }, dur);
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
  function fireBeamTo(fromEl, toEl, fromIdx, kind) {
    if (!fromEl || !toEl) return;
    var a = fromEl.getBoundingClientRect();
    var b = toEl.getBoundingClientRect();
    var beam = $('beam');
    var x1 = fromIdx === 0 ? a.right : a.left, x2 = b.left + b.width / 2;
    var y = b.top + b.height / 2;
    beam.style.top = y + 'px';
    beam.style.left = Math.min(x1, x2) + 'px';
    beam.style.width = Math.abs(x2 - x1) + 'px';
    beam.className = 'beam ' + (fromIdx === 0 ? 'ltr' : 'rtl') + (kind === 'counter' ? ' counter' : '');
    void beam.offsetWidth;
    beam.classList.add('go');
    clearTimeout(beamTimer);
    beamTimer = setTimeout(function () { beamTimer = null; beam.className = 'beam hidden'; }, 900);
  }

  // ---------- 初期化 ----------
  function buildRulesCards() {
    var box = $('rules-cards');
    box.innerHTML = '';
    SBC.CARD_DEFS.forEach(function (def) {
      var rc = el('div', 'rc t-' + def.type);
      var ic = el('div', 'rc-icon');
      ic.innerHTML = SBC.CardIcons.svg(def.id, 30);
      rc.appendChild(ic);
      var body = el('div', '');
      body.appendChild(el('b', '', def.name + '（' + SBC.CARD_TYPES[def.type].label + '・AP' + def.ap + '）'));
      body.appendChild(el('div', '', def.text + '　[' + SBC.CARD_TIMINGS[def.timing] + ']'));
      body.appendChild(el('div', 'note', '参考：' + def.real));
      rc.appendChild(body);
      box.appendChild(rc);
    });
  }

  function init() {
    game = new SBC.Game();
    pb = new SBC.Playback(function () { return game.state.events; }, {
      show: showEvent,
      review: function () { render(); },
      idle: function () { render(); },
      changed: function () { render(); skipHidden(); }
    });
    buildRulesCards();

    $('btn-reveal').addEventListener('click', function () {
      revealedFor = game.actingPlayerIndex();
      coverFrom = game.state.events.length;
      render();
    });
    $('btn-next').addEventListener('click', function () { if (!pb.next(pb.token())) render(); });
    $('btn-back').addEventListener('click', function () { if (!pb.back()) render(); });
    $('btn-end').addEventListener('click', function () {
      if (!isIdle()) return;
      if (game.endTurn().ok) pb.sync(); else render();
    });
    $('btn-pass').addEventListener('click', function () {
      if (!isIdle()) return;
      if (game.pass().ok) pb.sync(); else render();
    });
    if ($('btn-access')) $('btn-access').addEventListener('click', function () { openConfirm({ kind: 'central', actionId: 'vault_draw' }); });
    $('btn-confirm-ok').addEventListener('click', runConfirm);
    $('btn-confirm-cancel').addEventListener('click', closeConfirm);
    $('btn-mail-close').addEventListener('click', closeMailModal);
    $('btn-mail-open').addEventListener('click', function () {
      var uid = mailModalUid;
      closeMailModal();
      if (uid === null || revealedFor === null) return;
      afterMail(game.openMail(uid, revealedFor));
    });
    $('btn-mail-delete').addEventListener('click', function () {
      var uid = mailModalUid;
      closeMailModal();
      if (uid === null || revealedFor === null) return;
      afterMail(game.deleteMail(uid, revealedFor));
    });
    document.querySelectorAll('#log-filters .log-tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        logFilter = tab.getAttribute('data-cat');
        document.querySelectorAll('#log-filters .log-tab').forEach(function (t) { t.classList.toggle('active', t === tab); });
        renderLog();
      });
    });
    $('btn-log-expand').addEventListener('click', function () {
      buildLogRows($('log-full'), logFilter);
      $('log-modal').classList.remove('hidden');
      syncPause();
    });
    $('btn-log-close').addEventListener('click', function () {
      $('log-modal').classList.add('hidden');
      syncPause();
      render();
    });
    $('speed').value = pb.speed;
    $('speed').addEventListener('change', function () { pb.setSpeed(this.value); render(); });
    $('btn-rules').addEventListener('click', function () { $('rules-modal').classList.remove('hidden'); syncPause(); });
    $('btn-rules-close').addEventListener('click', function () { $('rules-modal').classList.add('hidden'); syncPause(); render(); });
    $('btn-rematch').addEventListener('click', function () { startGame(mode); });
    $('btn-to-mode').addEventListener('click', function () { openModeSelect(false); });
    $('btn-mode').addEventListener('click', function () { openModeSelect(game.state.phase !== 'over'); });
    $('btn-mode-cancel').addEventListener('click', function () { $('mode').classList.add('hidden'); syncPause(); render(); });
    $('btn-mode-cpu').addEventListener('click', function () { startGame('cpu'); });
    $('btn-mode-pvp').addEventListener('click', function () { startGame('pvp'); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!$('log-modal').classList.contains('hidden')) { $('log-modal').classList.add('hidden'); syncPause(); render(); }
      else if (!$('mail-modal').classList.contains('hidden')) closeMailModal();
      else if (!$('confirm').classList.contains('hidden')) closeConfirm();
      else if (!$('rules-modal').classList.contains('hidden')) { $('rules-modal').classList.add('hidden'); syncPause(); render(); }
      else if (!$('mode').classList.contains('hidden') && !$('mode-cancel-wrap').classList.contains('hidden')) {
        $('mode').classList.add('hidden'); syncPause(); render();
      }
    });
    $('central-server').innerHTML = serverSvg(54, 62, true);
    $('central-server').style.color = 'var(--cyan)';
    render();
    openModeSelect(false);
  }

  return { init: init, getGame: function () { return game; }, getPlayback: function () { return pb; } };
})();

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', SBC.UI.init);
}
