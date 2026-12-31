// =============================================================
// explore.test.js — ランダム操作による不変条件（インバリアント）テスト
// 実行：node tests/explore.test.js [試合数=500] [基準シード=100001]
// =============================================================
'use strict';

const path = require('path');

// ブラウザと同じ順番で読み込む（tests/logic.test.js と同じ方式）
['config', 'cards', 'field', 'player', 'hp', 'ap', 'deck', 'mail', 'central', 'effects', 'turn', 'victory', 'game']
  .forEach((f) => require(path.join(__dirname, '..', 'js', f + '.js')));
const SBC = globalThis.SBC;

// ---------- 設定 ----------
const argGames = parseInt(process.argv[2], 10);
const NUM_GAMES = Number.isFinite(argGames) && argGames > 0 ? argGames : 500;
const argSeed = parseInt(process.argv[3], 10);
const BASE_SEED = Number.isFinite(argSeed) ? argSeed : 100001;
const MAX_STEPS = 1500;
const PROBE_RATE = 0.2; // 各手順の前に不正操作（ok:false 期待）を混ぜる確率
const MAX_SAMPLES_PER_KIND = 5;

const INITIAL_CARD_TOTAL = SBC.CARD_DEFS.reduce((sum, def) => sum + def.count, 0);
const INITIAL_CARD_COUNTS = {};
SBC.CARD_DEFS.forEach((def) => { INITIAL_CARD_COUNTS[def.id] = def.count; });
const ALL_CARD_TYPES = Object.keys(SBC.CARD_TYPES);
const ALL_CENTRAL_ACTIONS = Object.keys(SBC.Central.ACTIONS);

// 種つき擬似乱数（Mulberry32、[0, 1)）
function createRng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickRandom(arr, rng) {
  return arr[Math.floor(rng() * arr.length)];
}

// ---------- 違反の記録（最初の1件で止めず、種類ごとに集計） ----------
const violationsByKind = new Map();
let totalViolations = 0;

function recordViolation(kind, seed, step, actionStr, detail) {
  totalViolations++;
  let entry = violationsByKind.get(kind);
  if (!entry) {
    entry = {
      kind,
      count: 0,
      games: new Set(),
      samples: [],
      sampledActions: new Set()
    };
    violationsByKind.set(kind, entry);
  }
  entry.count++;
  entry.games.add(seed);

  // 代表例は最大 MAX_SAMPLES_PER_KIND 件（多様な操作を優先して保存）
  const actionKey = actionStr.replace(/\(\d+:/, '(:').replace(/,\s*\{.*$/, '');
  if (entry.samples.length < MAX_SAMPLES_PER_KIND) {
    if (entry.samples.length === 0 || !entry.sampledActions.has(actionKey) || entry.samples.length < 2) {
      entry.samples.push({ seed, step, actionStr, detail });
      entry.sampledActions.add(actionKey);
    }
  }
}

// ---------- 状態スナップショット比較・シリアライズ ----------
// ok:false の前後で状態が変わっていないか確認するための高速シリアライズ
function serializeComparableState(g) {
  const s = g.state;
  const lastEvent = s.events.length > 0 ? s.events[s.events.length - 1] : null;
  return JSON.stringify({
    players: s.players,
    deck: s.deck,
    central: s.central,
    current: s.current,
    turnNumber: s.turnNumber,
    phase: s.phase,
    pending: s.pending,
    winner: s.winner,
    actionCount: s.actionCount,
    eventsLength: s.events.length,
    lastEventId: lastEvent ? lastEvent.id : null,
    lastEventType: lastEvent ? lastEvent.type : null
  });
}

// 2つの JSON 構造の差分パスを列挙（最大 maxDiffs 件）
function diffObjects(a, b, prefix, diffs, maxDiffs) {
  if (diffs.length >= maxDiffs) return;
  if (a === b) return;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    diffs.push(prefix + ': snap=' + JSON.stringify(a) + ' vs state=' + JSON.stringify(b));
    return;
  }
  const aArr = Array.isArray(a);
  const bArr = Array.isArray(b);
  if (aArr !== bArr) {
    diffs.push(prefix + ': 型不一致');
    return;
  }
  if (aArr) {
    if (a.length !== b.length) {
      diffs.push(prefix + '.length: snap=' + a.length + ' vs state=' + b.length);
    }
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len && diffs.length < maxDiffs; i++) {
      diffObjects(a[i], b[i], prefix + '[' + i + ']', diffs, maxDiffs);
    }
    return;
  }
  const keys = new Set(Object.keys(a).concat(Object.keys(b)));
  keys.forEach((k) => {
    if (diffs.length >= maxDiffs) return;
    diffObjects(a[k], b[k], prefix ? prefix + '.' + k : k, diffs, maxDiffs);
  });
}

