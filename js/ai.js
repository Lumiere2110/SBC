// =============================================================
// ai.js — CPU の考え方（ゲームロジック。画面には触らない）
//
// CPU が見てよいのは「公開情報」と「自分の手札・受信トレイ」だけ。
// 相手の手札や未解析メールの中身はズルして見ない。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.AI = (function () {
  function findCard(game, me, test, target) {
    var hand = game.state.players[me].hand;
    var best = -1;
    for (var i = 0; i < hand.length; i++) {
      if (game.checkCard(me, i, target) !== null) continue;
      var def = SBC.CARDS[hand[i]];
      if (!test(def)) continue;
      if (best === -1 || def.ap > SBC.CARDS[hand[best]].ap) best = i;
    }
    return best;
  }

  function findCheapest(game, me, test, target) {
    var hand = game.state.players[me].hand;
    var best = -1;
    for (var i = 0; i < hand.length; i++) {
      if (game.checkCard(me, i, target) !== null || !test(SBC.CARDS[hand[i]])) continue;
      if (best === -1 || SBC.CARDS[hand[i]].ap < SBC.CARDS[hand[best]].ap) best = i;
    }
    return best;
  }

  function has(game, me, kind) {
    return game.state.players[me].hand.some(function (id) { return SBC.CARDS[id].effect.kind === kind; });
  }

  // ---------- 相手の攻撃を受けたとき ----------
  function decideResponse(game, me) {
    var p = game.state.pending;
    var self = game.state.players[me];
    // すでに設置してあるFW・WAFだけで0ダメージにできるなら、カードとAPを使わない
    if (p && p.targetType === 'server') {
      if (p.attackKind === 'sql_injection' && self.waf > 0) return { type: 'pass' };
      if (p.damage <= (p.bypassFirewall ? 0 : self.shield) + self.waf) return { type: 'pass' };
    }
    if (p && p.targetType === 'pc') {
      // PCへの攻撃：EDR → 反撃プログラム → パス
      var edr = findCard(game, me, function (d) { return d.effect.kind === 'edr'; });
      if (edr >= 0) return { type: 'play', handIndex: edr };
      var cntPc = findCard(game, me, function (d) { return d.effect.kind === 'counter'; });
      if (cntPc >= 0) return { type: 'play', handIndex: cntPc };
      return { type: 'pass' };
    }

    // SQLインジェクションには WAF を最優先
    if (p && p.attackKind === 'sql_injection') {
      var wafSql = findCard(game, me, function (d) { return d.effect.kind === 'waf'; });
      if (wafSql >= 0) return { type: 'play', handIndex: wafSql };
    }
    // 1. 反撃プログラム
    var i = findCard(game, me, function (d) { return d.effect.kind === 'counter'; });
    if (i >= 0) return { type: 'play', handIndex: i };
    // 2. ファイアウォール（貫通されない攻撃のとき）
    if (!p || !p.bypassFirewall) {
      i = findCard(game, me, function (d) { return d.effect.kind === 'shield'; });
      if (i >= 0) return { type: 'play', handIndex: i };
    }
    // 3. WAF
    i = findCard(game, me, function (d) { return d.effect.kind === 'waf'; });
    if (i >= 0) return { type: 'play', handIndex: i };
    return { type: 'pass' };
  }

  // ---------- 自分のターン ----------
  function decideMain(game, me) {
    var s = game.state;
    var self = s.players[me];
    var enemy = s.players[(me + 1) % s.players.length];

    // 0. 受信トレイの処理（解析済みは即処理、未解析はメール解析があれば解析）
    for (var m = 0; m < self.inbox.length; m++) {
      var mail = self.inbox[m];
      if (mail.inspected) {
        return mail.safe ? { type: 'openMail', mailUid: mail.uid } : { type: 'deleteMail', mailUid: mail.uid };
      }
    }
    if (self.inbox.length > 0) {
      var scan = findCard(game, me, function (d) { return d.effect.kind === 'mail_scan'; });
      if (scan >= 0) return { type: 'play', handIndex: scan, target: { mailUid: self.inbox[0].uid } };
      // 解析カードがない場合：未解析の中身は見ず、受信数と手札状況だけで判断する
      var oldest = self.inbox[0];
      if (self.inbox.length >= 2 || self.hand.length >= 5) {
        return { type: 'deleteMail', mailUid: oldest.uid };
      }
      return { type: 'openMail', mailUid: oldest.uid };
    }

    var reserve = (has(game, me, 'counter') || has(game, me, 'shield') || has(game, me, 'waf') || has(game, me, 'edr')) ? 2 : 0;
    var spare = function (cost) { return self.ap - cost >= reserve; };

    // 1. 倒せるならAPを残さずにサーバー攻撃する（相手の非公開FW/WAFは見ない）
    var finisher = findCard(game, me, function (d) {
      if (d.effect.kind !== 'attack') return false;
      var dmg = d.effect.damage + (SBC.Player.hasHijackedPc(enemy) ? (d.effect.ransomBonus || 1) : 0) + (enemy.authLeaked ? 2 : 0) + (self.weaknessFound ? 2 : 0);
      return dmg >= enemy.hp;
    }, { targetType: 'server' });
    if (finisher >= 0) return { type: 'play', handIndex: finisher };

    // 1.5 情報カードやDB保存済み情報があり、弱点未特定なら情報分析室で分析する
    if (!self.weaknessFound && spare(2) && game.checkCentralAction(me, 'analysis_intel') === null) {
      return { type: 'central', actionId: 'analysis_intel' };
    }

    // 2. 乗っ取られたPCがあれば EDR または PC入替で修復・廃棄する
    var hijacked = SBC.Player.hijackedPcIndices(self);
    if (hijacked.length > 0) {
      var edrFix = findCard(game, me, function (d) { return d.effect.kind === 'edr' && spare(d.ap); }, { pcIndex: hijacked[0] });
      if (edrFix >= 0) return { type: 'play', handIndex: edrFix, target: { pcIndex: hijacked[0] } };
      var replacePc = findCard(game, me, function (d) { return d.effect.kind === 'summon_pc' && spare(d.ap); }, { mode: 'replace', pcIndex: hijacked[0] });
      if (replacePc >= 0) return { type: 'play', handIndex: replacePc, target: { mode: 'replace', pcIndex: hijacked[0] } };
    }

    // 3. PCが上限未満なら PC召喚で最大APを増やす
    if (self.pcs.length < SBC.Config.MAX_PCS) {
      var addPc = findCard(game, me, function (d) { return d.effect.kind === 'summon_pc' && spare(d.ap); }, { mode: 'add' });
      if (addPc >= 0) return { type: 'play', handIndex: addPc, target: { mode: 'add' } };
    }

    // 3.5 過負荷でAPを失い、HPも減っているなら、バックアップで両方取り戻す（APの差し引きは0）
    if (self.overloadLoss >= 2 && self.hp < SBC.Config.MAX_HP) {
      var recover = findCard(game, me, function (d) { return d.effect.kind === 'heal'; });
      if (recover >= 0) return { type: 'play', handIndex: recover };
    }

    // 4. HPが半分以下または異常状態ならバックアップで回復
    if (self.hp <= SBC.Config.MAX_HP / 2 || self.authLeaked) {
      var heal = findCard(game, me, function (d) { return d.effect.kind === 'heal' && spare(d.ap); });
      if (heal >= 0) return { type: 'play', handIndex: heal };
    }

    // 5. SQLインジェクションは通常FW貫通＋情報取得なので優先度高め
    var sqli = findCard(game, me, function (d) { return d.effect.attackKind === 'sql_injection' && spare(d.ap); }, { targetType: 'server' });
    if (sqli >= 0 && enemy.ap >= 2) return { type: 'play', handIndex: sqli, target: { targetType: 'server' } };

    // 6. 相手のPCがまだ1台も乗っ取られていないなら、いちばん安いPC攻撃で乗っ取る
    //    （相手の最大APが2減り、以後のサーバー攻撃が+1になる）
    var enemyNormalPc = -1;
    for (var k = 0; k < enemy.pcs.length; k++) {
      if (enemy.pcs[k].status === 'normal') { enemyNormalPc = k; break; }
    }
    if (enemyNormalPc >= 0 && !SBC.Player.hasHijackedPc(enemy)) {
      var pcAtk = findCheapest(game, me, function (d) { return d.effect.kind === 'attack' && d.effect.pcAttack && spare(d.ap); }, { targetType: 'pc', pcIndex: enemyNormalPc });
      if (pcAtk >= 0) return { type: 'play', handIndex: pcAtk, target: { targetType: 'pc', pcIndex: enemyNormalPc } };
    }

    // 7. 通常のサーバー攻撃
    var canBeBlocked = enemy.ap >= 2;
    var atk = findCard(game, me, function (d) { return d.effect.kind === 'attack' && spare(d.ap); }, { targetType: 'server' });
    if (atk >= 0 && canBeBlocked) {
      var cheap = findCheapest(game, me, function (d) { return d.effect.kind === 'attack' && spare(d.ap); }, { targetType: 'server' });
      if (cheap >= 0) atk = cheap;
    }
    if (atk >= 0) return { type: 'play', handIndex: atk, target: { targetType: 'server' } };

    // 8. フィッシング／ソーシャルエンジニアリングで偽メールを送る
    var mailAtk = findCard(game, me, function (d) { return d.effect.kind === 'send_mail' && spare(d.ap); });
    if (mailAtk >= 0) return { type: 'play', handIndex: mailAtk };

    // 9. 攻撃カードがない・手札が少ないときは『カード検索』カードやドローを使う
    var noAttack = !has(game, me, 'attack');
    if (noAttack && s.deck.length > 0) {
      var searchCard = findCard(game, me, function (d) { return d.effect.kind === 'card_search' && spare(d.ap); }, { cardType: 'attack' });
      if (searchCard >= 0) return { type: 'play', handIndex: searchCard, target: { cardType: 'attack' } };
    }
    if ((noAttack || self.hand.length <= 3) && s.deck.length > 0) {
      var draw = findCard(game, me, function (d) { return d.effect.kind === 'draw' && spare(d.ap); });
      if (draw >= 0) return { type: 'play', handIndex: draw };
      if (game.checkAccess(me) === null && spare(SBC.Config.ACCESS_COST)) return { type: 'central', actionId: 'vault_draw' };
    }

    // 9.5 余裕があれば手札の『ハニーポット』カード（AP3）や防御カード（FW／WAF）をフィールドへ伏せて設置する
    if (s.central.honeypots[me] === 0) {
      var hpCard = findCard(game, me, function (d) { return d.effect.kind === 'honeypot' && spare(d.ap); });
      if (hpCard >= 0) return { type: 'play', handIndex: hpCard };
    }
    if (self.shield === 0 && self.waf === 0) {
      var defSet = findCard(game, me, function (d) { return (d.effect.kind === 'shield' || d.effect.kind === 'waf') && spare(d.ap); });
      if (defSet >= 0) return { type: 'play', handIndex: defSet };
    }

    // 10. 少しでもHPが減っていて余裕があれば回復
    if (self.hp <= SBC.Config.MAX_HP - 3) {
      var heal2 = findCard(game, me, function (d) { return d.effect.kind === 'heal' && spare(d.ap); });
      if (heal2 >= 0) return { type: 'play', handIndex: heal2 };
    }

    // 10.5 APが余っていれば、次の攻撃を強めるために特殊情報を保存しておく（次に情報分析室で使う）
    if (!self.weaknessFound && s.central.savedInfo[me].length === 0 && has(game, me, 'attack') &&
        spare(2) && game.checkCentralAction(me, 'db_save_special') === null) {
      return { type: 'central', actionId: 'db_save_special' };
    }

    // 11. 膠着防止：ターン開始時の最大APのまま何もできず、防御用AP確保のせいで攻撃を打てていない場合は攻撃する
    if (reserve > 0 && (self.ap >= SBC.AP.maxFor(self) || s.deck.length === 0)) {
      var fallbackAtk = findCard(game, me, function (d) { return d.effect.kind === 'attack'; }, { targetType: 'server' });
      if (fallbackAtk >= 0 && (self.ap >= SBC.AP.maxFor(self) || self.ap > 2)) {
        return { type: 'play', handIndex: fallbackAtk };
      }
      var fallbackDraw = findCard(game, me, function (d) { return d.effect.kind === 'draw'; });
      if (fallbackDraw >= 0 && self.ap >= SBC.AP.maxFor(self)) return { type: 'play', handIndex: fallbackDraw };
    }

    return { type: 'end' };
  }

  function decide(game, me) {
    var s = game.state;
    if (s.phase === 'response') return decideResponse(game, me);
    return decideMain(game, me);
  }

  function perform(game, action) {
    switch (action.type) {
      case 'play': return game.playCard(action.handIndex, action.target);
      case 'openMail': return game.openMail(action.mailUid);
      case 'deleteMail': return game.deleteMail(action.mailUid);
      case 'central': return game.centralAction(action.actionId, action.opts);
      case 'access': return game.accessServer();
      case 'pass': return game.pass();
      default: return game.endTurn();
    }
  }

  return { decide: decide, perform: perform };
})();
