// =============================================================
// describe.js — イベントの簡潔な説明文と、視認性の高い1行戦闘ログを生成
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Describe = (function () {
  var names = ['プレイヤー1', 'プレイヤー2'];
  function setNames(list) { names = list.slice(); }
  function name(i) { return names[i]; }
  function card(id) { return SBC.CARDS[id]; }
  function other(i) { return (i + 1) % SBC.Config.PLAYER_COUNT; }

  // 攻撃の名前と、防御側が知っておくべきこと（カードデータの defendHint）
  function attackName(kind) { return SBC.CARDS[kind] ? SBC.CARDS[kind].name : '攻撃'; }
  function attackHint(kind, targetType) {
    if (targetType === 'pc') return 'EDR または 反撃プログラム で防御可能';
    return (SBC.CARDS[kind] && SBC.CARDS[kind].defendHint) || '';
  }

  function targetText(cardId, user, target) {
    var def = card(cardId);
    var kind = def.effect.kind;
    if (kind === 'attack') {
      if (target && target.targetType === 'pc') {
        var label = target.pcName || ('PC-' + ((target.pcIndex || 0) + 1));
        return name(other(user)) + 'の ' + label;
      }
      if (target && target.targetType === 'server') return name(other(user)) + 'のサーバー';
      return def.target;
    }
    if (kind === 'send_mail') return name(other(user)) + 'の受信トレイ';
    if (kind === 'shield' || kind === 'waf') return name(user) + 'のネットワーク領域';
    if (kind === 'heal') return name(user) + 'のサーバー';
    if (kind === 'honeypot') return 'セキュリティ管理室（CENTRAL SERVER）';
    if (kind === 'card_search') {
      var ct = target && target.cardType ? SBC.CARD_TYPES[target.cardType].label : '指定種類';
      return 'カード保管庫（' + ct + 'カード検索）';
    }
    if (kind === 'edr') return name(user) + 'の ' + ((target && target.pcName) || 'PC');
    if (kind === 'summon_pc') {
      if (target && target.mode === 'replace') return (target.pcName || '乗っ取りPC') + 'を廃棄→新品PC';
      if (target && target.mode === 'add') return 'PC増設スロット';
      return def.target;
    }
    if (kind === 'mail_scan') return (target && target.subject) ? 'メール「' + target.subject + '」' : '受信トレイ';
    return def.target;
  }

  // viewer の視点から見て、相手の非公開行動かどうか
  function isHidden(ev, viewer) {
    if (viewer === null || viewer === undefined) return false;
    var opp = other(viewer);
    switch (ev.type) {
      case 'cardUsed': return ev.player === opp && !ev.response;
      case 'shieldUp':
      case 'wafUp': return ev.player === opp && !ev.response;
      case 'heal':
      case 'pcSummoned':
      case 'pcReplaced':
      case 'pcCleaned':
      case 'access':
      case 'draw':
      case 'mailArrived':
      case 'mailScanned':
      case 'mailOpened':
      case 'mailDeleted':
      case 'apChange':
      case 'centralAccess':
      case 'infoCardGained':
      case 'infoSaved':
      case 'cardExchanged':
      case 'analysisComplete':
      case 'logsInvestigated':
      case 'tracesAnalyzed':
      case 'honeypotPlaced':
      case 'intrusionDetected':
      case 'centralFortified':
        return ev.player === opp;
      case 'mailSent': return ev.attacker === opp;
      // ソーシャルエンジニアリングで漏れた手札は、漏らした本人にも知らせる
      case 'intelGained': return ev.player === opp && !(ev.cause === 'social_eng' && ev.targetPlayer === viewer);
      case 'pcHijacked': return ev.defender === opp && (ev.attackKind === 'scam_malware' || ev.attackKind === 'phishing');
      case 'hpChange': return ev.player === opp && (ev.cause === 'scam_malware' || ev.cause === 'phishing');
    }
    return false;
  }

  function title(ev, viewer) {
    if (isHidden(ev, viewer)) return '相手の行動（非公開）';
    switch (ev.type) {
      case 'cardUsed': return card(ev.cardId).name;
      case 'attackDeclared': return ev.targetType === 'pc' ? 'PC侵入攻撃' : 'サーバー攻撃';
      case 'shieldUp': return 'ファイアウォール';
      case 'wafUp': return 'WAF展開';
      case 'edrBlock': return 'EDR防御';
      case 'heal': return 'HP回復';
      case 'counter': return '反撃プログラム';
      case 'pass': return '防御なし';
      case 'hpChange': return ev.amount > 0 ? 'サーバー被弾' : '攻撃を防御';
      case 'overloadApplied': return 'DDoS過負荷';
      case 'pcSummoned': return 'PC召喚';
      case 'pcReplaced': return 'PC廃棄・入替';
      case 'pcHijacked': return 'PC乗っ取り';
      case 'pcCleaned': return 'PC修復';
      case 'mailArrived': return 'メール着信';
      case 'mailSent': return '偽装メール送信';
      case 'mailScanned': return 'メール解析';
      case 'mailOpened': return 'メール開封';
      case 'mailDeleted': return 'メール削除';
      case 'apChange': return 'AP変化';
      case 'intelGained': return '情報取得';
      case 'access': return 'カード取得';
      case 'centralAccess': return ev.roomName + '：' + ev.label;
      case 'honeypotTriggered': return 'ハニーポット検知！';
      case 'infoCardGained': return '情報カード取得';
      case 'infoSaved': return 'DBへ保存';
      case 'centralBlocked': return '中央防御が遮断';
      case 'cardExchanged': return 'カード交換';
      case 'analysisComplete': return '情報分析完了';
      case 'logsInvestigated': return '過去ログ調査';
      case 'tracesAnalyzed': return '攻撃痕跡解析';
      case 'honeypotPlaced': return 'ハニーポット設置';
      case 'cardDiscardedFromField': return '設置カード終了';
      case 'intrusionDetected': return '不正アクセス検知';
      case 'centralFortified': return '中央防御強化';
      case 'draw': return ev.searchType ? 'カード検索取得' : 'カード取得';
      case 'turnChange': return 'ターン ' + ev.turnNumber;
      case 'gameOver': return '決着';
    }
    return ev.type;
  }

  // ステージ用の簡潔な説明（1〜2行でパッと理解できる分量）
  function lines(ev, viewer) {
    if (isHidden(ev, viewer)) {
      return [name(other(viewer)) + 'が行動中…（内容は非公開）'];
    }
    var d, L = [];
    switch (ev.type) {
      case 'cardUsed':
        d = card(ev.cardId);
        L.push(name(ev.player) + '：『' + d.name + '』（AP ' + ev.apBefore + '→' + ev.apAfter + '）');
        L.push('対象：' + targetText(ev.cardId, ev.player, ev.target));
        break;
      case 'attackDeclared':
        if (ev.targetType === 'pc') {
          L.push('『' + attackName(ev.attackKind) + '』が ' + name(ev.defender) + 'の ' + ev.pcName + ' へ侵入しようとしています');
          L.push('防御側：' + attackHint(ev.attackKind, 'pc'));
        } else {
          L.push('『' + attackName(ev.attackKind) + '』：' + name(ev.defender) + 'のサーバーへ ' + ev.damage + ' ダメージ攻撃' + (ev.bypassFirewall ? '【FW貫通】' : ''));
          if (ev.bonusReasons && ev.bonusReasons.length) L.push('ボーナス：' + ev.bonusReasons.join('／'));
          if (attackHint(ev.attackKind, 'server')) L.push('防御側：' + attackHint(ev.attackKind, 'server'));
        }
        break;
      case 'shieldUp': L.push('🛡 次のサーバー被弾 −' + ev.amount + '（合計 −' + ev.shieldAfter + '）'); break;
      case 'wafUp': L.push('🧱 SQLi完全防御 ／ 通常被弾 −' + ev.amount); break;
      case 'edrBlock': L.push('🛡 EDRが ' + ev.pcName + ' への侵入を完全遮断！'); break;
      case 'heal':
        L.push('💙 ' + name(ev.player) + 'のHP ' + ev.hpBefore + ' → ' + ev.hpAfter + (ev.amount > 0 ? '（+' + ev.amount + '）' : '（最大）'));
        if (ev.apRestored > 0) L.push('⚡ 過負荷で失ったAPを ' + ev.apRestored + ' 取り戻しました');
        if (ev.clearedAuthLeak) L.push('🔑 認証流出を解除しました');
        break;
      case 'counter': L.push('⛨ 攻撃を完全防御 → 相手へ ' + ev.damage + ' ダメージ反撃！'); break;
      case 'pass': L.push(name(ev.player) + 'は防御しませんでした'); break;
      case 'hpChange':
        if (ev.wafBlocked) {
          L.push('🧱 WAFがSQLインジェクションを完全ブロック！（HP変化なし）');
        } else if (ev.amount === 0) {
          L.push('🛡 防御でダメージ 0！（HP ' + Math.max(0, ev.after) + ' のまま）');
        } else {
          var prefix = ev.cause === 'counter' ? '⛨ 反撃：' : (ev.cause === 'pc_overflow' ? '💻 乗っ取り波及：' : '💥 ');
          var note = ev.fwBypassed ? '【FW貫通】' : (ev.reduced > 0 ? '（防御軽減済）' : '');
          L.push(prefix + name(ev.player) + ' HP ' + Math.max(0, ev.before) + ' → ' + Math.max(0, ev.after) + '（−' + ev.amount + '）' + note);
          if (ev.after <= 0) L.push('🚨 ' + name(ev.player) + 'のサーバーが停止！');
        }
        break;
      case 'overloadApplied': L.push('⚡ ' + name(ev.defender) + 'の次ターン回復AP −' + ev.amount); break;
      case 'pcSummoned': L.push('💻 ' + ev.pcName + ' を召喚（最大AP ' + ev.maxApAfter + (ev.apGain > 0 ? '／即AP+' + ev.apGain : '') + '）'); break;
      case 'pcReplaced': L.push('♻ ' + ev.oldName + ' を廃棄 → ' + ev.newName + '（最大AP ' + ev.maxApAfter + (ev.apGain > 0 ? '／即AP+' + ev.apGain : '') + '）'); break;
      case 'pcHijacked':
        L.push('☠ ' + name(ev.defender) + 'の ' + ev.pcName + ' が乗っ取り状態に！（最大AP ' + ev.maxApAfter + '）');
        if (ev.authLeaked) L.push('🔑 認証流出：次の相手サーバー攻撃 +2＆FW貫通');
        if (ev.apLost > 0) L.push('AP −' + ev.apLost);
        break;
      case 'pcCleaned': L.push('✨ ' + ev.pcName + ' を正常に修復（最大AP ' + ev.maxApAfter + '）'); break;
      case 'mailArrived':
        L.push(viewer === ev.player ? '✉ 着信：「' + ev.subject + '」（いつでも確認可能）' : '✉ ' + name(ev.player) + 'にメール着信');
        break;
      case 'mailSent':
        L.push('✉ ' + name(ev.defender) + 'の受信トレイへ偽装メールを送信');
        break;
      case 'mailScanned':
        L.push(viewer === ev.player ? ev.trueSummary : name(ev.player) + 'がメールを解析');
        break;
      case 'mailOpened':
        L.push(ev.safe ? '🎁 正規メール「' + ev.subject + '」を開封！' : '💀 危険メール「' + ev.subject + '」を開いてしまった！');
        break;
      case 'mailDeleted':
        L.push(viewer === ev.player ? (ev.wasSafe ? '🗑 削除完了（正規メールでした）' : '🗑 危険なメールを被害ゼロで破棄！') : '🗑 メールを削除');
        break;
      case 'apChange':
        L.push(name(ev.player) + ' AP ' + ev.before + ' → ' + ev.after + (ev.delta >= 0 ? '（+' + ev.delta + '）' : '（−' + Math.abs(ev.delta) + '）'));
        break;
      case 'intelGained':
        if (ev.cause === 'social_eng' && viewer === ev.targetPlayer) {
          L.push('⚠ あなたの手札『' + card(ev.peekHand[0]).name + '』が ' + name(ev.player) + ' に知られました');
        } else {
          L.push(viewer === ev.player ? '🔍 ' + ev.summary : name(ev.player) + 'が情報を取得');
        }
        break;
      case 'access': L.push('📦 山札へアクセス（AP ' + ev.apBefore + '→' + ev.apAfter + '）'); break;
      case 'centralAccess': L.push('🏢 【' + ev.roomName + '】' + ev.label + '（AP ' + ev.apBefore + '→' + ev.apAfter + '）'); break;
      case 'honeypotTriggered':
        L.push('🍯 ' + name(ev.intruder) + 'の【' + ev.roomName + '】アクセスを検知！（AP −' + ev.apLost + '）');
        break;
      case 'infoCardGained': L.push('🗂 データベースから『情報カード』を取得'); break;
      case 'infoSaved': L.push('💾 ' + ev.label + ' をDBへ保存（' + ev.savedCount + '/' + SBC.Config.MAX_SAVED_INFO + '）'); break;
      case 'centralBlocked': L.push('🛡 ' + name(ev.defender) + 'の中央防御が「' + ev.actionLabel + '」を遮断！'); break;
      case 'cardExchanged':
        L.push(viewer === ev.player ? '🔄 『' + card(ev.returnedCardId).name + '』→『' + card(ev.drawnCardId).name + '』' : '🔄 カードを1枚交換');
        break;
      case 'analysisComplete':
        L.push('🎯 弱点特定（次攻撃+2＆FW貫通）' + (ev.scannedCount > 0 ? '／メール' + ev.scannedCount + '通スキャン' : ''));
        if (viewer === ev.player) L.push('🔍 ' + ev.summary);
        break;
      case 'logsInvestigated':
        L.push(viewer === ev.player ? '📜 ' + ev.summary : '過去ログを調査');
        break;
      case 'tracesAnalyzed':
        L.push('🔎 FW +1（計−' + ev.shieldAfter + '）' + (ev.savedToDb ? '／DB保存済' : ''));
        if (viewer === ev.player) L.push(ev.summary);
        break;
      case 'honeypotPlaced': L.push('🍯 ハニーポットを設置（設置数：' + ev.count + '/' + SBC.Config.MAX_HONEYPOTS + '）'); break;
      case 'cardDiscardedFromField':
        L.push('📤 ' + name(ev.player) + 'の設置カード『' + card(ev.cardId).name + '』が効果を終え、使用済み置き場へ移動しました。');
        break;
      case 'intrusionDetected':
        L.push(viewer === ev.player ? '📡 ' + ev.summary : '不正アクセス検知を実行');
        break;
      case 'centralFortified': L.push('🏰 中央防御 Lv.' + ev.defenseLevel + ' ／ 自FW +1（計−' + ev.shieldAfter + '）'); break;
      case 'draw':
        L.push(viewer === ev.player ? '🃏 『' + card(ev.cardId).name + '』を取得（残り山札 ' + ev.snap.deck + '）' : '🃏 カードを1枚取得');
        break;
      case 'turnChange':
        if (viewer === null || viewer === undefined || viewer === ev.to) {
          L.push(name(ev.to) + 'のターン開始（AP ' + ev.ap + '/' + ev.maxAp + (ev.overloadUsed > 0 ? '・過負荷−' + ev.overloadUsed : '') + '）');
        } else {
          L.push(name(ev.to) + 'のターン（行動は非公開）');
        }
        break;
      case 'gameOver':
        L.push(ev.winner === 'draw' ? '引き分け（攻撃手段なし）' : '🏆 ' + name(ev.winner) + ' の勝利！');
        break;
    }
    return L;
  }

  function actor(ev) {
    switch (ev.type) {
      case 'turnChange': case 'gameOver': case 'mailArrived': return null;
      case 'honeypotTriggered': return ev.owner;
      case 'centralBlocked': return ev.defender;
      case 'attackDeclared': case 'mailSent': case 'overloadApplied': return ev.attacker;
      case 'pcHijacked': return ev.attacker !== null && ev.attacker !== undefined ? ev.attacker : null;
      case 'hpChange':
        if (ev.cause === 'scam_malware' || ev.cause === 'phishing') return null;
        return other(ev.player);
    }
    return ev.player;
  }

  // コンパクトな1行ログオブジェクトを返す（フィルタ・視認性改善用）
  // 戻り値: { cat: 'battle'|'central'|'mail'|'system', icon, tone, text, who } または null
  function logEntry(ev, viewer) {
    if (isHidden(ev, viewer)) return null;
    var who = actor(ev);
    var d;
    switch (ev.type) {
      case 'cardUsed':
        d = card(ev.cardId);
        // 攻撃・回復・PC操作・ハニーポットなど後続イベントで要点が出るものは省略して重複ログを減らす
        if (d.effect.kind === 'attack' || d.effect.kind === 'heal' || d.effect.kind === 'summon_pc' ||
            d.effect.kind === 'honeypot' || d.effect.kind === 'send_mail' || d.effect.kind === 'draw' ||
            d.effect.kind === 'card_search' || d.effect.kind === 'mail_scan' || d.effect.kind === 'store_intel') {
          return null;
        }
        return { cat: 'battle', icon: '🃏', tone: 'info', who: who, text: d.name + '（AP' + d.ap + '）' };
      case 'attackDeclared':
        return {
          cat: 'battle', icon: ev.targetType === 'pc' ? '💻' : '⚔', tone: 'dmg', who: who,
          text: ev.targetType === 'pc'
            ? attackName(ev.attackKind) + '：' + name(ev.defender) + 'の' + ev.pcName + 'へ侵入攻撃'
            : attackName(ev.attackKind) + '：' + name(ev.defender) + 'サーバーへ' + ev.damage + '攻撃' + (ev.bypassFirewall ? '(貫通)' : '')
        };
      case 'shieldUp': return { cat: 'battle', icon: '🛡', tone: 'def', who: who, text: 'FW展開（−' + ev.amount + '）' };
      case 'wafUp': return { cat: 'battle', icon: '🧱', tone: 'def', who: who, text: 'WAF展開（SQLi完全防御）' };
      case 'edrBlock': return { cat: 'battle', icon: '🛡', tone: 'def', who: who, text: 'EDRで' + ev.pcName + 'を防御' };
      case 'counter': return { cat: 'battle', icon: '⛨', tone: 'def', who: who, text: '反撃プログラムで防御' };
      case 'pass': return null; // ログを簡潔に保つため「防御なし」単体は省く
      case 'hpChange':
        if (ev.amount === 0) {
          return { cat: 'battle', icon: '🛡', tone: 'def', who: ev.player, text: ev.wafBlocked ? 'WAFで完全防御（0）' : '防御成功（0ダメージ）' };
        }
        return {
          cat: 'battle', icon: ev.cause === 'counter' ? '⛨' : '💥', tone: 'dmg', who: who,
          text: name(ev.player) + ' HP ' + Math.max(0, ev.before) + '→' + Math.max(0, ev.after) + '（−' + ev.amount + '）'
        };
      case 'heal':
        return { cat: 'battle', icon: '💙', tone: 'heal', who: who, text: '回復 HP ' + ev.hpBefore + '→' + ev.hpAfter + '（+' + ev.amount + '）' };
      case 'overloadApplied':
        return { cat: 'battle', icon: '⚡', tone: 'warn', who: who, text: name(ev.defender) + 'に過負荷（次AP−' + ev.amount + '）' };
      case 'pcSummoned':
        return { cat: 'battle', icon: '💻', tone: 'heal', who: who, text: ev.pcName + '召喚（最大AP ' + ev.maxApAfter + '）' };
      case 'pcReplaced':
        return { cat: 'battle', icon: '♻', tone: 'heal', who: who, text: ev.oldName + '廃棄→' + ev.newName };
      case 'pcHijacked':
        return { cat: 'battle', icon: '☠', tone: 'dmg', who: who, text: name(ev.defender) + 'の' + ev.pcName + 'が乗っ取り' };
      case 'pcCleaned':
        return { cat: 'battle', icon: '✨', tone: 'def', who: who, text: 'EDRで' + ev.pcName + 'を修復' };
      case 'mailArrived':
        return { cat: 'mail', icon: '✉', tone: 'mail', who: null, text: name(ev.player) + 'にメール着信' };
      case 'mailSent':
        return { cat: 'mail', icon: '🎣', tone: 'mail', who: who, text: name(ev.defender) + 'へ偽装メール送信' };
      case 'mailScanned':
        return { cat: 'mail', icon: '🔍', tone: 'mail', who: who, text: viewer === ev.player ? '解析：' + (ev.safe ? '安全(正規)' : '危険(罠)') : 'メール解析' };
      case 'mailOpened':
        return { cat: 'mail', icon: ev.safe ? '🎁' : '💀', tone: ev.safe ? 'heal' : 'dmg', who: who, text: 'メール開封（' + (ev.safe ? '正規' : '危険！') + '）' };
      case 'mailDeleted':
        return { cat: 'mail', icon: '🗑', tone: 'info', who: who, text: 'メール削除' };
      case 'apChange':
        return { cat: 'mail', icon: '⚡', tone: ev.delta > 0 ? 'heal' : 'dmg', who: who, text: 'AP ' + ev.before + '→' + ev.after };
      case 'intelGained':
        if (ev.cause === 'social_eng' && viewer === ev.targetPlayer) {
          return { cat: 'mail', icon: '⚠', tone: 'dmg', who: null, text: name(viewer) + 'の手札『' + card(ev.peekHand[0]).name + '』が漏洩' };
        }
        return { cat: 'central', icon: '🔍', tone: 'info', who: who, text: viewer === ev.player ? ev.summary : '情報を取得' };
      case 'centralAccess': return null; // 後続の結果イベント1行に集約
      case 'honeypotTriggered':
        return { cat: 'central', icon: '🍯', tone: 'warn', who: ev.owner, text: name(ev.intruder) + 'の【' + ev.roomName + '】を検知(AP−' + ev.apLost + ')' };
      case 'infoCardGained':
        return { cat: 'central', icon: '🗂', tone: 'info', who: who, text: 'DBから情報カード取得' };
      case 'infoSaved':
        return { cat: 'central', icon: '💾', tone: 'info', who: who, text: 'DB保存：' + ev.label };
      case 'centralBlocked':
        return { cat: 'central', icon: '🛡', tone: 'def', who: ev.defender, text: '中央防御で調査を遮断' };
      case 'cardExchanged':
        return { cat: 'central', icon: '🔄', tone: 'info', who: who, text: viewer === ev.player ? '交換：' + card(ev.returnedCardId).name + '→' + card(ev.drawnCardId).name : 'カード交換' };
      case 'analysisComplete':
        return { cat: 'central', icon: '🔬', tone: 'heal', who: who, text: '分析完了（次攻撃+2＆FW貫通）' };
      case 'logsInvestigated':
        return { cat: 'central', icon: '📜', tone: 'info', who: who, text: viewer === ev.player ? '過去ログ：' + ev.summary : '過去ログ調査' };
      case 'tracesAnalyzed':
        return { cat: 'central', icon: '🔎', tone: 'def', who: who, text: '痕跡解析（FW+1）' };
      case 'honeypotPlaced':
        return { cat: 'central', icon: '🍯', tone: 'def', who: who, text: 'ハニーポット設置（AP3）' };
      case 'cardDiscardedFromField':
        return { cat: 'battle', icon: '📤', tone: 'info', who: who, text: card(ev.cardId).name + ' → 使用済みへ' };
      case 'intrusionDetected':
        return { cat: 'central', icon: '📡', tone: 'def', who: who, text: viewer === ev.player ? '検知：' + ev.summary : '不正アクセス検知' };
      case 'centralFortified':
        return { cat: 'central', icon: '🏰', tone: 'def', who: who, text: '中央防御Lv.' + ev.defenseLevel + '（FW+1）' };
      case 'draw':
        return { cat: 'central', icon: '🃏', tone: 'info', who: who, text: viewer === ev.player ? (ev.searchType ? '検索取得：' : '取得：') + card(ev.cardId).name : 'カード1枚取得' };
      case 'turnChange':
        return { cat: 'system', icon: '▸', tone: 'turn', who: null, text: 'T' + ev.turnNumber + ' ' + name(ev.to) + 'のターン' };
      case 'gameOver':
        return { cat: 'system', icon: '🏆', tone: 'warn', who: null, text: ev.winner === 'draw' ? '引き分け' : name(ev.winner) + 'の勝利！' };
    }
    return null;
  }

  // 互換API：文字列配列で返す
  function logLines(ev, viewer) {
    var entry = logEntry(ev, viewer);
    return entry ? [entry.icon + ' ' + entry.text] : [];
  }

  return {
    name: name, setNames: setNames, isHidden: isHidden,
    title: title, lines: lines, actor: actor, logEntry: logEntry, logLines: logLines, targetText: targetText,
    attackName: attackName, attackHint: attackHint
  };
})();
