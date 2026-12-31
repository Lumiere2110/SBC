// =============================================================
// simulate.js — CPU（SBC.AI）どうしの対戦シミュレーション
// 実行：node tests/simulate.js [試合数=1000] [基準シード=20260101]
// =============================================================
'use strict';

const path = require('path');

// ブラウザと同じ順番で読み込む（tests/logic.test.js と同じ方式）
['config', 'cards', 'field', 'player', 'hp', 'ap', 'deck', 'mail', 'central', 'effects', 'turn', 'victory', 'game', 'ai']
  .forEach((f) => require(path.join(__dirname, '..', 'js', f + '.js')));
const SBC = globalThis.SBC;

// ---------- 引数・設定 ----------
const argGames = parseInt(process.argv[2], 10);
const NUM_GAMES = Number.isFinite(argGames) && argGames > 0 ? argGames : 1000;
const argSeed = parseInt(process.argv[3], 10);
const BASE_SEED = Number.isFinite(argSeed) ? argSeed : 20260101;
const MAX_STEPS = 3000;

// 種を固定できる決定論的擬似乱数（Mulberry32、[0, 1)）
function createRng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mean(arr) {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return sum / arr.length;
}

function median(arr) {
  if (arr.length === 0) return 0;
  const sorted = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function minOf(arr) {
  if (arr.length === 0) return 0;
  let m = arr[0];
  for (let i = 1; i < arr.length; i++) if (arr[i] < m) m = arr[i];
  return m;
}

function maxOf(arr) {
  if (arr.length === 0) return 0;
  let m = arr[0];
  for (let i = 1; i < arr.length; i++) if (arr[i] > m) m = arr[i];
  return m;
}

function pct(num, den) {
  if (den === 0) return '  0.00%';
  return (num / den * 100).toFixed(2).padStart(6, ' ') + '%';
}

// ---------- 集計構造 ----------
const stats = {
  wins: [0, 0],
  draws: 0,
  unfinished: 0,
  turnsAll: [],
  turnsFinished: [],
  deckRemaining: [],
  deckEmptyEnds: 0,

  // カード別：使用回数 / 手札に来た延べプレイヤー試合数 / そのうち勝利した試合数
  cards: {},

  // 施設・メール・アクセス利用回数
  centralByAction: {},
  centralTotal: 0,
  accessServerCount: 0,
  honeypotCardCount: 0,
  cardSearchCount: 0,

  mailOpenedTotal: 0,
  mailOpenedSafe: 0,
  mailOpenedDanger: 0,
  mailScannedTotal: 0,
  mailScannedSafe: 0,
  mailScannedDanger: 0,
  mailScannedByAnalysis: 0,
  mailDeletedTotal: 0,
  mailDeletedSafe: 0,
  mailDeletedDanger: 0,

  // 攻撃と防御の内訳
  attacksTotal: 0,
  attacksServer: 0,
  attacksPc: 0,
  attacksBlockedFull: 0,
  attacksBlockedByCounter: 0,
  attacksBlockedByEdr: 0,
  attacksBlockedByWaf: 0,
  attacksReducedToZero: 0,
  attacksReducedPartial: 0,
  attacksUnblocked: 0,
  attacksUnresolved: 0,

  // CPU 行動失敗（ok:false）
  cpuFailTotal: 0,
  cpuFailReasons: {}
};

SBC.CARD_DEFS.forEach((def) => {
  stats.cards[def.id] = {
    id: def.id,
    name: def.name,
    uses: 0,
    handAppearances: 0,
    handWins: 0
  };
});

Object.keys(SBC.Central.ACTIONS).forEach((actionId) => {
  stats.centralByAction[actionId] = 0;
});

// 1試合分のイベント列を走査して統計に加算する
function tallyGameEvents(g, seenInHand) {
  const events = g.state.events;
  let curAttack = null;

  function finalizeAttack(outcome) {
    if (!curAttack) return;
    if (outcome === 'counter') {
      stats.attacksBlockedFull++;
      stats.attacksBlockedByCounter++;
    } else if (outcome === 'edr') {
      stats.attacksBlockedFull++;
      stats.attacksBlockedByEdr++;
    } else if (outcome === 'waf_block') {
      stats.attacksBlockedFull++;
      stats.attacksBlockedByWaf++;
    } else if (outcome === 'reduced_zero') {
      stats.attacksBlockedFull++;
      stats.attacksReducedToZero++;
    } else if (outcome === 'reduced_partial') {
      stats.attacksReducedPartial++;
    } else if (outcome === 'unblocked') {
      stats.attacksUnblocked++;
    } else {
      stats.attacksUnresolved++;
    }
    curAttack = null;
  }

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    switch (ev.type) {
      case 'cardUsed':
        if (stats.cards[ev.cardId]) stats.cards[ev.cardId].uses++;
        break;

      case 'draw':
        if (ev.player === 0 || ev.player === 1) seenInHand[ev.player].add(ev.cardId);
        if (ev.searchType) stats.cardSearchCount++;
        break;

      case 'infoCardGained':
        if (ev.player === 0 || ev.player === 1) seenInHand[ev.player].add(ev.cardId);
        break;

      case 'cardExchanged':
        if (ev.player === 0 || ev.player === 1) seenInHand[ev.player].add(ev.drawnCardId);
        break;

      case 'access':
        stats.accessServerCount++;
        break;

      case 'centralAccess':
        stats.centralTotal++;
        if (stats.centralByAction[ev.actionId] !== undefined) {
          stats.centralByAction[ev.actionId]++;
        } else {
          stats.centralByAction[ev.actionId] = 1;
        }
        break;

      case 'honeypotPlaced':
        stats.honeypotCardCount++;
        break;

      case 'mailOpened':
        stats.mailOpenedTotal++;
        if (ev.safe) stats.mailOpenedSafe++;
        else stats.mailOpenedDanger++;
        break;

      case 'mailScanned':
        stats.mailScannedTotal++;
        if (ev.safe) stats.mailScannedSafe++;
        else stats.mailScannedDanger++;
        break;

      case 'analysisComplete':
        if (ev.scannedCount > 0) stats.mailScannedByAnalysis += ev.scannedCount;
        break;

      case 'mailDeleted':
        stats.mailDeletedTotal++;
        if (ev.wasSafe) stats.mailDeletedSafe++;
        else stats.mailDeletedDanger++;
        break;

      case 'attackDeclared':
        if (curAttack) finalizeAttack('unresolved');
        stats.attacksTotal++;
        if (ev.targetType === 'pc') stats.attacksPc++;
        else stats.attacksServer++;
        curAttack = { targetType: ev.targetType };
        break;

      case 'counter':
        finalizeAttack('counter');
        break;

      case 'edrBlock':
        finalizeAttack('edr');
        break;

      case 'pcHijacked':
        if (curAttack && ev.attackKind !== 'scam_malware' && ev.attackKind !== 'phishing') {
          finalizeAttack('unblocked');
        }
        break;

      case 'hpChange':
        if (curAttack && ev.cause === 'attack') {
          if (ev.wafBlocked) finalizeAttack('waf_block');
          else if (ev.amount === 0 && ev.reduced > 0) finalizeAttack('reduced_zero');
          else if (ev.reduced > 0) finalizeAttack('reduced_partial');
          else finalizeAttack('unblocked');
        } else if (curAttack && ev.cause === 'pc_overflow') {
          finalizeAttack('unblocked');
        }
        break;
    }
  }

  if (curAttack) finalizeAttack('unresolved');
}