// ---------- 操作の実行と文字列表現 ----------
function formatAction(act) {
  switch (act.op) {
    case 'playCard':
      return 'playCard(' + act.handIndex + (act.cardId ? ':' + act.cardId : '') +
        (act.target !== undefined ? ', ' + JSON.stringify(act.target) : '') + ')';
    case 'centralAction':
      return 'centralAction(' + JSON.stringify(act.actionId) +
        (act.opts !== undefined ? ', ' + JSON.stringify(act.opts) : '') + ')';
    case 'accessServer':
      return 'accessServer()';
    case 'openMail':
      return 'openMail(' + act.mailUid + (act.playerIndex !== undefined ? ', ' + act.playerIndex : '') + ')';
    case 'deleteMail':
      return 'deleteMail(' + act.mailUid + (act.playerIndex !== undefined ? ', ' + act.playerIndex : '') + ')';
    case 'pass':
      return 'pass()';
    case 'endTurn':
      return 'endTurn()';
    default:
      return JSON.stringify(act);
  }
}

function executeAction(g, act) {
  switch (act.op) {
    case 'playCard': return g.playCard(act.handIndex, act.target);
    case 'centralAction': return g.centralAction(act.actionId, act.opts);
    case 'accessServer': return g.accessServer();
    case 'openMail':
      return act.playerIndex === undefined ? g.openMail(act.mailUid) : g.openMail(act.mailUid, act.playerIndex);
    case 'deleteMail':
      return act.playerIndex === undefined ? g.deleteMail(act.mailUid) : g.deleteMail(act.mailUid, act.playerIndex);
    case 'pass': return g.pass();
    case 'endTurn': return g.endTurn();
    default: throw new Error('未知の操作: ' + act.op);
  }
}

// ---------- その時点で許されている操作を列挙 ----------
function collectLegalTargetsForCard(g, playerIdx, handIndex, cardId) {
  const s = g.state;
  const def = SBC.CARDS[cardId];
  const self = s.players[playerIdx];
  const enemy = s.players[(playerIdx + 1) % s.players.length];
  const targets = [];

  if (s.phase === 'response') {
    if (g.checkCard(playerIdx, handIndex) === null) targets.push(undefined);
    return targets;
  }

  switch (def.effect.kind) {
    case 'attack':
      if (g.checkCard(playerIdx, handIndex, { targetType: 'server' }) === null) {
        targets.push({ targetType: 'server' });
        targets.push(undefined);
      }
      if (def.effect.pcAttack) {
        for (let pcIdx = 0; pcIdx < enemy.pcs.length; pcIdx++) {
          const t = { targetType: 'pc', pcIndex: pcIdx };
          if (g.checkCard(playerIdx, handIndex, t) === null) targets.push(t);
        }
      }
      break;

    case 'edr':
      for (let pcIdx = 0; pcIdx < self.pcs.length; pcIdx++) {
        const t = { pcIndex: pcIdx };
        if (g.checkCard(playerIdx, handIndex, t) === null) targets.push(t);
      }
      if (g.checkCard(playerIdx, handIndex) === null) targets.push(undefined);
      break;

    case 'summon_pc':
      if (g.checkCard(playerIdx, handIndex, { mode: 'add' }) === null) {
        targets.push({ mode: 'add' });
      }
      for (let pcIdx = 0; pcIdx < self.pcs.length; pcIdx++) {
        const t = { mode: 'replace', pcIndex: pcIdx };
        if (g.checkCard(playerIdx, handIndex, t) === null) targets.push(t);
      }
      if (g.checkCard(playerIdx, handIndex) === null) targets.push(undefined);
      break;

    case 'mail_scan':
      for (let m = 0; m < self.inbox.length; m++) {
        const t = { mailUid: self.inbox[m].uid };
        if (g.checkCard(playerIdx, handIndex, t) === null) targets.push(t);
      }
      if (g.checkCard(playerIdx, handIndex) === null) targets.push(undefined);
      break;

    case 'card_search':
      ALL_CARD_TYPES.forEach((ct) => {
        const t = { cardType: ct };
        if (g.checkCard(playerIdx, handIndex, t) === null) targets.push(t);
      });
      if (g.checkCard(playerIdx, handIndex) === null) targets.push(undefined);
      break;

    case 'send_mail':
      if (g.checkCard(playerIdx, handIndex, { targetType: 'inbox' }) === null) {
        targets.push({ targetType: 'inbox' });
        targets.push(undefined);
      }
      break;

    default:
      if (g.checkCard(playerIdx, handIndex) === null) targets.push(undefined);
      break;
  }
  return targets;
}

