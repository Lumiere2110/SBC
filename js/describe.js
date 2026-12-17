// =============================================================
// describe.js — イベントの説明文（画面に出す文章）をつくる
// game.js が出したイベント（データ）を、人が読める文章に直すだけ。
// ゲームの状態は変えない。
//
// viewer … いま画面を見ているプレイヤー（null = 誰の手札も表示していない）
//          取得したカードの名前は、取得した本人が見ているときだけ文章に入れる。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Describe = (function () {
  // プレイヤーの呼び名（CPU戦では「あなた」「CPU」に変える）
  var names = ['プレイヤー1', 'プレイヤー2'];
  function setNames(list) { names = list.slice(); }
  function name(i) { return names[i]; }
  function card(id) { return SBC.CARDS[id]; }
  function other(i) { return (i + 1) % SBC.Config.PLAYER_COUNT; }

  // 使用対象の文章（「相手の個人サーバー」→「プレイヤー2の個人サーバー」のように具体的にする）
  function targetText(cardId, user) {
    var kind = card(cardId).effect.kind;
    if (kind === 'attack') return name(other(user)) + '（相手）の個人サーバー';
    if (kind === 'shield' || kind === 'heal') return name(user) + '（自分）の個人サーバー';
    if (kind === 'counter') return name(other(user)) + 'の攻撃（防いだあと' + name(other(user)) + 'の個人サーバーへ1ダメージ）';
    return card(cardId).target;
  }

  // ステージに出す見出し
  function title(ev) {
    switch (ev.type) {
      case 'cardUsed': return ev.response ? 'カード使用（相手の攻撃に対して）' : 'カード使用';
      case 'attackDeclared': return '攻撃対象';
      case 'shieldUp': return '防御';
      case 'heal': return 'HPの変化（回復）';
      case 'counter': return '反撃';
      case 'pass': return '防御しない';
      case 'damageCalc': return 'ダメージ計算';
      case 'hpChange': return 'HPの変化';
      case 'access': return '中央サーバーにアクセス';
      case 'draw': return 'カード取得';
      case 'turnChange': return 'ターン交代';
      case 'gameOver': return '決着';
    }
    return ev.type;
  }

  // ステージに出す説明（複数行）
  function lines(ev, viewer) {
    var d, L = [];
    switch (ev.type) {
      case 'cardUsed':
        d = card(ev.cardId);
        L.push(name(ev.player) + 'が『' + d.name + '』を使用しました。');
        L.push('種類：' + SBC.CARD_TYPES[d.type].label + '　消費AP：' + d.ap + (ev.response ? '（前のターンの残りAP ' : '（AP ') + ev.apBefore + ' → ' + ev.apAfter + '）');
        L.push('効果：' + d.text);
        L.push('使用対象：' + targetText(ev.cardId, ev.player));
        break;
      case 'attackDeclared':
        L.push(name(ev.attacker) + 'が ' + name(ev.defender) + ' の個人サーバーを攻撃します。');
        L.push('攻撃のダメージ：' + ev.damage);
        L.push('このあと ' + name(ev.defender) + ' が、防御・カウンターのカードを1枚まで使えます。');
        break;
      case 'shieldUp':
        if (ev.response) {
          L.push('ファイアウォールが攻撃を受け止めます。');
          L.push('この攻撃のダメージを ' + ev.amount + ' 減らします。');
        } else {
          L.push('ファイアウォールが起動しました。');
          L.push('次に受ける攻撃のダメージを ' + ev.amount + ' 減らします（待機中の軽減：合計 ' + ev.shieldAfter + '）。');
        }
        break;
      case 'heal':
        if (ev.amount > 0) L.push(name(ev.player) + 'のサーバーのHPが ' + ev.amount + ' 回復しました。');
        else L.push('HPがすでに最大なので、回復しませんでした。');
        L.push('HP ' + ev.hpBefore + ' → ' + ev.hpAfter);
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
          L.push('攻撃 ' + ev.base + ' → 反撃プログラムで防御 → ダメージ 0');
        } else if (ev.reduced > 0) {
          L.push('攻撃 ' + ev.base + ' − ファイアウォール ' + ev.reduced + ' ＝ ' + ev.actual + ' ダメージ');
          L.push('（ファイアウォールの効果はこの攻撃で使い切りました）');
        } else {
          L.push('攻撃 ' + ev.base + ' → 防御なし → ' + ev.actual + ' ダメージ');
        }
        break;
      case 'hpChange':
        if (ev.cause === 'counter') L.push('反撃プログラムの効果で、' + name(ev.player) + ' のサーバーに ' + ev.amount + ' ダメージ。');
        else L.push(name(ev.player) + ' のサーバーに ' + ev.amount + ' ダメージを与えました。');
        L.push('HP ' + Math.max(0, ev.before) + ' → ' + Math.max(0, ev.after));
        if (ev.after <= 0) L.push(name(ev.player) + ' のサーバーが停止しました！');
        break;
      case 'access':
        L.push(name(ev.player) + 'が中央共有サーバーにアクセスしました。');
        L.push('消費AP：' + SBC.Config.ACCESS_COST + '（AP ' + ev.apBefore + ' → ' + ev.apAfter + '）');
        L.push('効果：山札からカードを1枚取得します。');
        break;
      case 'draw':
        if (viewer === ev.player) L.push('中央サーバーから『' + card(ev.cardId).name + '』を取得し、手札に加えました。');
        else L.push(name(ev.player) + 'が中央サーバーからカードを1枚取得しました（中身は本人にしか見えません）。');
        L.push('山札の残り：' + ev.snap.deck + ' 枚');
        break;
      case 'turnChange':
        L.push(name(ev.from) + 'のターンが終わりました。');
        L.push(name(ev.from) + 'の残りAP ' + ev.snap.players[ev.from].ap + ' は、相手のターン中の防御・カウンターに使えます。');
        L.push('ターン ' + ev.turnNumber + '：' + name(ev.to) + 'のターン。APが ' + ev.ap + ' になります。');
        break;
      case 'gameOver':
        if (ev.winner === 'draw') L.push('山札がなくなり、どちらも攻撃カードを持っていないため引き分けです。');
        else L.push(name(ev.winner) + 'の勝利！ ' + name(other(ev.winner)) + 'のサーバーが停止しました。');
        break;
    }
    return L;
  }

  // 戦闘ログのまとまりの見出しにするプレイヤー（null = システム）
  function actor(ev) {
    switch (ev.type) {
      case 'turnChange': case 'gameOver': return null;
      case 'attackDeclared': case 'damageCalc': return ev.attacker;
      // ダメージを与えた側（攻撃なら攻撃側、反撃なら防御側）＝ダメージを受けた人の相手
      case 'hpChange': return other(ev.player);
    }
    return ev.player;
  }

  // 戦闘ログの行
  function logLines(ev, viewer) {
    var d;
    switch (ev.type) {
      case 'cardUsed':
        d = card(ev.cardId);
        return [d.name + 'を使用しました。' + (ev.response ? '（相手の攻撃に対して）' : ''), '消費AP：' + d.ap + (ev.response ? '（前のターンの残りAPから）' : '')];
      case 'attackDeclared': return [name(ev.defender) + 'のサーバーを攻撃します（' + ev.damage + 'ダメージ）。'];
      case 'shieldUp': return [ev.response ? 'この攻撃のダメージを' + ev.amount + '軽減します。' : '次の攻撃ダメージを' + ev.amount + '軽減します。'];
      case 'heal': return ['自分のサーバーのHPを' + ev.amount + '回復しました（HP ' + ev.hpBefore + '→' + ev.hpAfter + '）。'];
      case 'counter': return ['攻撃を防ぎました。'];
      case 'pass': return ['防御しませんでした。'];
      case 'damageCalc':
        if (ev.blocked) return ['攻撃は防がれました（ダメージ0）。'];
        if (ev.reduced > 0) return ['ファイアウォールで' + ev.reduced + '軽減（' + ev.base + '→' + ev.actual + '）。'];
        return [];
      case 'hpChange':
        return [(ev.cause === 'counter' ? '反撃で' : '') + name(ev.player) + 'のサーバーに' + ev.amount + 'ダメージを与えました（HP ' +
          Math.max(0, ev.before) + '→' + Math.max(0, ev.after) + '）。'];
      case 'access': return ['中央サーバーにアクセスしました。', '消費AP：' + SBC.Config.ACCESS_COST];
      case 'draw':
        return [viewer === ev.player ? '『' + card(ev.cardId).name + '』を取得しました。' : 'カードを1枚取得しました。'];
      case 'turnChange': return [name(ev.from) + 'のターン終了 → ターン' + ev.turnNumber + '：' + name(ev.to) + 'のターン'];
      case 'gameOver': return lines(ev, viewer);
    }
    return [];
  }

  return { name: name, setNames: setNames, title: title, lines: lines, actor: actor, logLines: logLines, targetText: targetText };
})();