// ---------- シミュレーション実行 ----------
for (let gameIdx = 0; gameIdx < NUM_GAMES; gameIdx++) {
  const seed = (BASE_SEED + gameIdx) >>> 0;
  const rng = createRng(seed);
  const g = new SBC.Game({ rng });

  // 各プレイヤーが試合中に手札へ引いたカードを記録
  const seenInHand = [
    new Set(g.state.players[0].hand),
    new Set(g.state.players[1].hand)
  ];

  for (let step = 0; step < MAX_STEPS && g.state.phase !== 'over'; step++) {
    const me = g.actingPlayerIndex();
    const action = SBC.AI.decide(g, me);
    let res = SBC.AI.perform(g, action);
    if (!res.ok) {
      stats.cpuFailTotal++;
      const reason = res.reason || '(理由なし)';
      stats.cpuFailReasons[reason] = (stats.cpuFailReasons[reason] || 0) + 1;
      // 試合が止まらないようフォールバック（ui.js と同じ処理）
      res = g.state.phase === 'response' ? g.pass() : g.endTurn();
      if (!res.ok) break;
    }
  }

  // 念のため終了時の手札も反映
  g.state.players[0].hand.forEach((id) => seenInHand[0].add(id));
  g.state.players[1].hand.forEach((id) => seenInHand[1].add(id));

  tallyGameEvents(g, seenInHand);

  const s = g.state;
  stats.turnsAll.push(s.turnNumber);
  stats.deckRemaining.push(s.deck.length);
  if (s.deck.length === 0) stats.deckEmptyEnds++;

  if (s.phase !== 'over') {
    stats.unfinished++;
  } else {
    stats.turnsFinished.push(s.turnNumber);
    if (s.winner === 0) stats.wins[0]++;
    else if (s.winner === 1) stats.wins[1]++;
    else stats.draws++;
  }

  // カードごとの「手札に来た試合での勝率」集計（各プレイヤー視点）
  for (let p = 0; p < 2; p++) {
    const won = s.phase === 'over' && s.winner === p;
    seenInHand[p].forEach((cardId) => {
      if (!stats.cards[cardId]) return;
      stats.cards[cardId].handAppearances++;
      if (won) stats.cards[cardId].handWins++;
    });
  }
}