function collectLegalActions(g, rng) {
  const s = g.state;
  const actions = [];
  const acting = g.actingPlayerIndex();
  const actingPlayer = s.players[acting];

  // 1. カード使用（手札ごとに使用可能な対象候補からランダムに1つ選んで候補化）
  for (let i = 0; i < actingPlayer.hand.length; i++) {
    const cardId = actingPlayer.hand[i];
    const validTargets = collectLegalTargetsForCard(g, acting, i, cardId);
    if (validTargets.length > 0) {
      actions.push({
        op: 'playCard',
        handIndex: i,
        cardId,
        target: pickRandom(validTargets, rng)
      });
    }
  }

  // 2. メール開封・削除（両プレイヤーとも決着前ならいつでも可能）
  for (let pIdx = 0; pIdx < s.players.length; pIdx++) {
    const inbox = s.players[pIdx].inbox;
    if (inbox.length > 0) {
      const mail = pickRandom(inbox, rng);
      if (g.checkMailAction(pIdx, mail.uid) === null) {
        const useDefaultArg = pIdx === s.current && rng() < 0.3;
        actions.push({
          op: 'openMail',
          mailUid: mail.uid,
          playerIndex: useDefaultArg ? undefined : pIdx
        });
        actions.push({
          op: 'deleteMail',
          mailUid: mail.uid,
          playerIndex: useDefaultArg ? undefined : pIdx
        });
      }
    }
  }

  if (s.phase === 'response') {
    // 3. 防御しない（パス）
    actions.push({ op: 'pass' });
  } else if (s.phase === 'main') {
    // 4. 中央サーバーの全施設アクション
    const curPlayer = s.players[s.current];
    for (let a = 0; a < ALL_CENTRAL_ACTIONS.length; a++) {
      const actionId = ALL_CENTRAL_ACTIONS[a];
      if (actionId === 'vault_exchange') {
        const validIndices = [];
        for (let hi = 0; hi < curPlayer.hand.length; hi++) {
          if (g.checkCentralAction(s.current, actionId, { handIndex: hi }) === null) {
            validIndices.push(hi);
          }
        }
        if (validIndices.length > 0) {
          actions.push({
            op: 'centralAction',
            actionId,
            opts: rng() < 0.2 ? undefined : { handIndex: pickRandom(validIndices, rng) }
          });
        }
      } else if (actionId === 'vault_search') {
        const validTypes = ALL_CARD_TYPES.filter(
          (ct) => g.checkCentralAction(s.current, actionId, { cardType: ct }) === null
        );
        if (validTypes.length > 0) {
          actions.push({
            op: 'centralAction',
            actionId,
            opts: { cardType: pickRandom(validTypes, rng) }
          });
        }
      } else {
        if (g.checkCentralAction(s.current, actionId) === null) {
          actions.push({ op: 'centralAction', actionId });
        }
      }
    }

    // 5. 中央サーバー直接アクセス（accessServer）
    if (g.checkAccess(s.current) === null) {
      actions.push({ op: 'accessServer' });
    }

    // 6. ターン終了
    actions.push({ op: 'endTurn' });
  }

  return actions;
}

