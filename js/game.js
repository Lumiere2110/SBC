// =============================================================
// game.js — ゲームの進行役
// player / hp / ap / deck / mail / effects / turn / victory をつなぎ、
// 画面（ui.js）から呼ばれる操作をまとめて提供する。画面には触らない。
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
    SBC.Mail.resetCounter();
    this.state = {
      players: [],
      deck: SBC.Deck.create(rng),
      central: SBC.Central.createState(),
      current: 0,        // 手番プレイヤーの index
      turnNumber: 1,
      phase: 'main',
      pending: null,     // 処理待ちの攻撃
      winner: null,      // 勝者の index / 'draw' / null
      events: [],        // 起きたことの記録（画面はこれを順番に再生する）
      actionCount: 0     // 何回目の操作か（イベントを操作ごとにまとめるため）
    };
    for (var i = 0; i < SBC.Config.PLAYER_COUNT; i++) {
      this.state.players.push(SBC.Player.create(i));
    }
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
  emit: function (event) {
    var s = this.state;
    event.id = s.events.length;
    event.action = s.actionCount;
    event.snap = this.snapshot();
    s.events.push(event);
    return event;
  },

  // 画面表示に使う状態の写し
  snapshot: function () {
    var s = this.state;
    return {
      players: s.players.map(function (p) {
        return {
          hp: p.hp,
          ap: p.ap,
          maxAp: SBC.AP.maxFor(p),
          shield: p.shield,
          waf: p.waf,
          overload: p.overload,
          authLeaked: p.authLeaked,
          weaknessFound: p.weaknessFound,
          pcs: p.pcs.map(function (pc) { return { id: pc.id, name: pc.name, status: pc.status }; }),
          inbox: p.inbox.map(SBC.Mail.clone),
          intel: p.intel.slice(),
          hand: p.hand.slice(),
          discard: p.discard.slice()
        };
      }),
      deck: s.deck.length,
      central: SBC.Central.snapshot(s.central),
      current: s.current,
      turnNumber: s.turnNumber,
      phase: s.phase,
      pending: s.pending ? {
        attacker: s.pending.attacker,
        defender: s.pending.defender,
        targetType: s.pending.targetType,
        pcIndex: s.pending.pcIndex,
        pcName: s.pending.pcName,
        attackKind: s.pending.attackKind,
        damage: s.pending.damage
      } : null
    };
  },

  // いま操作するべきプレイヤー（攻撃を受けている間は防御側）
  actingPlayerIndex: function () {
    var s = this.state;
    return s.phase === 'response' ? s.pending.defender : s.current;
  },

  // ---------- 使えるかどうかの判定 ----------
  checkCard: function (playerIndex, handIndex, target) {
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
      if (s.phase === 'response') return 'APが足りないので防御できません（必要AP ' + def.ap + '・前のターンの残りAP ' + player.ap + '）';
      return 'APが足りません（必要AP ' + def.ap + '・残りAP ' + player.ap + '）';
    }

    var handler = SBC.Effects[def.effect.kind];
    if (handler && handler.canUse) {
      var why = handler.canUse(this, player, def.effect, target);
      if (why) return why;
    }
    return null;
  },

  checkAccess: function (playerIndex) {
    var s = this.state;
    if (s.phase !== 'main' || playerIndex !== s.current) return '自分のターンにだけアクセスできます';
    if (s.deck.length === 0) return '中央サーバーの山札がありません';
    if (!SBC.AP.canAfford(s.players[playerIndex], SBC.Config.ACCESS_COST)) {
      return 'APが足りません（必要AP ' + SBC.Config.ACCESS_COST + '・残りAP ' + s.players[playerIndex].ap + '）';
    }
    return null;
  },

  checkMailAction: function (playerIndex, mailUid) {
    var s = this.state;
    if (s.phase !== 'main' || playerIndex !== s.current) return '自分のターンにだけメールを操作できます';
    var p = s.players[playerIndex];
    var mail = p.inbox.filter(function (m) { return m.uid === mailUid; })[0];
    if (!mail) return '指定されたメールが受信トレイにありません';
    return null;
  },

  // CENTRAL SERVER の各施設アクションが実行できるか
  checkCentralAction: function (playerIndex, actionId, opts) {
    var s = this.state;
    var act = SBC.Central.ACTIONS[actionId];
    if (!act) return 'その施設アクションは存在しません';
    if (s.phase !== 'main' || playerIndex !== s.current) return '自分のターンにだけCENTRAL SERVERを利用できます';
    var p = s.players[playerIndex];
    if (!SBC.AP.canAfford(p, act.cost)) {
      return 'APが足りません（必要AP ' + act.cost + '・残りAP ' + p.ap + '）';
    }
    opts = opts || {};
    switch (actionId) {
      case 'db_save_special':
        if (s.central.savedInfo[playerIndex].length >= SBC.Config.MAX_SAVED_INFO) {
          return 'データベースの保存枠がいっぱいです（最大' + SBC.Config.MAX_SAVED_INFO + '件）';
        }
        break;
      case 'vault_draw':
        if (s.deck.length === 0) return 'カード保管庫の山札がありません';
        break;
      case 'vault_search':
        if (s.deck.length === 0) return 'カード保管庫の山札がありません';
        if (opts.cardType) {
          var found = s.deck.some(function (id) { return SBC.CARDS[id].type === opts.cardType; });
          if (!found) return '山札に指定された種類のカードが残っていません';
        }
        break;
      case 'vault_exchange':
        if (p.hand.length === 0) return '交換できる手札がありません';
        if (s.deck.length === 0) return 'カード保管庫の山札がありません';
        if (typeof opts.handIndex === 'number' && !p.hand[opts.handIndex]) {
          return '交換するカードが手札にありません';
        }
        break;
      case 'analysis_intel':
        var hasCard = p.hand.indexOf('intel_card') >= 0;
        var hasSaved = s.central.savedInfo[playerIndex].length > 0;
        if (!hasCard && !hasSaved) {
          return '分析できる『情報カード』またはDB保存済みの特殊情報がありません（先にデータベースで取得・保存してください）';
        }
        break;
      case 'sec_honeypot':
        if (s.central.honeypots[playerIndex] >= SBC.Config.MAX_HONEYPOTS) {
          return 'ハニーポットはすでに最大（' + SBC.Config.MAX_HONEYPOTS + '個）設置されています';
        }
        break;
      case 'sec_fortify':
        if (s.central.defense[playerIndex] >= SBC.Config.MAX_CENTRAL_DEF) {
          return '中央サーバー防御はすでに最大（Lv.' + SBC.Config.MAX_CENTRAL_DEF + '）です';
        }
        break;
    }
    return null;
  },

  // ---------- 操作：CENTRAL SERVER 施設アクション ----------
  centralAction: function (actionId, opts) {
    var s = this.state;
    var idx = s.current;
    var why = this.checkCentralAction(idx, actionId, opts);
    if (why) return { ok: false, reason: why };

    opts = opts || {};
    var act = SBC.Central.ACTIONS[actionId];
    var player = s.players[idx];
    var enemyIdx = (idx + 1) % s.players.length;
    var enemy = s.players[enemyIdx];

    s.actionCount++;
    var apBefore = player.ap;
    SBC.AP.spend(player, act.cost);
    s.central.accessHistory.push({
      turn: s.turnNumber,
      player: idx,
      roomId: act.roomId,
      roomName: act.roomName,
      actionId: act.id,
      label: act.label
    });
    if (s.central.accessHistory.length > 20) s.central.accessHistory.shift();

    this.emit({
      type: 'centralAccess',
      player: idx,
      roomId: act.roomId,
      roomName: act.roomName,
      actionId: act.id,
      label: act.label,
      apBefore: apBefore,
      apAfter: player.ap
    });

    // 相手がハニーポットを設置していた場合、不正アクセス検知（不正アクセス検知アクション自体は罠を解除する側なので除外）
    if (actionId !== 'sec_detect' && s.central.honeypots[enemyIdx] > 0) {
      s.central.honeypots[enemyIdx]--;
      var drained = SBC.AP.lose(player, 1);
      var alertText = 'ハニーポット検知：相手が【' + act.roomName + '】で「' + act.label + '」を実行！';
      this.addIntel(enemy, alertText);
      this.emit({
        type: 'honeypotTriggered',
        owner: enemyIdx,
        intruder: idx,
        roomName: act.roomName,
        actionLabel: act.label,
        apLost: drained
      });
    }

    var rng = this.options.rng || Math.random;

    switch (actionId) {
      // ===== 1. データベース =====
      case 'db_get_info':
        player.hand.push('intel_card');
        this.emit({ type: 'infoCardGained', player: idx, cardId: 'intel_card' });
        break;

      case 'db_investigate':
        if (s.central.defense[enemyIdx] > 0) {
          s.central.defense[enemyIdx]--;
          this.emit({
            type: 'centralBlocked',
            player: idx,
            defender: enemyIdx,
            actionLabel: act.label,
            defenseLeft: s.central.defense[enemyIdx]
          });
        } else {
          var defParts = [];
          if (enemy.shield > 0) defParts.push('FW待機(−' + enemy.shield + ')');
          if (enemy.waf > 0) defParts.push('WAF待機');
          var defStr = defParts.length ? defParts.join('・') : '待機防御なし';
          var peekCard = enemy.hand.length > 0 ? '『' + SBC.CARDS[enemy.hand[0]].name + '』' : '手札0枚';
          var invSummary = '相手防御：' + defStr + ' ／ 相手手札：' + peekCard + ' ／ PC正常 ' + SBC.Player.healthyPcCount(enemy) + '/' + enemy.pcs.length;
          this.addIntel(player, invSummary);
          if (s.central.savedInfo[idx].length < SBC.Config.MAX_SAVED_INFO) {
            s.central.savedInfo[idx].push({
              uid: s.central.nextInfoId++,
              label: '相手調査データ',
              detail: invSummary
            });
          }
          this.emit({
            type: 'intelGained',
            player: idx,
            targetPlayer: enemyIdx,
            cause: 'db_investigate',
            summary: invSummary
          });
        }
        break;

      case 'db_save_special':
        var saved = {
          uid: s.central.nextInfoId++,
          label: '脆弱性プロファイル #' + (s.central.nextInfoId - 1),
          detail: '情報分析室で分析すると次の攻撃強化＆相手防御暴露に使える特殊データ'
        };
        s.central.savedInfo[idx].push(saved);
        this.emit({
          type: 'infoSaved',
          player: idx,
          label: saved.label,
          savedCount: s.central.savedInfo[idx].length
        });
        break;

      // ===== 2. カード保管庫 =====
      case 'vault_draw':
        this.drawFromServer(player);
        break;

      case 'vault_search':
        var wantType = opts.cardType || 'attack';
        var matchIdx = -1;
        for (var di = s.deck.length - 1; di >= 0; di--) {
          if (SBC.CARDS[s.deck[di]].type === wantType) { matchIdx = di; break; }
        }
        if (matchIdx === -1) matchIdx = s.deck.length - 1;
        var picked = s.deck.splice(matchIdx, 1)[0];
        this.shuffleDeck(rng);
        player.hand.push(picked);
        this.emit({ type: 'draw', player: idx, cardId: picked, searchType: wantType });
        break;

      case 'vault_exchange':
        var exIdx = typeof opts.handIndex === 'number' ? opts.handIndex : 0;
        var returnedId = player.hand.splice(exIdx, 1)[0];
        s.deck.unshift(returnedId);
        this.shuffleDeck(rng);
        var drawnId = SBC.Deck.draw(s.deck);
        player.hand.push(drawnId);
        this.emit({
          type: 'cardExchanged',
          player: idx,
          returnedCardId: returnedId,
          drawnCardId: drawnId
        });
        break;

      // ===== 3. 情報分析室 =====
      case 'analysis_intel':
        var consumedLabel = '';
        var cardPos = player.hand.indexOf('intel_card');
        if (cardPos >= 0) {
          player.hand.splice(cardPos, 1);
          player.discard.push('intel_card');
          consumedLabel = '情報カード';
        } else {
          var popInfo = s.central.savedInfo[idx].shift();
          consumedLabel = popInfo ? popInfo.label : '特殊情報';
        }
        player.weaknessFound = true;
        var scannedCount = 0;
        player.inbox.forEach(function (m) {
          if (!m.inspected) { m.inspected = true; scannedCount++; }
        });
        var aDef = [];
        if (enemy.shield > 0) aDef.push('FW待機(−' + enemy.shield + ')');
        if (enemy.waf > 0) aDef.push('WAF待機');
        var aCards = enemy.hand.slice(0, 2).map(function (id) { return '『' + SBC.CARDS[id].name + '』'; }).join('・') || 'なし';
        var aSummary = '弱点特定(+2＆FW貫通) ／ 相手防御：' + (aDef.length ? aDef.join('・') : 'なし') + ' ／ 手札：' + aCards;
        this.addIntel(player, aSummary);
        this.emit({
          type: 'analysisComplete',
          player: idx,
          consumedLabel: consumedLabel,
          scannedCount: scannedCount,
          summary: aSummary
        });
        break;

      case 'analysis_logs':
        if (s.central.defense[enemyIdx] > 0) {
          s.central.defense[enemyIdx]--;
          this.emit({
            type: 'centralBlocked',
            player: idx,
            defender: enemyIdx,
            actionLabel: act.label,
            defenseLeft: s.central.defense[enemyIdx]
          });
        } else {
          // 相手の過去の行動ログ（直近3件）を抽出（viewer = enemyIdx で本来の内容を取得）
          var past = [];
          for (var ei = s.events.length - 1; ei >= 0 && past.length < 3; ei--) {
            var ev = s.events[ei];
            if (ev.type === 'turnChange' || ev.type === 'gameOver') continue;
            var actWho = ev.player !== undefined ? ev.player : (ev.attacker !== undefined ? ev.attacker : null);
            if (actWho !== enemyIdx) continue;
            var txt = this.summarizeEventForLog(ev);
            if (txt) past.push(txt);
          }
          var logSummary = past.length ? past.join(' ／ ') : '記録されている相手の行動はまだありません';
          this.addIntel(player, '過去ログ調査：' + logSummary);
          this.emit({
            type: 'logsInvestigated',
            player: idx,
            targetPlayer: enemyIdx,
            entries: past,
            summary: logSummary
          });
        }
        break;

      case 'analysis_traces':
        var recentTraces = s.central.traces.slice(-3).reverse().map(function (tr) { return tr.summary; });
        player.shield += 1;
        var traceSaved = false;
        if (s.central.savedInfo[idx].length < SBC.Config.MAX_SAVED_INFO) {
          s.central.savedInfo[idx].push({
            uid: s.central.nextInfoId++,
            label: '攻撃痕跡レポート',
            detail: recentTraces.length ? recentTraces[0] : 'ネットワーク監視データ'
          });
          traceSaved = true;
        }
        var traceSummary = recentTraces.length ? recentTraces.join(' ／ ') : '直近の攻撃痕跡はまだありません（事前対策FW+1）';
        this.addIntel(player, '痕跡解析：' + traceSummary);
        this.emit({
          type: 'tracesAnalyzed',
          player: idx,
          traces: recentTraces,
          shieldAfter: player.shield,
          savedToDb: traceSaved,
          summary: traceSummary
        });
        break;

      // ===== 4. セキュリティ管理室 =====
      case 'sec_honeypot':
        s.central.honeypots[idx]++;
        this.emit({
          type: 'honeypotPlaced',
          player: idx,
          count: s.central.honeypots[idx]
        });
        break;

      case 'sec_detect':
        var disarmed = s.central.honeypots[enemyIdx];
        s.central.honeypots[enemyIdx] = 0;
        var enemyAccesses = s.central.accessHistory.filter(function (h) { return h.player === enemyIdx; })
          .slice(-3).reverse()
          .map(function (h) { return 'T' + h.turn + '【' + h.roomName + '】' + h.label; });
        var detSummary = (disarmed > 0 ? '相手のハニーポット' + disarmed + '個を検知＆無力化 ／ ' : '相手の罠なし ／ ') +
          (enemyAccesses.length ? '相手アクセス：' + enemyAccesses.join('・') : '相手のCENTRAL SERVERアクセス履歴なし');
        this.addIntel(player, detSummary);
        this.emit({
          type: 'intrusionDetected',
          player: idx,
          disarmed: disarmed,
          accesses: enemyAccesses,
          summary: detSummary
        });
        break;

      case 'sec_fortify':
        s.central.defense[idx]++;
        player.shield += 1;
        this.emit({
          type: 'centralFortified',
          player: idx,
          defenseLevel: s.central.defense[idx],
          shieldAfter: player.shield
        });
        break;
    }

    return { ok: true };
  },

  addIntel: function (player, text) {
    player.intel.unshift(text);
    if (player.intel.length > 6) player.intel.pop();
  },

  shuffleDeck: function (rng) {
    var deck = this.state.deck;
    for (var j = deck.length - 1; j > 0; j--) {
      var k = Math.floor(rng() * (j + 1));
      var tmp = deck[j]; deck[j] = deck[k]; deck[k] = tmp;
    }
  },

  summarizeEventForLog: function (ev) {
    switch (ev.type) {
      case 'cardUsed': return '『' + SBC.CARDS[ev.cardId].name + '』を使用';
      case 'centralAccess': return '【' + ev.roomName + '】で「' + ev.label + '」';
      case 'mailOpened': return 'メール開封（' + (ev.safe ? '正規' : '危険') + '）';
      case 'mailDeleted': return '受信メールを削除';
      case 'access': return '中央サーバーからカード取得';
    }
    return null;
  },

  // ---------- 操作：カードを使う ----------
  playCard: function (handIndex, target) {
    var s = this.state;
    var idx = this.actingPlayerIndex();
    var why = this.checkCard(idx, handIndex, target);
    if (why) return { ok: false, reason: why };

    s.actionCount++;
    var player = s.players[idx];
    var id = player.hand[handIndex];
    var def = SBC.CARDS[id];
    var isResponse = s.phase === 'response';

    var apBefore = player.ap;
    SBC.AP.spend(player, def.ap);
    player.hand.splice(handIndex, 1);
    player.discard.push(id);
    this.emit({
      type: 'cardUsed',
      player: idx,
      cardId: id,
      apBefore: apBefore,
      apAfter: player.ap,
      response: isResponse,
      target: target || null
    });

    var handler = SBC.Effects[def.effect.kind];
    if (isResponse) {
      handler.respond(this, player, def.effect, target);
      this.resolveAttack();
    } else {
      handler.apply(this, player, def.effect, target);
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

  // ---------- 操作：メールを受け入れる（開く） ----------
  openMail: function (mailUid) {
    var s = this.state;
    var idx = s.current;
    var why = this.checkMailAction(idx, mailUid);
    if (why) return { ok: false, reason: why };

    s.actionCount++;
    var player = s.players[idx];
    var enemy = s.players[(idx + 1) % s.players.length];
    var pos = -1;
    for (var i = 0; i < player.inbox.length; i++) {
      if (player.inbox[i].uid === mailUid) { pos = i; break; }
    }
    var mail = player.inbox.splice(pos, 1)[0];

    this.emit({
      type: 'mailOpened',
      player: idx,
      mailUid: mail.uid,
      subject: mail.subject,
      kind: mail.kind,
      safe: mail.safe,
      source: mail.source,
      fromPlayer: mail.fromPlayer
    });

    if (mail.kind === 'legit_card') {
      if (s.deck.length > 0) this.drawFromServer(player);
    } else if (mail.kind === 'legit_intel') {
      var peekHand = enemy.hand.slice(0, 2);
      var topDeck = s.deck.length > 0 ? s.deck[s.deck.length - 1] : null;
      var parts = [];
      if (peekHand.length) {
        parts.push('相手の手札：' + peekHand.map(function (id) { return '『' + SBC.CARDS[id].name + '』'; }).join('・'));
      } else {
        parts.push('相手の手札は0枚');
      }
      if (topDeck) parts.push('山札の次：『' + SBC.CARDS[topDeck].name + '』');
      var infoText = parts.join(' ／ ');
      player.intel.unshift(infoText);
      if (player.intel.length > 5) player.intel.pop();
      this.emit({
        type: 'intelGained',
        player: idx,
        targetPlayer: enemy.index,
        cause: 'mail',
        peekHand: peekHand,
        topDeck: topDeck,
        summary: infoText
      });
    } else if (mail.kind === 'legit_ap') {
      var beforeGain = player.ap;
      var gained = SBC.AP.gain(player, 2);
      this.emit({ type: 'apChange', player: idx, before: beforeGain, after: player.ap, delta: gained, cause: 'legit_ap' });
    } else if (mail.kind === 'scam_ap') {
      var beforeLose = player.ap;
      var lost = SBC.AP.lose(player, 2);
      this.emit({ type: 'apChange', player: idx, before: beforeLose, after: player.ap, delta: -lost, cause: 'scam_ap' });
    } else if (mail.kind === 'scam_malware' || mail.kind === 'phishing') {
      var normalIdx = -1;
      for (var k = 0; k < player.pcs.length; k++) {
        if (player.pcs[k].status === 'normal') { normalIdx = k; break; }
      }
      if (mail.kind === 'phishing') player.authLeaked = true;
      if (normalIdx >= 0) {
        player.pcs[normalIdx].status = 'hijacked';
        this.emit({
          type: 'pcHijacked',
          attacker: mail.fromPlayer,
          defender: idx,
          pcIndex: normalIdx,
          pcName: player.pcs[normalIdx].name,
          attackKind: mail.kind,
          apLost: 0,
          authLeaked: mail.kind === 'phishing',
          maxApAfter: SBC.AP.maxFor(player)
        });
      } else {
        var hpBefore = player.hp;
        SBC.HP.takeDirect(player, 1);
        this.emit({ type: 'hpChange', player: idx, before: hpBefore, after: player.hp, cause: mail.kind, amount: 1 });
      }
    } else if (mail.kind === 'social_eng') {
      var seBefore = player.ap;
      var seLost = SBC.AP.lose(player, 2);
      this.emit({ type: 'apChange', player: idx, before: seBefore, after: player.ap, delta: -seLost, cause: 'social_eng' });
      if (player.hand.length > 0) {
        var leakedId = player.hand[0];
        var leakText = '漏洩した相手の手札：『' + SBC.CARDS[leakedId].name + '』';
        enemy.intel.unshift(leakText);
        if (enemy.intel.length > 5) enemy.intel.pop();
        this.emit({
          type: 'intelGained',
          player: enemy.index,
          targetPlayer: idx,
          cause: 'social_eng',
          peekHand: [leakedId],
          topDeck: null,
          summary: leakText
        });
      }
    }

    this.updateWinner();
    return { ok: true };
  },

  // ---------- 操作：メールを削除する（破棄） ----------
  deleteMail: function (mailUid) {
    var s = this.state;
    var idx = s.current;
    var why = this.checkMailAction(idx, mailUid);
    if (why) return { ok: false, reason: why };

    s.actionCount++;
    var player = s.players[idx];
    var pos = -1;
    for (var i = 0; i < player.inbox.length; i++) {
      if (player.inbox[i].uid === mailUid) { pos = i; break; }
    }
    var mail = player.inbox.splice(pos, 1)[0];
    this.emit({
      type: 'mailDeleted',
      player: idx,
      mailUid: mail.uid,
      subject: mail.subject,
      wasSafe: mail.safe
    });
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
  drawFromServer: function (player) {
    var id = SBC.Deck.draw(this.state.deck);
    if (!id) return null;
    player.hand.push(id);
    this.emit({ type: 'draw', player: player.index, cardId: id });
    return id;
  },

  // 攻撃開始：防御側に防御・カウンターの機会を渡す
  startAttack: function (attackerIndex, effectOrDamage, targetInfo) {
    var s = this.state;
    var defenderIdx = (attackerIndex + 1) % s.players.length;
    var defender = s.players[defenderIdx];
    var eff = typeof effectOrDamage === 'number' ? { damage: effectOrDamage } : effectOrDamage;
    var targetType = (targetInfo && targetInfo.targetType) || 'server';
    var pcIndex = (targetInfo && typeof targetInfo.pcIndex === 'number') ? targetInfo.pcIndex : 0;
    var pc = defender.pcs[pcIndex];

    var baseDamage = eff.damage || 0;
    var bonus = 0;
    var bonusReasons = [];
    var bypassFirewall = !!eff.bypassFirewall;
    var usedAuthLeak = false;
    var usedWeakness = false;
    var attacker = s.players[attackerIndex];

    if (targetType === 'server') {
      var hasHijacked = SBC.Player.hasHijackedPc(defender);
      if (eff.ransomBonus && hasHijacked) {
        bonus += eff.ransomBonus;
        bypassFirewall = true;
        bonusReasons.push('乗っ取りPCからの横展開 +' + eff.ransomBonus + '＆FW貫通');
      } else if (hasHijacked) {
        bonus += 1;
        bonusReasons.push('乗っ取りPCの踏み台 +1');
      }
      if (defender.authLeaked) {
        bonus += 2;
        bypassFirewall = true;
        usedAuthLeak = true;
        bonusReasons.push('認証流出 +2＆FW貫通');
      }
      if (attacker.weaknessFound) {
        bonus += 2;
        bypassFirewall = true;
        usedWeakness = true;
        bonusReasons.push('情報分析の弱点特定 +2＆FW貫通');
      }
    }

    var totalDamage = targetType === 'server' ? baseDamage + bonus : 0;
    s.pending = {
      attacker: attackerIndex,
      defender: defenderIdx,
      targetType: targetType,
      pcIndex: pcIndex,
      pcName: pc ? pc.name : 'PC-1',
      attackKind: eff.attackKind || 'normal',
      baseDamage: baseDamage,
      bonus: bonus,
      bonusReasons: bonusReasons,
      damage: totalDamage,
      bypassFirewall: bypassFirewall,
      usedAuthLeak: usedAuthLeak,
      usedWeakness: usedWeakness,
      overload: eff.overload || 0,
      leakDeck: !!eff.leakDeck,
      apPenalty: eff.apPenalty || (eff.damage >= 4 ? 1 : 0),
      blocked: false,
      blockedBy: null,
      counterDamage: 0
    };
    s.phase = 'response';
    s.central.traces.push({
      turn: s.turnNumber,
      attacker: attackerIndex,
      defender: defenderIdx,
      targetType: targetType,
      attackKind: s.pending.attackKind,
      summary: 'T' + s.turnNumber + ' ' + (targetType === 'pc' ? s.pending.pcName + 'への侵入攻撃' : 'サーバー攻撃(' + s.pending.attackKind + ')')
    });
    if (s.central.traces.length > 20) s.central.traces.shift();
    this.emit({
      type: 'attackDeclared',
      attacker: attackerIndex,
      defender: defenderIdx,
      targetType: targetType,
      pcIndex: pcIndex,
      pcName: s.pending.pcName,
      attackKind: s.pending.attackKind,
      damage: totalDamage,
      baseDamage: baseDamage,
      bonusReasons: bonusReasons,
      bypassFirewall: bypassFirewall
    });
  },

  // 攻撃の結果を確定する
  resolveAttack: function () {
    var s = this.state;
    var p = s.pending;
    var defender = s.players[p.defender];
    var attacker = s.players[p.attacker];
    s.pending = null;
    s.phase = 'main';

    if (p.targetType === 'pc') {
      if (p.blocked) {
        this.emit({
          type: 'damageCalc',
          attacker: p.attacker,
          defender: p.defender,
          targetType: 'pc',
          pcName: p.pcName,
          base: 0,
          reduced: 0,
          actual: 0,
          blocked: true,
          blockedBy: p.blockedBy
        });
      } else {
        var pc = defender.pcs[p.pcIndex];
        if (pc && pc.status === 'normal') {
          pc.status = 'hijacked';
          var apLost = p.apPenalty > 0 ? SBC.AP.lose(defender, p.apPenalty) : 0;
          this.emit({
            type: 'pcHijacked',
            attacker: p.attacker,
            defender: p.defender,
            pcIndex: p.pcIndex,
            pcName: pc.name,
            attackKind: p.attackKind,
            apLost: apLost,
            maxApAfter: SBC.AP.maxFor(defender)
          });
        } else {
          // すでに乗っ取られているPCへ追撃 → サーバーへ2ダメージ波及
          var ovBefore = defender.hp;
          SBC.HP.takeDirect(defender, 2);
          var ovCalc = this.emit({
            type: 'damageCalc',
            attacker: p.attacker,
            defender: p.defender,
            targetType: 'pc_overflow',
            pcName: p.pcName,
            base: 2,
            reduced: 0,
            actual: 2,
            blocked: false
          });
          ovCalc.snap.players[p.defender].hp = ovBefore;
          this.emit({ type: 'hpChange', player: p.defender, before: ovBefore, after: defender.hp, cause: 'pc_overflow', amount: 2 });
        }
      }
    } else {
      // 個人サーバーへの攻撃
      if (p.usedAuthLeak) defender.authLeaked = false;
      if (p.usedWeakness) attacker.weaknessFound = false;

      if (p.blocked) {
        this.emit({
          type: 'damageCalc',
          attacker: p.attacker,
          defender: p.defender,
          targetType: 'server',
          attackKind: p.attackKind,
          base: p.damage,
          reduced: 0,
          actual: 0,
          blocked: true,
          blockedBy: p.blockedBy
        });
      } else {
        var hpBefore = defender.hp;
        var shieldBefore = defender.shield;
        var wafBefore = defender.waf;
        var r = SBC.HP.takeAttack(defender, p.damage, {
          attackKind: p.attackKind,
          bypassFirewall: p.bypassFirewall
        });
        var calcEv = this.emit({
          type: 'damageCalc',
          attacker: p.attacker,
          defender: p.defender,
          targetType: 'server',
          attackKind: p.attackKind,
          base: p.damage,
          baseDamage: p.baseDamage,
          bonusReasons: p.bonusReasons,
          shieldBefore: shieldBefore,
          wafBefore: wafBefore,
          fwReduced: r.fwReduced,
          wafReduced: r.wafReduced,
          wafBlocked: r.wafBlocked,
          fwBypassed: r.fwBypassed,
          reduced: r.reduced,
          actual: r.actual,
          blocked: false
        });
        calcEv.snap.players[p.defender].hp = hpBefore;

        this.emit({
          type: 'hpChange',
          player: p.defender,
          before: hpBefore,
          after: defender.hp,
          cause: 'attack',
          amount: r.actual,
          wafBlocked: r.wafBlocked
        });

        // 付加効果（WAF完全防御時は無効）
        if (!r.wafBlocked) {
          if (p.overload > 0 && r.actual > 0) {
            defender.overload += p.overload;
            this.emit({
              type: 'overloadApplied',
              attacker: p.attacker,
              defender: p.defender,
              amount: p.overload,
              totalOverload: defender.overload
            });
          }
          if (p.leakDeck && s.deck.length > 0) {
            var topCard = s.deck[s.deck.length - 1];
            var leakSummary = '山札の次のカード：『' + SBC.CARDS[topCard].name + '』';
            attacker.intel.unshift(leakSummary);
            if (attacker.intel.length > 5) attacker.intel.pop();
            this.emit({
              type: 'intelGained',
              player: p.attacker,
              targetPlayer: p.defender,
              cause: 'sql_injection',
              peekHand: [],
              topDeck: topCard,
              summary: leakSummary
            });
          }
        }
      }
    }

    // 反撃プログラムの1ダメージ（攻撃ではないのでファイアウォールでは軽減されない）
    if (p.counterDamage > 0) {
      var aBefore = attacker.hp;
      SBC.HP.takeDirect(attacker, p.counterDamage);
      this.emit({ type: 'hpChange', player: p.attacker, before: aBefore, after: attacker.hp, cause: 'counter', amount: p.counterDamage });
    }
    this.updateWinner();
  },

  updateWinner: function () {
    var w = SBC.Victory.check(this.state);
    if (w !== null) {
      this.state.winner = w;
      this.state.phase = 'over';
      this.emit({ type: 'gameOver', winner: w });
    }
  }
};