// ---------- 結果出力 ----------
console.log('============================================================');
console.log('SBC CPU対戦シミュレーション結果');
console.log('試合数: ' + NUM_GAMES + ' / 基準シード: ' + BASE_SEED + ' / 1試合操作上限: ' + MAX_STEPS);
console.log('============================================================');

console.log('\n[1] 勝敗結果');
console.log('  先手(P1)勝利 : ' + String(stats.wins[0]).padStart(5) + ' (' + pct(stats.wins[0], NUM_GAMES) + ')');
console.log('  後手(P2)勝利 : ' + String(stats.wins[1]).padStart(5) + ' (' + pct(stats.wins[1], NUM_GAMES) + ')');
console.log('  引き分け     : ' + String(stats.draws).padStart(5) + ' (' + pct(stats.draws, NUM_GAMES) + ')');
console.log('  未決着       : ' + String(stats.unfinished).padStart(5) + ' (' + pct(stats.unfinished, NUM_GAMES) + ')');

console.log('\n[2] ターン数・終了時の山札残り');
console.log('  全試合ターン数     : 平均 ' + mean(stats.turnsAll).toFixed(2) + ' / 中央値 ' + median(stats.turnsAll).toFixed(1) +
  ' (最小 ' + minOf(stats.turnsAll) + ' / 最大 ' + maxOf(stats.turnsAll) + ')');
if (stats.turnsFinished.length > 0 && stats.unfinished > 0) {
  console.log('  決着試合ターン数   : 平均 ' + mean(stats.turnsFinished).toFixed(2) + ' / 中央値 ' + median(stats.turnsFinished).toFixed(1));
}
console.log('  終了時の山札残り   : 平均 ' + mean(stats.deckRemaining).toFixed(2) + '枚 / 中央値 ' + median(stats.deckRemaining).toFixed(1) +
  '枚 (最小 ' + minOf(stats.deckRemaining) + ' / 最大 ' + maxOf(stats.deckRemaining) +
  ' / 山札切れ終了 ' + stats.deckEmptyEnds + '試合 [' + pct(stats.deckEmptyEnds, NUM_GAMES).trim() + '])');

console.log('\n[3] 攻撃が防がれた割合');
const defendedAny = stats.attacksBlockedFull + stats.attacksReducedPartial;
console.log('  総攻撃宣言数       : ' + stats.attacksTotal + ' (サーバー ' + stats.attacksServer + ' / PC ' + stats.attacksPc + ')');
console.log('  完全防御（0被害）  : ' + String(stats.attacksBlockedFull).padStart(5) + ' (' + pct(stats.attacksBlockedFull, stats.attacksTotal) + ')' +
  ' [反撃 ' + stats.attacksBlockedByCounter + ' / EDR ' + stats.attacksBlockedByEdr +
  ' / WAF完全 ' + stats.attacksBlockedByWaf + ' / FW・WAFで0軽減 ' + stats.attacksReducedToZero + ']');