// ---------- 不正操作（ok:false を期待するプローブ）を1つ生成 ----------
function buildDisallowedProbe(g, rng) {
  const s = g.state;
  const probes = [];
  const acting = g.actingPlayerIndex();
  const actingPlayer = s.players[acting];

  // 存在しない手札インデックス
  probes.push({ act: { op: 'playCard', handIndex: actingPlayer.hand.length + 3 }, reason: '範囲外手札' });
  // 存在しないメールUID
  probes.push({ act: { op: 'openMail', mailUid: 999999, playerIndex: 0 }, reason: '存在しないメール' });
  probes.push({ act: { op: 'deleteMail', mailUid: 999999, playerIndex: 1 }, reason: '存在しないメール' });
  // 存在しない施設アクション
  probes.push({ act: { op: 'centralAction', actionId: 'nonexistent_action' }, reason: '存在しない施設' });

  // 現時点で checkCard が拒否する手札カード
  for (let i = 0; i < actingPlayer.hand.length; i++) {
    const why = g.checkCard(acting, i);
    if (why !== null) {
      probes.push({ act: { op: 'playCard', handIndex: i, cardId: actingPlayer.hand[i] }, reason: why });
    }
  }

  if (s.phase === 'main') {
    probes.push({ act: { op: 'pass' }, reason: 'mainフェーズでpass' });
    // 現時点で checkCentralAction が拒否する施設アクション
    ALL_CENTRAL_ACTIONS.forEach((actionId) => {
      const why = g.checkCentralAction(s.current, actionId);
      if (why !== null) {
        probes.push({ act: { op: 'centralAction', actionId }, reason: why });
      }
    });
    const accessWhy = g.checkAccess(s.current);
    if (accessWhy !== null) {
      probes.push({ act: { op: 'accessServer' }, reason: accessWhy });
    }
  } else if (s.phase === 'response') {
    probes.push({ act: { op: 'endTurn' }, reason: 'responseフェーズでendTurn' });
    probes.push({ act: { op: 'accessServer' }, reason: 'responseフェーズでaccessServer' });
    // response フェーズで centralAction は全施設不可のはず
    ALL_CENTRAL_ACTIONS.forEach((actionId) => {
      const why = g.checkCentralAction(s.current, actionId);
      if (why !== null) {
        probes.push({ act: { op: 'centralAction', actionId }, reason: why });
      }
    });
  }

  return pickRandom(probes, rng);
}

