// =============================================================
// effects.js — カード効果の処理（ゲームロジック）
//
// cards.js の effect.kind ごとに処理を定義する。
//   canUse(game, player, effect, target)  … 使える状態か（使えなければ理由を返す）
//   apply(game, player, effect, target)   … 自分のターンに使ったときの処理
//   respond(game, player, effect, target) … 相手の攻撃を受けたときに使ったときの処理
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Effects = {
  // 攻撃（サーバー または PC へ）
  attack: {
    canUse: function (game, player, effect, target) {
      if (target && target.targetType === 'pc') {
        if (!effect.pcAttack) return 'この攻撃カードは相手の個人サーバーのみ対象にできます';
        var defender = game.state.players[(player.index + 1) % game.state.players.length];
        var pcIdx = typeof target.pcIndex === 'number' ? target.pcIndex : 0;
        if (!defender.pcs[pcIdx]) return '指定されたPCが存在しません';
      }
      return null;
    },
    apply: function (game, player, effect, target) {
      var targetType = (target && target.targetType === 'pc' && effect.pcAttack) ? 'pc' : 'server';
      var pcIndex = (target && typeof target.pcIndex === 'number') ? target.pcIndex : 0;
      game.startAttack(player.index, effect, { targetType: targetType, pcIndex: pcIndex });
    }
  },

  // 偽装メール送信攻撃（フィッシング／ソーシャルエンジニアリング）
  send_mail: {
    canUse: function (game, player) {
      var defender = game.state.players[(player.index + 1) % game.state.players.length];
      if (defender.inbox.length >= SBC.Config.MAX_INBOX) {
        return '相手の受信トレイがいっぱいです（最大' + SBC.Config.MAX_INBOX + '通）';
      }
      return null;
    },
    apply: function (game, player, effect) {
      var defender = game.state.players[(player.index + 1) % game.state.players.length];
      var mail = SBC.Mail.create(effect.mailKind, {
        source: 'opponent',
        fromPlayer: player.index,
        rng: game.options.rng
      });
      defender.inbox.push(mail);
      game.emit({
        type: 'mailSent',
        attacker: player.index,
        defender: defender.index,
        mailKind: effect.mailKind,
        mailUid: mail.uid,
        subject: mail.subject
      });
    }
  },

  // ファイアウォール：サーバー攻撃ダメージを軽減（SQLi・PC攻撃は防げない）
  shield: {
    canUse: function (game) {
      if (game.state.phase === 'response' && game.state.pending && game.state.pending.targetType === 'pc') {
        return 'PCへの攻撃はファイアウォールでは防げません（EDRや反撃プログラムを使ってください）';
      }
      return null;
    },
    apply: function (game, player, effect) {
      player.shield += effect.amount;
      game.emit({ type: 'shieldUp', player: player.index, amount: effect.amount, shieldAfter: player.shield, response: false });
    },
    respond: function (game, player, effect) {
      player.shield += effect.amount;
      game.emit({ type: 'shieldUp', player: player.index, amount: effect.amount, shieldAfter: player.shield, response: true });
    }
  },

  // WAF：サーバー攻撃を軽減し、SQLインジェクションは完全防御
  waf: {
    canUse: function (game) {
      if (game.state.phase === 'response' && game.state.pending && game.state.pending.targetType === 'pc') {
        return 'PCへの攻撃はWAFでは防げません（EDRや反撃プログラムを使ってください）';
      }
      return null;
    },
    apply: function (game, player, effect) {
      player.waf += effect.amount;
      game.emit({ type: 'wafUp', player: player.index, amount: effect.amount, wafAfter: player.waf, response: false });
    },
    respond: function (game, player, effect) {
      player.waf += effect.amount;
      game.emit({ type: 'wafUp', player: player.index, amount: effect.amount, wafAfter: player.waf, response: true });
    }
  },

  // EDR / ウイルス駆除：自ターンは乗っ取りPCを修復、防御時はPC攻撃を完全防御
  edr: {
    canUse: function (game, player, effect, target) {
      if (game.state.phase === 'response') {
        if (!game.state.pending || game.state.pending.targetType !== 'pc') {
          return 'サーバーへの攻撃はEDRでは防げません（FW・WAF・反撃プログラムを使ってください）';
        }
        return null;
      }
      if (!SBC.Player.hasHijackedPc(player)) {
        return '乗っ取られているPCがありません';
      }
      if (target && typeof target.pcIndex === 'number') {
        var pc = player.pcs[target.pcIndex];
        if (!pc || pc.status !== 'hijacked') return '選んだPCは乗っ取られていません';
      }
      return null;
    },
    apply: function (game, player, effect, target) {
      var idx = (target && typeof target.pcIndex === 'number' && player.pcs[target.pcIndex] && player.pcs[target.pcIndex].status === 'hijacked')
        ? target.pcIndex
        : SBC.Player.hijackedPcIndices(player)[0];
      var pc = player.pcs[idx];
      pc.status = 'normal';
      game.emit({
        type: 'pcCleaned',
        player: player.index,
        pcIndex: idx,
        pcName: pc.name,
        maxApAfter: SBC.AP.maxFor(player)
      });
    },
    respond: function (game, player) {
      var pending = game.state.pending;
      pending.blocked = true;
      pending.blockedBy = 'edr';
      var pc = player.pcs[pending.pcIndex];
      game.emit({
        type: 'edrBlock',
        player: player.index,
        attacker: pending.attacker,
        pcIndex: pending.pcIndex,
        pcName: pc ? pc.name : 'PC'
      });
    }
  },

  // バックアップ：HP回復＋過負荷で失ったAPを回復・認証流出を解除
  heal: {
    apply: function (game, player, effect) {
      var before = player.hp;
      var healed = SBC.HP.heal(player, effect.amount);
      // 過負荷はターン開始時にAPを減らし終えているので、失った分のAPを取り戻す形で解除する
      var apRestored = player.overloadLoss > 0 ? SBC.AP.gain(player, player.overloadLoss) : 0;
      var clearedOverload = player.overload > 0 || player.overloadLoss > 0;
      var clearedAuthLeak = !!player.authLeaked;
      player.overload = 0;
      player.overloadLoss = 0;
      player.authLeaked = false;
      game.emit({
        type: 'heal',
        player: player.index,
        amount: healed,
        hpBefore: before,
        hpAfter: player.hp,
        clearedOverload: clearedOverload,
        apRestored: apRestored,
        clearedAuthLeak: clearedAuthLeak
      });
    }
  },

  // 反撃プログラム：サーバー・PCどちらの攻撃も防ぎ、相手サーバーに1ダメージ
  counter: {
    respond: function (game, player, effect) {
      var pending = game.state.pending;
      pending.blocked = true;
      pending.blockedBy = 'counter';
      pending.counterDamage = effect.damage;
      game.emit({ type: 'counter', player: player.index, attacker: pending.attacker, damage: effect.damage });
    }
  },

  // PC召喚・入替：新しいPCを増設（AP上限UP）または 乗っ取りPCを捨てて新品に交換
  summon_pc: {
    canUse: function (game, player, effect, target) {
      var canAdd = player.pcs.length < SBC.Config.MAX_PCS;
      var hasHijacked = SBC.Player.hasHijackedPc(player);
      if (target && target.mode === 'replace') {
        var pc = player.pcs[target.pcIndex];
        if (!pc) return '指定されたPCが存在しません';
        if (pc.status !== 'hijacked') return '正常なPCは廃棄対象にできません（乗っ取りPCを選んでください）';
        return null;
      }
      if (target && target.mode === 'add') {
        if (!canAdd) return 'PCはすでに最大（' + SBC.Config.MAX_PCS + '台）です。乗っ取りPCがある場合は廃棄して入れ替えられます';
        return null;
      }
      if (!canAdd && !hasHijacked) {
        return 'PCはすでに最大（' + SBC.Config.MAX_PCS + '台）で、乗っ取りPCもありません';
      }
      return null;
    },
    apply: function (game, player, effect, target) {
      var doReplace = false;
      var replaceIdx = -1;
      if (target && target.mode === 'replace' && typeof target.pcIndex === 'number' && player.pcs[target.pcIndex]) {
        doReplace = true;
        replaceIdx = target.pcIndex;
      } else if (player.pcs.length >= SBC.Config.MAX_PCS && SBC.Player.hasHijackedPc(player)) {
        doReplace = true;
        replaceIdx = SBC.Player.hijackedPcIndices(player)[0];
      }

      if (doReplace) {
        var rep = SBC.Player.replacePc(player, replaceIdx);
        var gainR = SBC.AP.gain(player, 1);
        game.emit({
          type: 'pcReplaced',
          player: player.index,
          pcIndex: replaceIdx,
          oldName: rep.oldPc.name,
          newName: rep.newPc.name,
          maxApAfter: SBC.AP.maxFor(player),
          apGain: gainR
        });
      } else {
        var pc = SBC.Player.addPc(player);
        var gainA = SBC.AP.gain(player, 1);
        game.emit({
          type: 'pcSummoned',
          player: player.index,
          pcName: pc.name,
          pcCount: player.pcs.length,
          maxApAfter: SBC.AP.maxFor(player),
          apGain: gainA
        });
      }
    }
  },

  // メール解析：受信トレイの未解析メール1通の中身と危険度を安全に判別
  mail_scan: {
    canUse: function (game, player, effect, target) {
      var uninspected = player.inbox.filter(function (m) { return !m.inspected; });
      if (!uninspected.length) return '未解析のメールが受信トレイにありません';
      if (target && target.mailUid) {
        var found = player.inbox.filter(function (m) { return m.uid === target.mailUid; })[0];
        if (!found) return '指定されたメールが見つかりません';
        if (found.inspected) return 'そのメールはすでに解析済みです';
      }
      return null;
    },
    apply: function (game, player, effect, target) {
      var mail = null;
      if (target && target.mailUid) {
        mail = player.inbox.filter(function (m) { return m.uid === target.mailUid && !m.inspected; })[0];
      }
      if (!mail) {
        mail = player.inbox.filter(function (m) { return !m.inspected; })[0];
      }
      mail.inspected = true;
      game.emit({
        type: 'mailScanned',
        player: player.index,
        mailUid: mail.uid,
        subject: mail.subject,
        safe: mail.safe,
        mailKind: mail.kind,
        trueSummary: mail.trueSummary
      });
    }
  },

  // ハニーポット（カード・AP3）：CENTRAL SERVER に監視罠を設置
  honeypot: {
    canUse: function (game, player) {
      if (game.state.central.honeypots[player.index] >= SBC.Config.MAX_HONEYPOTS) {
        return 'ハニーポットはすでに最大（' + SBC.Config.MAX_HONEYPOTS + '個）設置されています';
      }
      return null;
    },
    apply: function (game, player) {
      game.recordCentralUsage(player.index, 'security', 'セキュリティ管理室', 'sec_honeypot', 'ハニーポット設置');
      game.state.central.honeypots[player.index]++;
      game.emit({
        type: 'honeypotPlaced',
        player: player.index,
        count: game.state.central.honeypots[player.index]
      });
    }
  },

  // カード検索（カード・AP2）：カード保管庫から指定種類のカードを検索して1枚取得
  card_search: {
    canUse: function (game, player, effect, target) {
      if (game.state.deck.length === 0) return 'カード保管庫の山札がありません';
      if (target && target.cardType) {
        var exists = game.state.deck.some(function (id) { return SBC.CARDS[id].type === target.cardType; });
        if (!exists) return '山札に指定された種類のカードが残っていません';
      }
      return null;
    },
    apply: function (game, player, effect, target) {
      var wantType = (target && target.cardType) || 'attack';
      game.recordCentralUsage(player.index, 'vault', 'カード保管庫', 'vault_search', '特定カード検索');
      var s = game.state;
      var matchIdx = -1;
      for (var di = s.deck.length - 1; di >= 0; di--) {
        if (SBC.CARDS[s.deck[di]].type === wantType) { matchIdx = di; break; }
      }
      if (matchIdx === -1) matchIdx = s.deck.length - 1;
      var picked = s.deck.splice(matchIdx, 1)[0];
      game.shuffleDeck(game.options.rng || Math.random);
      player.hand.push(picked);
      game.emit({ type: 'draw', player: player.index, cardId: picked, searchType: wantType });
    }
  },

  // 情報カード：データベースへ特殊情報として保存する
  store_intel: {
    canUse: function (game, player) {
      if (game.state.central.savedInfo[player.index].length >= SBC.Config.MAX_SAVED_INFO) {
        return 'データベースの保存枠がいっぱいです（最大' + SBC.Config.MAX_SAVED_INFO + '件・情報分析室で分析してください）';
      }
      return null;
    },
    apply: function (game, player) {
      game.recordCentralUsage(player.index, 'database', 'データベース', 'store_intel', '情報カードを保存');
      var c = game.state.central;
      var item = {
        uid: c.nextInfoId++,
        label: '機密データ #' + (c.nextInfoId - 1),
        detail: '情報カードから保存した機密情報（情報分析室で分析可能）'
      };
      c.savedInfo[player.index].push(item);
      game.emit({
        type: 'infoSaved',
        player: player.index,
        label: item.label,
        savedCount: c.savedInfo[player.index].length
      });
    }
  },

  // カード取得：中央サーバーから引く
  draw: {
    canUse: function (game) {
      return game.state.deck.length > 0 ? null : '中央サーバーの山札がありません';
    },
    apply: function (game, player, effect) {
      game.recordCentralUsage(player.index, 'vault', 'カード保管庫', 'acquire', 'カード取得');
      for (var i = 0; i < effect.amount; i++) game.drawFromServer(player);
    }
  }
};