console.log('  一部軽減（被害軽減）: ' + String(stats.attacksReducedPartial).padStart(5) + ' (' + pct(stats.attacksReducedPartial, stats.attacksTotal) + ')');
console.log('  防御・軽減合計     : ' + String(defendedAny).padStart(5) + ' (' + pct(defendedAny, stats.attacksTotal) + ')');
console.log('  素通し（防御なし） : ' + String(stats.attacksUnblocked).padStart(5) + ' (' + pct(stats.attacksUnblocked, stats.attacksTotal) + ')');
if (stats.attacksUnresolved > 0) {
  console.log('  未解決（途中終了） : ' + String(stats.attacksUnresolved).padStart(5) + ' (' + pct(stats.attacksUnresolved, stats.attacksTotal) + ')');
}

console.log('\n[4] 施設・メール・アクセスの利用回数');
console.log('  中央サーバーアクセス(accessServer)     : ' + stats.accessServerCount);
console.log('  CENTRAL SERVER 施設利用合計            : ' + (stats.centralTotal + stats.honeypotCardCount + stats.cardSearchCount) +
  ' (直接施設アクション ' + stats.centralTotal + ' + カード経由 ' + (stats.honeypotCardCount + stats.cardSearchCount) + ')');
Object.keys(SBC.Central.ACTIONS).forEach((actionId) => {
  const act = SBC.Central.ACTIONS[actionId];
  let count = stats.centralByAction[actionId] || 0;
  let note = '';
  if (actionId === 'sec_honeypot') {
    count = stats.honeypotCardCount;
    note = ' (カード使用経由)';
  } else if (actionId === 'vault_search') {
    count = stats.cardSearchCount;
    note = ' (カード使用経由)';
  }
  console.log('    ' + actionId.padEnd(18) + ' [' + act.roomName + ' / ' + act.label + '] : ' + count + note);
});
console.log('  メール開封         : ' + stats.mailOpenedTotal + ' (正規 ' + stats.mailOpenedSafe + ' / 危険 ' + stats.mailOpenedDanger + ')');
console.log('  メール解析         : ' + stats.mailScannedTotal + ' (安全 ' + stats.mailScannedSafe + ' / 危険 ' + stats.mailScannedDanger + ')' +
  (stats.mailScannedByAnalysis > 0 ? ' ※情報分析による自動スキャン別途 ' + stats.mailScannedByAnalysis + '通' : ''));
console.log('  メール削除         : ' + stats.mailDeletedTotal + ' (正規 ' + stats.mailDeletedSafe + ' / 危険 ' + stats.mailDeletedDanger + ')');

console.log('\n[5] カードごとの使用回数・手札に来た試合での勝率');
console.log('  ' + 'cardId'.padEnd(17) + ' | ' + '使用回数'.padStart(6) + ' | ' + '手札出現'.padStart(6) + ' | ' + '勝利数'.padStart(6) + ' | ' + '勝率'.padStart(7) + ' | カード名');
console.log('  ' + '-'.repeat(74));
SBC.CARD_DEFS.forEach((def) => {
  const c = stats.cards[def.id];
  const wr = c.handAppearances > 0 ? (c.handWins / c.handAppearances * 100).toFixed(2).padStart(6, ' ') + '%' : '      -';
  console.log(
    '  ' + c.id.padEnd(17) + ' | ' +
    String(c.uses).padStart(8) + ' | ' +
    String(c.handAppearances).padStart(8) + ' | ' +
    String(c.handWins).padStart(6) + ' | ' +
    wr + ' | ' + c.name
  );
});

console.log('\n[6] CPU 行動失敗（ok:false）');
console.log('  失敗回数合計 : ' + stats.cpuFailTotal);
const reasons = Object.keys(stats.cpuFailReasons).sort((a, b) => stats.cpuFailReasons[b] - stats.cpuFailReasons[a]);
if (reasons.length === 0) {
  console.log('  内訳         : なし');
} else {
  reasons.forEach((r) => {
    console.log('    ' + String(stats.cpuFailReasons[r]).padStart(5) + ' 回 : ' + r);
  });
}