// ---------- 不変条件チェック ----------
function checkInvariants(g, seed, step, actionStr, prevEventCount) {
  const s = g.state;

  // 1. AP・HP・PC・受信トレイ・ハニーポット・中央防御・保存情報の上限
  for (let i = 0; i < s.players.length; i++) {
    const p = s.players[i];
    if (typeof p.ap !== 'number' || Number.isNaN(p.ap) || p.ap < 0 || p.ap > SBC.Config.MAX_AP) {
      recordViolation('ap_out_of_range', seed, step, actionStr,
        'P' + (i + 1) + ' AP=' + p.ap + ' (許容範囲 0..' + SBC.Config.MAX_AP + ')');
    }
    const maxForPcs = SBC.AP.maxFor(p);
    // PCが乗っ取られると最大APは下がるが、手元に残っているAPは次の自分のターンまでそのまま（仕様）。
    // そのため「自分のターンが始まった直後」だけ上限と比べる
    if (/^endTurn/.test(actionStr) && i === s.current && p.ap > maxForPcs) {
      recordViolation('ap_exceeds_max_for_pcs', seed, step, actionStr,
        'P' + (i + 1) + ' AP=' + p.ap + ' > 正常PC数に応じた上限 maxFor=' + maxForPcs);
    }
    if (typeof p.hp !== 'number' || Number.isNaN(p.hp) || p.hp > SBC.Config.MAX_HP) {
      recordViolation('hp_exceeds_max', seed, step, actionStr,
        'P' + (i + 1) + ' HP=' + p.hp + ' (上限 ' + SBC.Config.MAX_HP + ')');
    }
    if (p.pcs.length < 1 || p.pcs.length > SBC.Config.MAX_PCS) {
      recordViolation('pc_count_out_of_range', seed, step, actionStr,
        'P' + (i + 1) + ' PC数=' + p.pcs.length + ' (上限 ' + SBC.Config.MAX_PCS + ')');
    }
    if (p.inbox.length < 0 || p.inbox.length > SBC.Config.MAX_INBOX) {
      recordViolation('inbox_count_out_of_range', seed, step, actionStr,
        'P' + (i + 1) + ' 受信トレイ=' + p.inbox.length + ' (上限 ' + SBC.Config.MAX_INBOX + ')');
    }
    const hpCount = s.central.honeypots[i];
    if (hpCount < 0 || hpCount > SBC.Config.MAX_HONEYPOTS) {
      recordViolation('honeypot_count_out_of_range', seed, step, actionStr,
        'P' + (i + 1) + ' ハニーポット=' + hpCount + ' (上限 ' + SBC.Config.MAX_HONEYPOTS + ')');
    }
    const defLv = s.central.defense[i];
    if (defLv < 0 || defLv > SBC.Config.MAX_CENTRAL_DEF) {
      recordViolation('central_defense_out_of_range', seed, step, actionStr,
        'P' + (i + 1) + ' 中央防御=' + defLv + ' (上限 ' + SBC.Config.MAX_CENTRAL_DEF + ')');
    }
    const savedLen = s.central.savedInfo[i].length;
    if (savedLen < 0 || savedLen > SBC.Config.MAX_SAVED_INFO) {
      recordViolation('saved_info_count_out_of_range', seed, step, actionStr,
        'P' + (i + 1) + ' DB保存情報=' + savedLen + ' (上限 ' + SBC.Config.MAX_SAVED_INFO + ')');
    }

    // 2. shield / waf / honeypot の値とフィールド設置カードの一致
    let fieldShield = 0;
    let fieldWaf = 0;
    let fieldHoneypot = 0;
    for (let f = 0; f < p.field.length; f++) {
      const fc = p.field[f];
      if (!fc.active) continue;
      if (fc.kind === 'shield') fieldShield += (fc.amount || 0);
      else if (fc.kind === 'waf') fieldWaf += (fc.amount || 0);
      else if (fc.kind === 'honeypot') fieldHoneypot++;
    }
    // 施設（中央防御強化・攻撃痕跡調査）のFW+1はカードなしで加わるので、shield のほうが大きいのは正しい
    if (p.shield < fieldShield) {
      recordViolation('shield_field_mismatch', seed, step, actionStr,
        'P' + (i + 1) + ' shield=' + p.shield + ' < フィールドFW合計=' + fieldShield);
    }
    if (p.waf !== fieldWaf) {
      recordViolation('waf_field_mismatch', seed, step, actionStr,
        'P' + (i + 1) + ' waf=' + p.waf + ' != フィールドWAF合計=' + fieldWaf);
    }
    if (hpCount !== fieldHoneypot) {
      recordViolation('honeypot_field_mismatch', seed, step, actionStr,
        'P' + (i + 1) + ' central.honeypots=' + hpCount + ' != フィールド設置ハニーポット数=' + fieldHoneypot);
    }
  }

  // 3. カードの総数・種類別枚数の収支
  //    式：deck + 全プレイヤーの (hand + field + discard) === 初期総枚数 + db_get_info で生成された intel_card 枚数
  let generatedIntelCards = 0;
  for (let ei = 0; ei < s.events.length; ei++) {
    if (s.events[ei].type === 'infoCardGained') generatedIntelCards++;
  }
  const actualCounts = {};
  let actualTotal = 0;
  function countCard(id) {
    actualTotal++;
    actualCounts[id] = (actualCounts[id] || 0) + 1;
  }
  for (let d = 0; d < s.deck.length; d++) countCard(s.deck[d]);
  for (let i = 0; i < s.players.length; i++) {
    const p = s.players[i];
    for (let h = 0; h < p.hand.length; h++) countCard(p.hand[h]);
    for (let f = 0; f < p.field.length; f++) countCard(p.field[f].cardId);
    for (let ds = 0; ds < p.discard.length; ds++) countCard(p.discard[ds]);
  }
  const expectedTotal = INITIAL_CARD_TOTAL + generatedIntelCards;
  if (actualTotal !== expectedTotal) {
    recordViolation('card_total_conservation', seed, step, actionStr,
      'カード総数=' + actualTotal + ' != 期待値=' + expectedTotal + ' (初期' + INITIAL_CARD_TOTAL + '+生成' + generatedIntelCards + ')');
  } else {
    const mismatches = [];
    for (let ci = 0; ci < SBC.CARD_DEFS.length; ci++) {
      const id = SBC.CARD_DEFS[ci].id;
      const expected = INITIAL_CARD_COUNTS[id] + (id === 'intel_card' ? generatedIntelCards : 0);
      const actual = actualCounts[id] || 0;
      if (actual !== expected) {
        mismatches.push(id + ':' + actual + '!=' + expected);
      }
    }
    if (mismatches.length > 0) {
      recordViolation('card_id_conservation', seed, step, actionStr,
        'カードID別枚数不一致: ' + mismatches.join(', '));
    }
  }

  // 4. イベント id が 0 から連番（かつイベント数が減っていない）
  if (s.events.length < prevEventCount) {
    recordViolation('event_id_not_sequential', seed, step, actionStr,
      'イベント数が減少: ' + prevEventCount + ' -> ' + s.events.length);
  }
  for (let ei = Math.max(0, prevEventCount); ei < s.events.length; ei++) {
    if (s.events[ei].id !== ei) {
      recordViolation('event_id_not_sequential', seed, step, actionStr,
        'events[' + ei + '].id=' + s.events[ei].id + ' (期待 ' + ei + ')');
      break;
    }
  }

  // 5. 最後のイベントの snap と現在の状態（g.snapshot()）が一致
  if (s.events.length > 0) {
    let lastSnap = s.events[s.events.length - 1].snap;
    const currentSnap = g.snapshot();
    // EDRで防いだ直後は結果のイベントがないので、最後の写しは防御タイミングのまま（表示上は問題ない）
    if (s.events[s.events.length - 1].type === 'edrBlock') {
      lastSnap = Object.assign({}, lastSnap, { phase: currentSnap.phase, pending: currentSnap.pending });
    }
    const diffs = [];
    diffObjects(lastSnap, currentSnap, '', diffs, 4);
    if (diffs.length > 0) {
      recordViolation('last_snap_state_mismatch', seed, step, actionStr, diffs.join(' ; '));
    }
  }
}

