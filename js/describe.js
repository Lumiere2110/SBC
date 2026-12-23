// =============================================================
// describe.js — イベントの説明文（画面に出す文章）をつくる
// game.js が出したイベント（データ）を、人が読める文章に直すだけ。
// ゲームの状態は変えない。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Describe = (function () {
  var names = ['プレイヤー1', 'プレイヤー2'];
  function setNames(list) { names = list.slice(); }
  function name(i) { return names[i]; }
  function card(id) { return SBC.CARDS[id]; }
  function other(i) { return (i + 1) % SBC.Config.PLAYER_COUNT; }

  // 使用対象の文章（ドラッグ先や選択対象があれば具体的に反映）
  function targetText(cardId, user, target) {
    var def = card(cardId);
    var kind = def.effect.kind;
    if (kind === 'attack') {
      if (target && target.targetType === 'pc') {
        var label = target.pcName || ('PC-' + ((target.pcIndex || 0) + 1));
        return name(other(user)) + '（相手）の ' + label;
      }
      if (target && target.targetType === 'server') {
        return name(other(user)) + '（相手）の個人サーバー';
      }
      return def.effect.pcAttack
        ? name(other(user)) + '（相手）の個人サーバー または PC'
        : name(other(user)) + '（相手）の個人サーバー';
    }
    if (kind === 'send_mail') return name(other(user)) + '（相手）の受信トレイ';
    if (kind === 'shield' || kind === 'waf' || kind === 'heal') return name(user) + '（自分）の個人サーバー';
    if (kind === 'edr') {
      if (target && target.pcName) return name(user) + '（自分）の ' + target.pcName;
      return name(user) + '（自分）のPC';
    }
    if (kind === 'summon_pc') {
      if (target && target.mode === 'replace') {
        return name(user) + 'の ' + (target.pcName || '乗っ取りPC') + ' を廃棄して新品PCに入替';
      }
      if (target && target.mode === 'add') return name(user) + 'のPC増設スロット（新しいPCを召喚）';
      return def.target;
    }
    if (kind === 'mail_scan') {
      if (target && target.subject) return '受信メール「' + target.subject + '」';
      return name(user) + 'の受信トレイ（未解析メール）';
    }
    if (kind === 'counter') return name(other(user)) + 'の攻撃（防いだあと' + name(other(user)) + 'の個人サーバーへ1ダメージ）';
    return def.target;
  }

  // viewer の視点から見て、相手の非公開行動（見せてはいけない行動）かどうか
  function isHidden(ev, viewer) {
    if (viewer === null || viewer === undefined) return false;
    var opp = other(viewer);
    switch (ev.type) {
      case 'cardUsed':
        // 相手のターン中のカード使用は非公開（自分の攻撃への防御反応だけは結果として見える）
        return ev.player === opp && !ev.response;
      case 'shieldUp':
      case 'wafUp':
        // 相手が自分のターンに張ったFW/WAFは非公開（攻撃して初めて分かる）
        return ev.player === opp && !ev.response;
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
      case 'mailSent':
        // 相手が送ったフィッシング／ソーシャルエンジニアリングは非公開
        return ev.attacker === opp;
      case 'intelGained':
        return ev.player === opp;
      case 'pcHijacked':
        // 相手が自分で詐欺メールを開いてPCが乗っ取られた場合は相手側の出来事として非公開
        return ev.defender === opp && (ev.attackKind === 'scam_malware' || ev.attackKind === 'phishing');
      case 'hpChange':
        return ev.player === opp && (ev.cause === 'scam_malware' || ev.cause === 'phishing');
    }
    return false;
  }

  // ステージに出す見出し
  function title(ev, viewer) {
    if (isHidden(ev, viewer)) return '相手の行動（非公開）';
    switch (ev.type) {
      case 'cardUsed': return ev.response ? 'カード使用（相手の攻撃に対して）' : 'カード使用';
      case 'attackDeclared': return ev.targetType === 'pc' ? 'PCへの攻撃対象' : 'サーバーへの攻撃対象';
      case 'shieldUp': return 'ファイアウォール展開';
      case 'wafUp': return 'WAF展開';
      case 'edrBlock': return 'EDR防御';
      case 'heal': return 'バックアップ復元';
      case 'counter': return '反撃';
      case 'pass': return '防御しない';
      case 'damageCalc': return 'ダメージ計算';
      case 'hpChange': return 'HPの変化';
      case 'overloadApplied': return 'DDoS過負荷';
      case 'pcSummoned': return 'PC召喚（増設）';
      case 'pcReplaced': return 'PC入替（古いPC廃棄）';
      case 'pcHijacked': return 'PC乗っ取り';
      case 'pcCleaned': return 'PC修復（EDR駆除）';
      case 'mailArrived': return 'メール受信';
      case 'mailSent': return '偽装メール送信';
      case 'mailScanned': return 'メール解析結果';
      case 'mailOpened': return 'メールを開封';
      case 'mailDeleted': return 'メールを削除';
      case 'apChange': return 'APの変化';
      case 'intelGained': return '有力な情報を取得';
      case 'access': return '中央サーバーにアクセス';
      case 'centralAccess': return 'CENTRAL SERVER：' + ev.roomName;
      case 'honeypotTriggered': return '⚠ ハニーポット検知！';
      case 'infoCardGained': return '情報カードを取得';
      case 'infoSaved': return '特殊情報をDBに保存';
      case 'centralBlocked': return '中央サーバー防御が作動';
      case 'cardExchanged': return 'カード保管庫：カード交換';
      case 'analysisComplete': return '情報分析が完了';
      case 'logsInvestigated': return '過去ログ調査の結果';
      case 'tracesAnalyzed': return '攻撃の痕跡を解析';
      case 'honeypotPlaced': return 'ハニーポットを設置';
      case 'intrusionDetected': return '不正アクセス検知の結果';
      case 'centralFortified': return '中央サーバー防御を強化';
      case 'draw': return ev.searchType ? '特定カードを検索取得' : 'カード取得';
      case 'turnChange': return 'ターン交代';
      case 'gameOver': return '決着';
    }
    return ev.type;
  }

  // ステージに出す説明（複数行）
  function lines(ev, viewer) {
    if (isHidden(ev, viewer)) {
      return [
        name(other(viewer)) + 'が何らかの行動を行いました。',
        '（ルールにより、自分の視点からは相手の行動内容を見ることができません）'
      ];
    }
    var d, L = [];
    switch (ev.type) {
      case 'cardUsed':
        d = card(ev.cardId);
        L.push(name(ev.player) + 'が『' + d.name + '』を使用しました。');
        L.push('種類：' + SBC.CARD_TYPES[d.type].label + '　消費AP：' + d.ap + (ev.response ? '（前のターンの残りAP ' : '（AP ') + ev.apBefore + ' → ' + ev.apAfter + '）');
        L.push('効果：' + d.text);
        L.push('使用対象：' + targetText(ev.cardId, ev.player, ev.target));
        break;
      case 'attackDeclared':
        if (ev.targetType === 'pc') {
          L.push(name(ev.attacker) + 'が ' + name(ev.defender) + ' の ' + ev.pcName + ' を狙って攻撃します！');
          L.push('成功すると ' + ev.pcName + ' が乗っ取り状態になります（最大AP低下＆サーバー攻撃の踏み台化）。');
          L.push('このあと ' + name(ev.defender) + ' は EDR や 反撃プログラム で防御できます。');
        } else {
          L.push(name(ev.attacker) + 'が ' + name(ev.defender) + ' の個人サーバーを攻撃します。');
          var dmgLine = '攻撃のダメージ：' + ev.damage;
          if (ev.bonusReasons && ev.bonusReasons.length) {
            dmgLine += '（基本 ' + ev.baseDamage + ' ＋ ' + ev.bonusReasons.join('・') + '）';
          }
          if (ev.bypassFirewall) dmgLine += '【通常FW貫通】';
          L.push(dmgLine);
          L.push('このあと ' + name(ev.defender) + ' が、防御・カウンターのカードを1枚まで使えます。');
        }
        break;
      case 'shieldUp':
        if (ev.response) {
          L.push('ファイアウォールが攻撃を受け止めます。');
          L.push('この攻撃のダメージを ' + ev.amount + ' 減らします（FW貫通攻撃には効きません）。');
        } else {
          L.push('ファイアウォールを展開しました。');
          L.push('次に受けるサーバー攻撃のダメージを ' + ev.amount + ' 減らします（待機中の軽減：合計 ' + ev.shieldAfter + '）。');
        }
        break;
      case 'wafUp':
        if (ev.response) {
          L.push('WAF（WebアプリFW）がサーバー前面で通信を検査します！');
          L.push('この攻撃を ' + ev.amount + ' 軽減（SQLインジェクションなら完全ブロック）。');
        } else {
          L.push('WAF（WebアプリFW）を展開しました。');
          L.push('次のサーバー攻撃を ' + ev.amount + ' 軽減し、SQLインジェクションは完全に防ぎます。');
        }
        break;
      case 'edrBlock':
        L.push('EDRが不審な侵入を検知し、' + name(ev.attacker) + ' の ' + ev.pcName + ' への攻撃を完全に遮断しました！');
        break;
      case 'heal':
        if (ev.amount > 0) L.push(name(ev.player) + 'のサーバーのHPが ' + ev.amount + ' 回復しました。');
        else L.push('HPはすでに最大です。');
        L.push('HP ' + ev.hpBefore + ' → ' + ev.hpAfter);
        if (ev.clearedOverload) L.push('DDoSによる過負荷状態を解除しました。');
        if (ev.clearedAuthLeak) L.push('フィッシングによる認証流出状態をリセットしました。');
        break;
      case 'counter':
        L.push('反撃プログラムが ' + name(ev.attacker) + ' の攻撃を防ぎました。');
        L.push('ダメージ計算のあと、' + name(ev.attacker) + ' に ' + ev.damage + ' ダメージを返します。');
        break;
      case 'pass':
        L.push(name(ev.player) + 'は防御・カウンターを使いませんでした。');
        break;
      case 'damageCalc':
        if (ev.blocked) {
          if (ev.blockedBy === 'edr') L.push(ev.pcName + ' への攻撃 → EDRで検知・遮断 → 被害なし');
          else L.push('攻撃 ' + ev.base + ' → 反撃プログラムで防御 → ダメージ 0');
        } else if (ev.wafBlocked) {
          L.push('SQLインジェクション（' + ev.base + '） → WAFがアプリ層で完全ブロック → ダメージ 0！');
        } else if (ev.targetType === 'pc_overflow') {
          L.push('すでに侵害済みの ' + ev.pcName + ' を経由してサーバーへ波及 → ' + ev.actual + ' ダメージ');
        } else {
          var parts = ['攻撃 ' + ev.base];
          if (ev.fwBypassed) parts.push('通常FWを貫通！');
          if (ev.fwReduced > 0) parts.push('FW −' + ev.fwReduced);
          if (ev.wafReduced > 0) parts.push('WAF −' + ev.wafReduced);
          if (ev.reduced === 0 && !ev.fwBypassed) parts.push('防御なし');
          L.push(parts.join(' ／ ') + ' ＝ ' + ev.actual + ' ダメージ');
        }
        break;
      case 'hpChange':
        if (ev.cause === 'counter') {
          L.push('反撃プログラムの効果で、' + name(ev.player) + ' のサーバーに ' + ev.amount + ' ダメージ。');
        } else if (ev.cause === 'pc_overflow') {
          L.push('乗っ取り済みPCへの追撃がサーバーへ波及し、' + ev.amount + ' ダメージ！');
        } else if (ev.cause === 'scam_malware' || ev.cause === 'phishing') {
          L.push('全PCが乗っ取り中のため、悪性メールの被害がサーバーへ波及（' + ev.amount + ' ダメージ）！');
        } else if (ev.amount === 0) {
          L.push('防御でダメージを0に抑えたため、' + name(ev.player) + ' のサーバーのHPは減りませんでした。');
        } else {
          L.push(name(ev.player) + ' のサーバーに ' + ev.amount + ' ダメージを与えました。');
        }
        L.push('HP ' + Math.max(0, ev.before) + ' → ' + Math.max(0, ev.after));
        if (ev.after <= 0) L.push(name(ev.player) + ' のサーバーが停止しました！');
        break;
      case 'overloadApplied':
        L.push('DDoS攻撃の過負荷により、' + name(ev.defender) + ' は次のターン開始時の回復APが −' + ev.amount + ' されます（合計過負荷：−' + ev.totalOverload + '）。');
        break;
      case 'pcSummoned':
        L.push(name(ev.player) + 'が新しい端末『' + ev.pcName + '』を召喚（増設）しました！');
        L.push('現在のPC台数：' + ev.pcCount + ' 台 ／ 最大APが ' + ev.maxApAfter + ' になりました。');
        if (ev.apGain > 0) L.push('さらに即座に AP +' + ev.apGain + ' されました。');
        break;
      case 'pcReplaced':
        L.push(name(ev.player) + 'が乗っ取られていた古い端末『' + ev.oldName + '』を廃棄し、新品の『' + ev.newName + '』に入れ替えました！');
        L.push('乗っ取り状態が解消され、最大APが ' + ev.maxApAfter + ' に回復しました。');
        if (ev.apGain > 0) L.push('さらに即座に AP +' + ev.apGain + ' されました。');
        break;
      case 'pcHijacked':
        if (ev.attackKind === 'phishing') {
          L.push('フィッシングメールの罠にかかり、' + name(ev.defender) + ' の ' + ev.pcName + ' が乗っ取られました！');
          L.push('認証情報も流出：相手からの次のサーバー攻撃が +2＆FW貫通 になります。');
        } else if (ev.attackKind === 'scam_malware') {
          L.push('詐欺メールの添付マルウェアにより、' + name(ev.defender) + ' の ' + ev.pcName + ' が乗っ取られました！');
        } else {
          L.push(name(ev.attacker) + ' の攻撃により、' + name(ev.defender) + ' の ' + ev.pcName + ' が乗っ取り状態になりました！');
        }
        L.push(name(ev.defender) + ' の最大APが ' + ev.maxApAfter + ' に低下（乗っ取りPCはEDR修復またはPC入替で対処可能）。');
        if (ev.apLost > 0) L.push('さらに現在のAPを ' + ev.apLost + ' 失いました。');
        break;
      case 'pcCleaned':
        L.push('EDRによる駆除が完了し、' + name(ev.player) + ' の ' + ev.pcName + ' が正常に戻りました！');
        L.push('最大APが ' + ev.maxApAfter + ' に回復しました。');
        break;
      case 'mailArrived':
        if (viewer === ev.player) {
          L.push(name(ev.player) + 'の受信トレイにランダムメールが届きました。');
          L.push('件名：' + ev.subject);
          L.push('受信トレイから確認できます（開いて受け入れる／削除する／『メール解析』で中身を調べる）。');
        } else {
          L.push(name(ev.player) + 'の受信トレイに新しいメールが1通届きました。');
        }
        break;
      case 'mailSent':
        if (viewer === ev.attacker) {
          L.push(name(ev.attacker) + 'が ' + name(ev.defender) + ' の受信トレイに偽装メールを送り込みました！');
          L.push('送信した件名：' + ev.subject);
          L.push('相手が気づかずに開けば罠が発動します。');
        } else {
          L.push(name(ev.attacker) + 'が ' + name(ev.defender) + ' へ偽装メールを送信しました。');
          L.push(name(ev.defender) + 'の受信トレイにメールが1通追加されました（『メール解析』で危険を見抜けます）。');
        }
        break;
      case 'mailScanned':
        L.push(name(ev.player) + 'が受信メールを『メール解析』で安全に検査しました。');
        if (viewer === ev.player) {
          L.push('対象件名：' + ev.subject);
          L.push(ev.trueSummary);
        } else {
          L.push('解析結果は ' + name(ev.player) + ' にだけ表示されています。');
        }
        break;
      case 'mailOpened':
        L.push(name(ev.player) + 'がメール「' + ev.subject + '」を受け入れて開きました。');
        if (ev.safe) L.push('これは正規メールでした！報酬を獲得します。');
        else if (ev.kind === 'phishing') L.push('⚠ 相手のフィッシング攻撃メールでした！罠が発動します！');
        else if (ev.kind === 'social_eng') L.push('⚠ 相手のソーシャルエンジニアリングメールでした！罠が発動します！');
        else L.push('⚠ 詐欺・悪性メールでした！ペナルティが発生します！');
        break;
      case 'mailDeleted':
        L.push(name(ev.player) + 'が受信メールを破棄（削除）しました。');
        if (viewer === ev.player) {
          L.push('件名：' + ev.subject);
          L.push(ev.wasSafe ? '（実は正規メールでしたが、安全を優先して破棄しました）' : '（危険なメールを被害ゼロで回避しました！）');
        }
        break;
      case 'apChange':
        if (ev.delta > 0) {
          L.push(name(ev.player) + 'のAPが +' + ev.delta + ' 回復しました（AP ' + ev.before + ' → ' + ev.after + '）。');
        } else {
          L.push(name(ev.player) + 'は被害を受けてAPを ' + Math.abs(ev.delta) + ' 失いました（AP ' + ev.before + ' → ' + ev.after + '）。');
        }
        break;
      case 'intelGained':
        if (ev.cause === 'social_eng') {
          L.push('ソーシャルエンジニアリングにより、' + name(ev.targetPlayer) + ' の手札情報が ' + name(ev.player) + ' に漏洩しました！');
        } else if (ev.cause === 'sql_injection') {
          L.push('SQLインジェクションにより、' + name(ev.player) + ' が山札の情報を覗き見ました！');
        } else {
          L.push(name(ev.player) + 'がメールから有力な情報を取得しました！');
        }
        if (viewer === ev.player) L.push('取得情報：' + ev.summary);
        else L.push('（※具体的な情報は ' + name(ev.player) + ' にだけ見えています）');
        break;
      case 'access':
        L.push(name(ev.player) + 'が中央共有サーバーにアクセスしました。');
        L.push('消費AP：' + SBC.Config.ACCESS_COST + '（AP ' + ev.apBefore + ' → ' + ev.apAfter + '）');
        L.push('効果：山札からカードを1枚取得します。');
        break;
      case 'centralAccess':
        L.push(name(ev.player) + 'が CENTRAL SERVER の【' + ev.roomName + '】で「' + ev.label + '」を実行しました。');
        L.push('消費AP：' + (ev.apBefore - ev.apAfter) + '（AP ' + ev.apBefore + ' → ' + ev.apAfter + '）');
        break;
      case 'honeypotTriggered':
        L.push('⚠ ' + name(ev.owner) + 'が設置していたハニーポットが作動しました！');
        L.push(name(ev.intruder) + 'の【' + ev.roomName + '】での「' + ev.actionLabel + '」アクセスを検知！');
        if (ev.apLost > 0) L.push('監視トラップにより ' + name(ev.intruder) + ' のAPが −' + ev.apLost + ' されました。');
        break;
      case 'infoCardGained':
        L.push(name(ev.player) + 'がデータベースから『情報カード』を1枚取得しました。');
        L.push('手札からDBへ保存したり、情報分析室（AP2）で分析して強力な弱点特定に使えます。');
        break;
      case 'infoSaved':
        L.push(name(ev.player) + 'がデータベースへ『' + ev.label + '』を保存しました（保存数：' + ev.savedCount + ' / ' + SBC.Config.MAX_SAVED_INFO + '）。');
        L.push('情報分析室（AP2）で分析すると、相手の防御暴露＋次の攻撃+2＆FW貫通を得られます。');
        break;
      case 'centralBlocked':
        L.push(name(ev.defender) + 'の中央サーバー防御強化が作動し、' + name(ev.player) + 'の「' + ev.actionLabel + '」をブロックしました！');
        L.push('残り中央防御レベル：' + ev.defenseLeft);
        break;
      case 'cardExchanged':
        if (viewer === ev.player) {
          L.push('不要な『' + card(ev.returnedCardId).name + '』を保管庫へ戻し、新しく『' + card(ev.drawnCardId).name + '』を引き直しました。');
        } else {
          L.push(name(ev.player) + 'がカード保管庫で手札1枚を交換しました。');
        }
        break;
      case 'analysisComplete':
        L.push(name(ev.player) + 'が『' + ev.consumedLabel + '』を情報分析室で詳細に分析しました！');
        L.push('次のサーバー攻撃が +2ダメージ＆通常FW貫通 になります！');
        if (ev.scannedCount > 0) L.push('さらに受信トレイの未解析メール ' + ev.scannedCount + ' 通をすべて自動スキャンしました。');
        if (viewer === ev.player) L.push('分析結果：' + ev.summary);
        break;
      case 'logsInvestigated':
        L.push(name(ev.player) + 'が情報分析室で ' + name(ev.targetPlayer) + ' の過去の行動ログを調査しました。');
        if (viewer === ev.player) {
          if (ev.entries && ev.entries.length) {
            ev.entries.forEach(function (entry, k) { L.push('ログ' + (k + 1) + '：' + entry); });
          } else {
            L.push('相手の行動ログはまだ記録されていません。');
          }
        }
        break;
      case 'tracesAnalyzed':
        L.push(name(ev.player) + 'が情報分析室でネットワーク上の攻撃痕跡を解析しました。');
        L.push('事前対策として自分のネットワークFWが +1 強化されました（合計 −' + ev.shieldAfter + '）。');
        if (ev.savedToDb) L.push('解析した痕跡をデータベースへ特殊情報として保存しました。');
        if (viewer === ev.player) L.push('痕跡：' + ev.summary);
        break;
      case 'honeypotPlaced':
        L.push(name(ev.player) + 'がセキュリティ管理室から CENTRAL SERVER にハニーポットを設置しました（設置数：' + ev.count + '）。');
        L.push('相手がCENTRAL SERVERの施設にアクセスすると自動検知し、通知＋AP−1のペナルティを与えます。');
        break;
      case 'intrusionDetected':
        L.push(name(ev.player) + 'がセキュリティ管理室で不正アクセス検知スキャンを実行しました。');
        if (ev.disarmed > 0) L.push('相手が仕掛けていたハニーポット ' + ev.disarmed + ' 個を発見し無力化しました！');
        else L.push('相手のハニーポットは設置されていませんでした。');
        if (viewer === ev.player) L.push(ev.summary);
        break;
      case 'centralFortified':
        L.push(name(ev.player) + 'がセキュリティ管理室で CENTRAL SERVER の防御を強化しました（防御Lv.' + ev.defenseLevel + '）。');
        L.push('相手からのDB調査・過去ログ調査を1回ブロックでき、自ネットワークFWも +1（合計 −' + ev.shieldAfter + '）されました。');
        break;
      case 'draw':
        if (viewer === ev.player) {
          var prefix = ev.searchType ? 'カード保管庫で【' + SBC.CARD_TYPES[ev.searchType].label + '】を検索し、' : '中央サーバーから';
          L.push(prefix + '『' + card(ev.cardId).name + '』を取得して手札に加えました。');
        } else {
          L.push(name(ev.player) + 'が中央サーバーからカードを1枚取得しました（中身は本人にしか見えません）。');
        }
        L.push('山札の残り：' + ev.snap.deck + ' 枚');
        break;
      case 'turnChange':
        L.push(name(ev.from) + 'のターンが終わりました。');
        if (viewer === null || viewer === undefined || viewer === ev.from) {
          L.push(name(ev.from) + 'の残りAP ' + ev.snap.players[ev.from].ap + ' は、相手のターン中の防御・カウンターに使えます。');
        }
        if (viewer === null || viewer === undefined || viewer === ev.to) {
          var turnLine = 'ターン ' + ev.turnNumber + '：' + name(ev.to) + 'のターン。APが ' + ev.ap + ' / ' + ev.maxAp + ' になります。';
          if (ev.overloadUsed > 0) turnLine += '（DDoS過負荷により −' + ev.overloadUsed + '）';
          L.push(turnLine);
        } else {
          L.push('ターン ' + ev.turnNumber + '：' + name(ev.to) + 'のターンに移ります（相手の行動は非公開です）。');
        }
        break;
      case 'gameOver':
        if (ev.winner === 'draw') L.push('山札がなくなり、どちらもサーバーへ攻撃する手段がないため引き分けです。');
        else L.push(name(ev.winner) + 'の勝利！ ' + name(other(ev.winner)) + 'のサーバーが停止しました。');
        break;
    }
    return L;
  }

  function actor(ev) {
    switch (ev.type) {
      case 'turnChange': case 'gameOver': case 'mailArrived': return null;
      case 'honeypotTriggered': return ev.owner;
      case 'centralBlocked': return ev.defender;
      case 'attackDeclared': case 'damageCalc': case 'mailSent': case 'overloadApplied': return ev.attacker;
      case 'pcHijacked': return ev.attacker !== null && ev.attacker !== undefined ? ev.attacker : null;
      case 'hpChange':
        if (ev.cause === 'scam_malware' || ev.cause === 'phishing') return null;
        return other(ev.player);
    }
    return ev.player;
  }

  function logLines(ev, viewer) {
    if (isHidden(ev, viewer)) return [];
    var d;
    switch (ev.type) {
      case 'cardUsed':
        d = card(ev.cardId);
        return [d.name + 'を使用しました。' + (ev.response ? '（相手の攻撃に対して）' : ''), '消費AP：' + d.ap + (ev.response ? '（前のターンの残りAPから）' : '')];
      case 'attackDeclared':
        if (ev.targetType === 'pc') return [name(ev.defender) + 'の ' + ev.pcName + ' を攻撃します。'];
        return [name(ev.defender) + 'のサーバーを攻撃します（' + ev.damage + 'ダメージ' + (ev.bypassFirewall ? '・FW貫通' : '') + '）。'];
      case 'shieldUp': return [ev.response ? 'FWでこの攻撃を' + ev.amount + '軽減します。' : 'FWで次のサーバー攻撃を' + ev.amount + '軽減します。'];
      case 'wafUp': return [ev.response ? 'WAFを展開しました（SQLiは完全防御）。' : 'WAFを待機させました（SQLi完全防御／攻撃−' + ev.amount + '）。'];
      case 'edrBlock': return ['EDRで ' + ev.pcName + ' への攻撃を防ぎました。'];
      case 'heal': return ['バックアップでHPを' + ev.amount + '回復しました（HP ' + ev.hpBefore + '→' + ev.hpAfter + '）。'];
      case 'counter': return ['反撃プログラムで攻撃を防ぎました。'];
      case 'pass': return ['防御しませんでした。'];
      case 'damageCalc':
        if (ev.blocked) return [ev.blockedBy === 'edr' ? 'EDRで攻撃を防ぎました。' : '攻撃は防がれました（ダメージ0）。'];
        if (ev.wafBlocked) return ['WAFがSQLインジェクションを完全防御しました（ダメージ0）。'];
        if (ev.fwBypassed) return ['通常FWを貫通しました（' + ev.actual + 'ダメージ）。'];
        if (ev.reduced > 0) return ['防御で' + ev.reduced + '軽減（' + ev.base + '→' + ev.actual + '）。'];
        return [];
      case 'hpChange':
        if (ev.amount === 0 && ev.cause !== 'counter') {
          return [name(ev.player) + 'のサーバーへのダメージは0でした（HP ' + Math.max(0, ev.after) + 'のまま）。'];
        }
        return [(ev.cause === 'counter' ? '反撃で' : '') + name(ev.player) + 'のサーバーに' + ev.amount + 'ダメージ（HP ' +
          Math.max(0, ev.before) + '→' + Math.max(0, ev.after) + '）。'];
      case 'overloadApplied': return [name(ev.defender) + 'に過負荷を付与（次ターンAP−' + ev.amount + '）。'];
      case 'pcSummoned': return [ev.pcName + 'を召喚しました（最大AP ' + ev.maxApAfter + '）。'];
      case 'pcReplaced': return [ev.oldName + 'を廃棄し、新品の' + ev.newName + 'に入れ替えました（最大AP ' + ev.maxApAfter + '）。'];
      case 'pcHijacked': return [name(ev.defender) + 'の ' + ev.pcName + ' が乗っ取られました（最大AP ' + ev.maxApAfter + '）。'];
      case 'pcCleaned': return ['EDRで ' + ev.pcName + ' を正常に修復しました（最大AP ' + ev.maxApAfter + '）。'];
      case 'mailArrived': return [name(ev.player) + 'の受信トレイにランダムメールが届きました。'];
      case 'mailSent': return [name(ev.defender) + 'の受信トレイに偽装メールを送信しました。'];
      case 'mailScanned': return [viewer === ev.player ? 'メール解析：' + (ev.safe ? '安全（正規）' : '危険（罠／詐欺）') : '受信メールを1通解析しました。'];
      case 'mailOpened': return ['メールを開封しました（' + (ev.safe ? '正規メール' : '危険メール！') + '）。'];
      case 'mailDeleted': return ['受信メールを1通削除しました。'];
      case 'apChange': return [ev.delta > 0 ? 'APが+' + ev.delta + '回復しました（AP ' + ev.after + '）。' : 'APを' + Math.abs(ev.delta) + '失いました（AP ' + ev.after + '）。'];
      case 'intelGained': return [viewer === ev.player ? '情報取得：' + ev.summary : name(ev.player) + 'が情報を取得しました。'];
      case 'access': return ['中央サーバーにアクセスしました。', '消費AP：' + SBC.Config.ACCESS_COST];
      case 'centralAccess': return ['【' + ev.roomName + '】「' + ev.label + '」を実行（AP ' + (ev.apBefore - ev.apAfter) + '消費）。'];
      case 'honeypotTriggered': return ['⚠ ハニーポットが ' + name(ev.intruder) + ' の【' + ev.roomName + '】アクセスを検知！（AP−' + ev.apLost + '）'];
      case 'infoCardGained': return ['データベースから『情報カード』を1枚取得しました。'];
      case 'infoSaved': return ['データベースに『' + ev.label + '』を保存しました。'];
      case 'centralBlocked': return ['中央サーバー防御が ' + name(ev.player) + ' の調査をブロックしました！'];
      case 'cardExchanged':
        return [viewer === ev.player ? '『' + card(ev.returnedCardId).name + '』を戻し『' + card(ev.drawnCardId).name + '』と交換しました。' : 'カードを1枚交換しました。'];
      case 'analysisComplete':
        return [viewer === ev.player ? '情報分析完了：' + ev.summary : '情報分析を完了しました。'];
      case 'logsInvestigated':
        return [viewer === ev.player ? '過去ログ調査：' + ev.summary : '過去ログを調査しました。'];
      case 'tracesAnalyzed':
        return [viewer === ev.player ? '攻撃痕跡解析（FW+1）：' + ev.summary : '攻撃痕跡を解析しました。'];
      case 'honeypotPlaced': return ['CENTRAL SERVERにハニーポットを設置しました（計' + ev.count + '個）。'];
      case 'intrusionDetected':
        return [viewer === ev.player ? '不正アクセス検知：' + ev.summary : '不正アクセス検知を実行しました。'];
      case 'centralFortified': return ['CENTRAL SERVERの防御を強化しました（Lv.' + ev.defenseLevel + '・FW+1）。'];
      case 'draw':
        return [viewer === ev.player ? '『' + card(ev.cardId).name + '』を取得しました。' : 'カードを1枚取得しました。'];
      case 'turnChange':
        if (viewer !== null && viewer !== undefined && viewer !== ev.to) {
          return [name(ev.from) + 'のターン終了 → ターン' + ev.turnNumber + '：' + name(ev.to) + 'のターン'];
        }
        return [name(ev.from) + 'のターン終了 → ターン' + ev.turnNumber + '：' + name(ev.to) + 'のターン（AP ' + ev.ap + '）'];
      case 'gameOver': return lines(ev, viewer);
    }
    return [];
  }

  return { name: name, setNames: setNames, isHidden: isHidden, title: title, lines: lines, actor: actor, logLines: logLines, targetText: targetText };
})();