// ---------- 決着後の操作禁止テスト ----------
function checkPostGameOver(g, seed, step) {
  const s = g.state;
  const postOps = [
    { op: 'playCard', handIndex: 0 },
    { op: 'pass' },
    { op: 'accessServer' },
    { op: 'endTurn' }
  ];
  ALL_CENTRAL_ACTIONS.forEach((actionId) => {
    postOps.push({ op: 'centralAction', actionId });
  });
  for (let pIdx = 0; pIdx < s.players.length; pIdx++) {
    const uid = s.players[pIdx].inbox.length > 0 ? s.players[pIdx].inbox[0].uid : 1;
    postOps.push({ op: 'openMail', mailUid: uid, playerIndex: pIdx });
    postOps.push({ op: 'deleteMail', mailUid: uid, playerIndex: pIdx });
  }

  for (let i = 0; i < postOps.length; i++) {
    const act = postOps[i];
    const actionStr = '[決着後] ' + formatAction(act);
    const before = serializeComparableState(g);
    let res;
    try {
      res = executeAction(g, act);
    } catch (err) {
      recordViolation('exception_thrown', seed, step, actionStr, err.message);
      continue;
    }
    if (!res || res.ok !== false) {
      recordViolation('action_allowed_after_gameover', seed, step, actionStr,
        '決着後に操作が成功扱いになった: ' + JSON.stringify(res));
    }
    const after = serializeComparableState(g);
    if (after !== before) {
      recordViolation('ok_false_mutated_state', seed, step, actionStr,
        '決着後の操作で状態が変化した');
    }
  }
}

// ---------- 500試合の探索実行 ----------
const coverage = {
  totalSteps: 0,
  totalProbes: 0,
  finishedGames: 0,
  unfinishedGames: 0,
  ops: {
    playCard: 0,
    centralAction: 0,
    accessServer: 0,
    openMail: 0,
    deleteMail: 0,
    pass: 0,
    endTurn: 0
  },
  centralOps: {},
  cardPlays: {}
};
ALL_CENTRAL_ACTIONS.forEach((id) => { coverage.centralOps[id] = 0; });
SBC.CARD_DEFS.forEach((def) => { coverage.cardPlays[def.id] = 0; });

for (let gameIdx = 0; gameIdx < NUM_GAMES; gameIdx++) {
  const seed = (BASE_SEED + gameIdx) >>> 0;
  const rng = createRng(seed);
  const g = new SBC.Game({ rng });
  let prevEventCount = g.state.events.length;

  // 初期状態のチェック
  checkInvariants(g, seed, 0, 'new Game()', prevEventCount);

  let step = 0;
  for (step = 1; step <= MAX_STEPS && g.state.phase !== 'over'; step++) {
    // 一定確率で不正操作（ok:false 期待）を試して状態不変・拒否を検証
    if (rng() < PROBE_RATE) {
      const probe = buildDisallowedProbe(g, rng);
      const probeStr = '[不正操作テスト] ' + formatAction(probe.act);
      const before = serializeComparableState(g);
      coverage.totalProbes++;
      let probeRes = null;
      try {
        probeRes = executeAction(g, probe.act);
      } catch (err) {
        recordViolation('exception_thrown', seed, step, probeStr, err.message);
      }
      if (probeRes) {
        if (probeRes.ok) {
          recordViolation('disallowed_action_succeeded', seed, step, probeStr,
            '事前チェックでは不可（' + probe.reason + '）なのに ok:true が返った');
          checkInvariants(g, seed, step, probeStr, prevEventCount);
          prevEventCount = g.state.events.length;
          if (g.state.phase === 'over') break;
        } else {
          const after = serializeComparableState(g);
          if (after !== before) {
            recordViolation('ok_false_mutated_state', seed, step, probeStr,
              'ok:false なのに状態が変化した (reason=' + probeRes.reason + ')');
          }
        }
      }
    }

    // 許されている操作からランダムに1つ選んで実行
    const legal = collectLegalActions(g, rng);
    if (legal.length === 0) {
      recordViolation('no_legal_action_available', seed, step, '(none)',
        'phase=' + g.state.phase + ' で実行可能な操作が1つもない');
      break;
    }

    const act = pickRandom(legal, rng);
    const actionStr = formatAction(act);
    const before = serializeComparableState(g);
    let res = null;
    try {
      res = executeAction(g, act);
    } catch (err) {
      recordViolation('exception_thrown', seed, step, actionStr, err.message);
      break;
    }

    coverage.totalSteps++;
    if (res && res.ok) {
      coverage.ops[act.op] = (coverage.ops[act.op] || 0) + 1;
      if (act.op === 'centralAction') coverage.centralOps[act.actionId]++;
      if (act.op === 'playCard' && act.cardId) coverage.cardPlays[act.cardId]++;
    } else {
      recordViolation('legal_action_failed', seed, step, actionStr,
        '許可判定を通過した操作が ok:false を返した: ' + (res ? res.reason : String(res)));
      const after = serializeComparableState(g);
      if (after !== before) {
        recordViolation('ok_false_mutated_state', seed, step, actionStr,
          'ok:false なのに状態が変化した');
      }
    }

    checkInvariants(g, seed, step, actionStr, prevEventCount);
    prevEventCount = g.state.events.length;
  }

  if (g.state.phase === 'over') {
    coverage.finishedGames++;
    checkPostGameOver(g, seed, step);
  } else {
    coverage.unfinishedGames++;
  }
}

// ---------- 結果出力 ----------
console.log('============================================================');
console.log('SBC 不変条件ランダム探索テスト結果');
console.log('試合数: ' + NUM_GAMES + ' / 基準シード: ' + BASE_SEED +
  ' / 決着: ' + coverage.finishedGames + ' / 未決着: ' + coverage.unfinishedGames);
console.log('総操作数: ' + coverage.totalSteps + ' / 不正操作プローブ数: ' + coverage.totalProbes);
console.log('============================================================');

console.log('\n[操作カバレッジ]');
console.log('  公開操作 : ' + Object.keys(coverage.ops).map((k) => k + '=' + coverage.ops[k]).join(', '));
console.log('  施設別   : ' + ALL_CENTRAL_ACTIONS.map((k) => k + '=' + coverage.centralOps[k]).join(', '));
const unusedCards = SBC.CARD_DEFS.map((d) => d.id).filter((id) => coverage.cardPlays[id] === 0);
console.log('  カード種 : ' + (SBC.CARD_DEFS.length - unusedCards.length) + '/' + SBC.CARD_DEFS.length + ' 種を実行' +
  (unusedCards.length ? '（未使用: ' + unusedCards.join(', ') + '）' : '（全種実行済）'));

console.log('\n[不変条件チェック結果]');
if (totalViolations === 0) {
  console.log('  OK: すべての不変条件を満たしました（違反 0 件）');
} else {
  console.log('  NG: 違反を検出しました（合計 ' + totalViolations + ' 件 / ' + violationsByKind.size + ' 種類）');
  const entries = Array.from(violationsByKind.values()).sort((a, b) => b.count - a.count);
  entries.forEach((entry) => {
    console.log('\n  ■ ' + entry.kind + ' : ' + entry.count + ' 件（発生試合数 ' + entry.games.size + ' / ' + NUM_GAMES + '）');
    entry.samples.forEach((sm, idx) => {
      console.log('    例' + (idx + 1) + ': seed=' + sm.seed + ' / step=' + sm.step + ' / 操作=' + sm.actionStr);
      console.log('         違反内容: ' + sm.detail);
    });
  });
  process.exitCode = 1;
}
