// =============================================================
// logic.test.js — ゲームロジックの自動テスト（画面なしで動く）
// 実行：node tests/logic.test.js
// =============================================================
const path = require('path');
const assert = require('assert');

// ブラウザと同じ順番で読み込む
['config', 'cards', 'field', 'player', 'hp', 'ap', 'deck', 'mail', 'central', 'effects', 'turn', 'victory', 'game']
  .forEach((f) => require(path.join(__dirname, '..', 'js', f + '.js')));
const SBC = globalThis.SBC;

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  OK  ' + name); }
  catch (e) { console.error('  NG  ' + name + '\n      ' + e.message); process.exitCode = 1; }
}

// 手札を決め打ちにしたゲームをつくる（テストを安定させるため）
function setup(hand0, hand1, opts) {
  const g = new SBC.Game(Object.assign({ disableRandomMail: true }, opts || {}));
  g.state.players[0].hand = hand0.slice();
  g.state.players[1].hand = hand1.slice();
  g.state.players[0].ap = 6; // 先攻の最初のターンだけのAP制限は別のテストで確認する
  return g;
}

console.log('[1] 画面・プレイヤー領域の元になるデータ');
test('2人分のプレイヤー・山札・初期手札', () => {
  const g = new SBC.Game();
  assert.strictEqual(g.state.players.length, 2);
  g.state.players.forEach((p) => assert.strictEqual(p.hand.length, 5));
  const total = SBC.CARD_DEFS.reduce((a, d) => a + d.count, 0);
  assert.strictEqual(g.state.deck.length, total - 10);
});

console.log('[2] HPとAP');
test('初期HP10・先攻の最初のターンだけAP4、次のターンからは6', () => {
  const g = new SBC.Game();
  assert.strictEqual(g.state.players[0].hp, 10);
  assert.strictEqual(g.state.players[1].hp, 10);
  assert.strictEqual(g.state.players[0].ap, SBC.Config.FIRST_TURN_AP);
  g.endTurn();
  assert.strictEqual(g.state.players[1].ap, 6);
  g.endTurn();
  assert.strictEqual(g.state.players[0].ap, 6);
});
test('APが足りないカードは使えない', () => {
  const g = setup(['malware', 'malware', 'brute_force'], []);
  g.state.players[0].ap = 2;
  const r = g.playCard(0);
  assert.strictEqual(r.ok, false);
  assert.match(r.reason, /AP/);
});
test('回復はHP上限10を超えない', () => {
  const g = setup(['backup'], []);
  g.state.players[0].hp = 9;
  g.playCard(0);
  assert.strictEqual(g.state.players[0].hp, 10);
});

console.log('[3] ターン交代');
test('ターン終了で相手の番になり、APは6にリセット（加算しない）', () => {
  const g = setup([], []);
  g.state.deck.push('brute_force'); // 引き分け判定にならないように
  g.state.players[1].ap = 4;          // 前のターンの残り
  g.endTurn();
  assert.strictEqual(g.state.current, 1);
  assert.strictEqual(g.state.turnNumber, 2);
  assert.strictEqual(g.state.players[1].ap, 6);
});

console.log('[4] ブルートフォース攻撃・マルウェア感染');
test('抽象的な「基本攻撃」「強力攻撃」は削除されている', () => {
  assert.strictEqual(SBC.CARDS.basic_attack, undefined);
  assert.strictEqual(SBC.CARDS.strong_attack, undefined);
  assert.ok(SBC.CARDS.brute_force);
  assert.ok(SBC.CARDS.malware);
});
test('ブルートフォース攻撃：相手に2ダメージ、AP-2、使用済みへ', () => {
  const g = setup(['brute_force'], []);
  g.playCard(0);
  assert.strictEqual(g.state.phase, 'response');
  g.pass();
  assert.strictEqual(g.state.players[1].hp, 8);
  assert.strictEqual(g.state.players[0].ap, 4);
  assert.deepStrictEqual(g.state.players[0].hand, []);
  assert.deepStrictEqual(g.state.players[0].discard, ['brute_force']);
});
test('マルウェア感染：相手に3ダメージ、AP-3', () => {
  const g = setup(['malware'], []);
  g.playCard(0); g.pass();
  assert.strictEqual(g.state.players[1].hp, 7);
  assert.strictEqual(g.state.players[0].ap, 3);
});

console.log('[5] 防御・カウンター');
test('ファイアウォール（自分のターンに設置）：次の攻撃を2軽減し、効果は1回で消える', () => {
  const g = setup(['brute_force', 'malware'], ['firewall']);
  g.state.current = 1; g.state.players[1].ap = 6;
  g.playCard(0); // P2がファイアウォールを設置
  assert.strictEqual(g.state.players[1].shield, 2);
  g.state.current = 0;
  g.playCard(1); g.pass(); // マルウェア3 → 1
  assert.strictEqual(g.state.players[1].hp, 9);
  assert.strictEqual(g.state.players[1].shield, 0);
  g.playCard(0); g.pass(); // ブルートフォース2 → そのまま
  assert.strictEqual(g.state.players[1].hp, 7);
});
test('ファイアウォール（攻撃を受けたときに使用）：その攻撃を2軽減、防御側のAPを消費', () => {
  const g = setup(['malware'], ['firewall']);
  g.state.players[1].ap = 3;
  g.playCard(0);
  assert.strictEqual(g.checkCard(1, 0), null);
  g.playCard(0);
  assert.strictEqual(g.state.players[1].hp, 9);
  assert.strictEqual(g.state.players[1].ap, 1);
  assert.strictEqual(g.state.phase, 'main');
});
test('反撃プログラム：攻撃を防ぎ、相手に1ダメージ', () => {
  const g = setup(['malware'], ['counter_program']);
  g.state.players[1].ap = 2;
  g.playCard(0); g.playCard(0);
  assert.strictEqual(g.state.players[1].hp, 10);
  assert.strictEqual(g.state.players[0].hp, 9);
});
test('反撃プログラムは自分のターンには使えない', () => {
  const g = setup(['counter_program'], []);
  assert.match(g.checkCard(0, 0), /攻撃を受けたとき/);
});
test('バックアップ・攻撃カードは防御タイミングには使えない', () => {
  const g = setup(['brute_force'], ['backup', 'brute_force']);
  g.state.players[1].ap = 6;
  g.playCard(0);
  assert.ok(g.checkCard(1, 0));
  assert.ok(g.checkCard(1, 1));
});
test('攻撃1回につき防御・カウンターは1回だけ', () => {
  const g = setup(['brute_force'], ['firewall', 'firewall']);
  g.state.players[1].ap = 6;
  g.playCard(0); g.playCard(0);
  assert.strictEqual(g.state.phase, 'main');       // 1回使った時点で攻撃は確定
  assert.strictEqual(g.state.players[1].hand.length, 1);
  assert.strictEqual(g.state.players[1].hp, 10);   // 2-2=0ダメージ
});
test('防御タイミング中は攻撃側は行動・ターン終了できない', () => {
  const g = setup(['brute_force', 'brute_force'], []);
  g.playCard(0);
  assert.strictEqual(g.endTurn().ok, false);
  assert.strictEqual(g.accessServer().ok, false);
});
test('防御側のAPが0なら防御カードは使えない', () => {
  const g = setup(['brute_force'], ['firewall']);
  g.state.players[1].ap = 0;
  g.playCard(0);
  assert.match(g.checkCard(1, 0), /AP/);
});

test('防御は前のターンの残りAPを消費し、足りなければ防御できない', () => {
  // プレイヤー2が自分のターンでAPを4使い、2残してターン終了
  const g = setup(['brute_force'], ['brute_force', 'brute_force', 'firewall', 'counter_program']);
  g.state.current = 1; g.state.players[1].ap = 6;
  g.playCard(0); g.pass(); g.playCard(0); g.pass();
  assert.strictEqual(g.state.players[1].ap, 2);
  g.state.deck.push('backup');
  g.endTurn();
  assert.strictEqual(g.state.players[1].ap, 2);       // ターンが終わっても残りAPはそのまま
  // プレイヤー1の攻撃に、残りAP2でファイアウォール
  g.state.players[0].hand = ['brute_force', 'brute_force'];
  g.playCard(0);
  g.playCard(0);                                       // ファイアウォール
  assert.strictEqual(g.state.players[1].ap, 0);       // 残りAPを消費
  // 2回目の攻撃：残りAP0なので反撃プログラムは使えない
  g.playCard(0);
  const why = g.checkCard(1, 0);
  assert.match(why, /前のターンの残りAP 0/);
  assert.strictEqual(g.playCard(0).ok, false);
  g.pass();
  // 次の自分のターンは6にリセット（加算ではない）
  g.state.deck.push('backup');
  g.endTurn();
  assert.strictEqual(g.state.players[1].ap, 6);
});

console.log('[6] 中央サーバーからのカード取得');
test('アクセス：AP-2で1枚取得、山札が1枚減る、取得イベントは取得者付き', () => {
  const g = setup([], []);
  const before = g.state.deck.length;
  g.accessServer();
  assert.strictEqual(g.state.players[0].ap, 4);
  assert.strictEqual(g.state.players[0].hand.length, 1);
  assert.strictEqual(g.state.deck.length, before - 1);
  const types = g.state.events.map((e) => e.type);
  assert.deepStrictEqual(types, ['access', 'draw']);
  assert.strictEqual(g.state.events[1].player, 0);
});
test('カード取得カードでも1枚取得できる', () => {
  const g = setup(['acquire'], []);
  g.playCard(0);
  assert.strictEqual(g.state.players[0].hand.length, 1);
  assert.strictEqual(g.state.players[0].ap, 5);
});
test('山札が空なら取得できない', () => {
  const g = setup(['acquire'], []);
  g.state.deck = [];
  assert.strictEqual(g.accessServer().ok, false);
  assert.match(g.checkCard(0, 0), /山札/);
});
test('相手のターンには中央サーバーにアクセスできない', () => {
  const g = setup([], []);
  assert.ok(g.checkAccess(1));
});

console.log('[7] 勝敗判定と再戦');
test('HPが0以下で勝利', () => {
  const g = setup(['malware'], []);
  g.state.players[1].hp = 3;
  g.playCard(0); g.pass();
  assert.strictEqual(g.state.winner, 0);
  assert.strictEqual(g.state.phase, 'over');
  assert.strictEqual(g.endTurn().ok, false);
});
test('反撃プログラムで攻撃側が倒れることもある', () => {
  const g = setup(['brute_force'], ['counter_program']);
  g.state.players[0].hp = 1; g.state.players[1].ap = 2;
  g.playCard(0); g.playCard(0);
  assert.strictEqual(g.state.winner, 1);
});
test('山札が空で攻撃カードが誰にもなければ引き分け', () => {
  const g = setup([], []);
  g.state.deck = [];
  g.endTurn();
  assert.strictEqual(g.state.winner, 'draw');
});
test('再戦（reset）で初期状態に戻る', () => {
  const g = setup(['malware'], []);
  g.state.players[1].hp = 1;
  g.playCard(0); g.pass();
  g.reset();
  assert.strictEqual(g.state.winner, null);
  assert.strictEqual(g.state.players[1].hp, 10);
  assert.strictEqual(g.state.current, 0);
});

console.log('[8] イベント（ステップ進行のための記録）');
const types = (g) => g.state.events.map((e) => e.type);
test('攻撃→パス：ダメージ計算を省き、カード使用・攻撃対象・パス・HP変化の順', () => {
  const g = setup(['malware'], []);
  g.playCard(0); g.pass();
  assert.deepStrictEqual(types(g), ['cardUsed', 'attackDeclared', 'pass', 'hpChange']);
  const hp = g.state.events[3];
  assert.deepStrictEqual([hp.before, hp.after, hp.player], [10, 7, 1]);
});
test('ファイアウォールで防御：防御イベントのあとに直接HP変化し、使用済みへ移動', () => {
  const g = setup(['malware'], ['firewall']);
  g.state.players[1].ap = 2;
  g.playCard(0); g.playCard(0);
  assert.deepStrictEqual(types(g), ['cardUsed', 'attackDeclared', 'cardUsed', 'shieldUp', 'hpChange', 'cardDiscardedFromField']);
  const hp = g.state.events[4];
  assert.deepStrictEqual([hp.before, hp.after, hp.reduced, hp.amount], [10, 9, 2, 1]);
  assert.strictEqual(g.state.players[1].field.length, 0);
  assert.deepStrictEqual(g.state.players[1].discard, ['firewall']);
});
test('反撃：防御のあとに攻撃側のHP変化（ダメージ計算ステップなし）', () => {
  const g = setup(['brute_force'], ['counter_program']);
  g.state.players[1].ap = 2;
  g.playCard(0); g.playCard(0);
  assert.deepStrictEqual(types(g), ['cardUsed', 'attackDeclared', 'cardUsed', 'counter', 'hpChange']);
  assert.strictEqual(g.state.events[4].player, 0);
  assert.strictEqual(g.state.players[0].hp, 9);
});
test('各イベントの状態の写しは、あとで状態が変わっても変わらない', () => {
  const g = setup(['brute_force', 'brute_force'], []);
  g.playCard(0); g.pass();
  const snapHp = g.state.events[3].snap.players[1].hp;
  g.playCard(0); g.pass();
  assert.strictEqual(snapHp, 8);
  assert.strictEqual(g.state.players[1].hp, 6);
  // 最後のイベントの写し ＝ 実際の状態
  const last = g.state.events[g.state.events.length - 1].snap;
  assert.strictEqual(last.players[1].hp, g.state.players[1].hp);
  assert.strictEqual(last.players[0].ap, g.state.players[0].ap);
});
test('失敗した操作はイベントを出さない（二重実行の防止）', () => {
  const g = setup(['brute_force'], []);
  g.playCard(0);
  const n = g.state.events.length;
  assert.strictEqual(g.playCard(0).ok, false); // 防御側の手札は空
  assert.strictEqual(g.endTurn().ok, false);
  assert.strictEqual(g.state.events.length, n);
});
test('イベントの id は0から連番', () => {
  const g = setup(['brute_force'], []);
  g.playCard(0); g.pass(); g.endTurn();
  g.state.events.forEach((e, i) => assert.strictEqual(e.id, i));
});

console.log('[9] イベントの再生（ステップ進行）');
require(path.join(__dirname, '..', 'js', 'playback.js'));
require(path.join(__dirname, '..', 'js', 'describe.js'));
// 画面の代わりに、表示されたイベントを記録するだけの仮の画面
function fakeScreen(g) {
  const rec = { shown: [], reviewed: [], idle: 0, timers: [] };
  const timers = { set: (f, ms) => { rec.timers.push({ f, ms }); return rec.timers.length; }, clear: (t) => { rec.timers[t - 1].f = null; } };
  const pb = new SBC.Playback(() => g.state.events, {
    show: (ev, o) => { rec.shown.push(o.replay ? ev.id + "r" : ev.id); },
    review: (ev) => rec.reviewed.push(ev.id),
    idle: () => rec.idle++,
    changed: () => {}
  }, timers);
  rec.runTimers = () => { const t = rec.timers.filter((x) => x.f); rec.timers = []; t.forEach((x) => x.f()); };
  return { pb, rec };
}
test('「次へ」を連打しても1つずつしか進まない（演出中は無視）', () => {
  const g = setup(['malware'], []);
  const { pb, rec } = fakeScreen(g);
  g.playCard(0); pb.sync();
  assert.deepStrictEqual(rec.shown, [0]);
  pb.next(0); pb.next(0); pb.next(0);          // 演出中なので無視
  assert.deepStrictEqual(rec.shown, [0]);
  pb.finished(0);
  pb.next(0); pb.next(0); pb.next(0);          // 1回目だけ有効、残りは古い token なので無視
  assert.deepStrictEqual(rec.shown, [0, 1]);
  pb.finished(1); pb.next(1);
  assert.strictEqual(rec.idle, 1);
  assert.strictEqual(pb.isPlaying(), false);
});
test('「戻る」は説明を見るだけで、ゲームの状態は変わらない', () => {
  const g = setup(['brute_force'], []);
  const { pb, rec } = fakeScreen(g);
  g.playCard(0); g.pass(); pb.sync();
  [0, 1, 2].forEach((i) => { pb.finished(i); pb.next(i); });
  const hp = g.state.players[1].hp, n = g.state.events.length;
  pb.back(); pb.back();
  assert.deepStrictEqual(rec.reviewed, [2, 1]);
  assert.strictEqual(g.state.players[1].hp, hp);
  assert.strictEqual(g.state.events.length, n);
  pb.next(1);                                   // 2 の説明へ
  pb.next(2);                                   // 表示中の 3 に戻る（演出はやり直さない）
  assert.strictEqual(rec.shown[rec.shown.length - 1], '3r');
});
test('手動では自動で進まない／標準・高速は待ってから自動で進む', () => {
  const g = setup(['brute_force'], []);
  const { pb, rec } = fakeScreen(g);
  g.playCard(0); pb.sync(); pb.finished(0);
  assert.strictEqual(rec.timers.length, 0);
  pb.setSpeed('normal');
  assert.strictEqual(rec.timers[0].ms, 2500);
  rec.runTimers();
  assert.deepStrictEqual(rec.shown, [0, 1]);
  pb.setSpeed('fast'); pb.finished(1);
  assert.strictEqual(rec.timers[rec.timers.length - 1].ms, 700);
});
test('「戻る」で過去を見ている間は自動で進まない', () => {
  const g = setup(['brute_force'], []);
  const { pb, rec } = fakeScreen(g);
  pb.setSpeed('fast');
  g.playCard(0); pb.sync(); pb.finished(0);
  rec.runTimers(); pb.finished(1);          // 1 へ自動で進む
  pb.back();                                // 0 の説明を見る
  rec.runTimers();
  assert.deepStrictEqual(rec.shown, [0, 1]);
});
test('一時停止（setPaused）中は自動で進まず、解除すると再開する', () => {
  const g = setup(['brute_force'], []);
  const { pb, rec } = fakeScreen(g);
  pb.setSpeed('fast');
  g.playCard(0); pb.sync(); pb.finished(0);
  pb.setPaused(true);
  rec.runTimers();
  assert.deepStrictEqual(rec.shown, [0]);
  pb.setPaused(false);
  rec.runTimers();
  assert.deepStrictEqual(rec.shown, [0, 1]);
});
test('ファイアウォールでダメージ0になったときの説明とログ', () => {
  const g = setup(['brute_force'], ['firewall']);
  g.state.players[1].ap = 2;
  g.playCard(0); g.playCard(0);
  const hp = g.state.events.find((e) => e.type === 'hpChange');
  assert.strictEqual(hp.amount, 0);
  assert.ok(SBC.Describe.lines(hp, 0).join().includes('ダメージ 0'));
  assert.ok(SBC.Describe.logLines(hp, 0).join().includes('0ダメージ'));
});
test('すべてのイベントに説明文がある', () => {
  const g = setup(['brute_force', 'firewall', 'backup', 'acquire'], ['counter_program']);
  g.state.players[1].ap = 2;
  g.playCard(0); g.playCard(0);                 // 攻撃 → 反撃
  g.playCard(0); g.playCard(0); g.accessServer(); g.endTurn();
  g.state.events.forEach((e) => {
    assert.ok(SBC.Describe.lines(e, 0).length > 0, e.type);
    assert.ok(SBC.Describe.title(e) !== e.type, e.type);
  });
});
test('自分の視点からは相手の非公開行動（FW設置・フィッシング送信・PC召喚など）を見れない', () => {
  const g = setup([], ['firewall', 'phishing', 'summon_pc']);
  g.endTurn(); // P2のターンへ
  g.playCard(0); // P2がFW展開
  g.playCard(0); // P2がフィッシング送信
  g.playCard(0, { mode: 'add' }); // P2がPC召喚
  g.endTurn(); // P1のターンへ戻る
  // P1（viewer = 0）の視点では、P2の非公開行動はログに出ず、説明も非公開になる
  const p2Events = g.state.events.filter((e) => e.type !== 'turnChange');
  assert.ok(p2Events.length > 0);
  p2Events.forEach((e) => {
    assert.strictEqual(SBC.Describe.isHidden(e, 0), true, e.type + ' はP1から非公開のはず');
    assert.deepStrictEqual(SBC.Describe.logLines(e, 0), [], e.type + ' はP1のログに出ないはず');
    assert.strictEqual(SBC.Describe.title(e, 0), '相手の行動（非公開）');
    // 本人（viewer = 1）からは見える
    assert.strictEqual(SBC.Describe.isHidden(e, 1), false, e.type + ' はP2本人からは見えるはず');
  });
});
test('取得したカード名は本人にしか見えない', () => {
  const g = setup([], []);
  g.accessServer();
  const ev = g.state.events[1];
  const name = SBC.CARDS[ev.cardId].name;
  assert.ok(SBC.Describe.lines(ev, 0).join().includes(name));
  assert.ok(!SBC.Describe.lines(ev, 1).join().includes(name));
  assert.ok(!SBC.Describe.logLines(ev, null).join().includes(name));
});

console.log('[10] CPU');
require(path.join(__dirname, '..', 'js', 'ai.js'));
// CPU に1手ずつ決めさせて最後まで進める。どちらのプレイヤーを CPU にするかは cpu 関数で決める
function playOut(g, chooser) {
  for (let step = 0; step < 3000 && g.state.phase !== 'over'; step++) {
    const me = g.actingPlayerIndex();
    const r = SBC.AI.perform(g, chooser(g, me));
    assert.ok(r.ok, 'CPU の行動が失敗: ' + r.reason);
  }
}
test('CPU どうしで300試合：行動はすべて成功し、必ず決着する', () => {
  for (let n = 0; n < 300; n++) {
    const g = new SBC.Game();
    playOut(g, (gg, me) => SBC.AI.decide(gg, me));
    assert.strictEqual(g.state.phase, 'over');
  }
});
test('攻撃を受けたら反撃プログラム → ファイアウォール → 防御しない の順で選ぶ', () => {
  let g = setup(['brute_force'], ['firewall', 'counter_program']);
  g.state.players[1].ap = 2; g.playCard(0);
  assert.deepStrictEqual(SBC.AI.decide(g, 1), { type: 'play', handIndex: 1 });
  g = setup(['brute_force'], ['backup', 'firewall']);
  g.state.players[1].ap = 2; g.playCard(0);
  assert.deepStrictEqual(SBC.AI.decide(g, 1), { type: 'play', handIndex: 1 });
  g = setup(['brute_force'], ['firewall']);
  g.state.players[1].ap = 0; g.playCard(0);
  assert.deepStrictEqual(SBC.AI.decide(g, 1), { type: 'pass' });
});
test('倒せるときは防御用のAPを残さずに攻撃する', () => {
  const g = setup([], ['brute_force', 'counter_program']);
  g.state.current = 1; g.state.players[1].ap = 2; g.state.players[0].hp = 2;
  assert.deepStrictEqual(SBC.AI.decide(g, 1), { type: 'play', handIndex: 0 });
});
test('倒せないときは、反撃プログラム用にAPを2残す', () => {
  const g = setup([], ['brute_force', 'counter_program']);
  g.state.current = 1; g.state.players[1].ap = 2;
  assert.deepStrictEqual(SBC.AI.decide(g, 1), { type: 'end' });
});
test('CPU は相手の手札を見ない（相手の手札が変わっても同じ行動）', () => {
  for (let n = 0; n < 200; n++) {
    const g = new SBC.Game();
    g.state.current = 1; g.state.players[1].ap = 6;
    const a = SBC.AI.decide(g, 1);
    g.state.players[0].hand = ['counter_program', 'counter_program', 'firewall'];
    assert.deepStrictEqual(SBC.AI.decide(g, 1), a);
  }
});
test('CPU はランダムに動く相手に大きく勝ち越す', () => {
  let win = 0;
  for (let n = 0; n < 300; n++) {
    const g = new SBC.Game();
    playOut(g, (gg, me) => {
      if (me === 1) return SBC.AI.decide(gg, me);
      const p = gg.state.players[me];
      const ok = p.hand.map((_, k) => k).filter((k) => gg.checkCard(me, k) === null);
      if (gg.state.phase === 'response') return ok.length && Math.random() < 0.5 ? { type: 'play', handIndex: ok[0] } : { type: 'pass' };
      if (ok.length && Math.random() < 0.7) return { type: 'play', handIndex: ok[Math.floor(Math.random() * ok.length)] };
      return { type: 'end' };
    });
    if (g.state.winner === 1) win++;
  }
  assert.ok(win > 200, 'CPU の勝ち数 ' + win + ' / 300');
});

console.log('[11] ランダム対戦を最後まで回す（エラーが出ないか）');
test('ランダムに1000試合', () => {
  for (let n = 0; n < 1000; n++) {
    const g = new SBC.Game();
    for (let step = 0; step < 2000 && g.state.phase !== 'over'; step++) {
      const i = g.actingPlayerIndex();
      const p = g.state.players[i];
      const usable = p.hand.map((_, k) => k).filter((k) => g.checkCard(i, k) === null);
      if (g.state.phase === 'response') {
        if (usable.length && Math.random() < 0.6) g.playCard(usable[0]); else g.pass();
      } else if (usable.length && Math.random() < 0.8) {
        g.playCard(usable[Math.floor(Math.random() * usable.length)]);
      } else if (!g.checkAccess(i) && Math.random() < 0.5) {
        g.accessServer();
      } else {
        g.endTurn();
      }
      g.state.players.forEach((pl) => {
        assert.ok(pl.ap >= 0 && pl.ap <= SBC.Config.MAX_AP, 'APが範囲外');
        assert.ok(pl.hp <= SBC.Config.MAX_HP, 'HPが上限超え');
      });
    }
  }
});

console.log('[12] PC召喚・入替・PC攻撃・新サイバー攻撃カード・メールシステム');
test('PC召喚でPCが増え、最大APが6→8→10と上昇する', () => {
  const g = setup(['summon_pc', 'summon_pc'], []);
  assert.strictEqual(SBC.AP.maxFor(g.state.players[0]), 6);
  assert.strictEqual(g.playCard(0, { mode: 'add' }).ok, true);
  assert.strictEqual(g.state.players[0].pcs.length, 2);
  assert.strictEqual(SBC.AP.maxFor(g.state.players[0]), 8);
  assert.strictEqual(g.playCard(0, { mode: 'add' }).ok, true);
  assert.strictEqual(g.state.players[0].pcs.length, 3);
  assert.strictEqual(SBC.AP.maxFor(g.state.players[0]), 10);
});
test('PC攻撃で乗っ取り状態になり最大AP低下→PC召喚・入替で古いPCを捨てて新品に交換', () => {
  const g = setup(['brute_force'], ['summon_pc']);
  g.playCard(0, { targetType: 'pc', pcIndex: 0 });
  g.pass();
  assert.strictEqual(g.state.players[1].pcs[0].status, 'hijacked');
  assert.strictEqual(SBC.AP.maxFor(g.state.players[1]), 4);
  g.endTurn();
  assert.strictEqual(g.state.players[1].ap, 4);
  const oldName = g.state.players[1].pcs[0].name;
  assert.strictEqual(g.playCard(0, { mode: 'replace', pcIndex: 0 }).ok, true);
  assert.strictEqual(g.state.players[1].pcs[0].status, 'normal');
  assert.notStrictEqual(g.state.players[1].pcs[0].name, oldName);
  assert.strictEqual(SBC.AP.maxFor(g.state.players[1]), 6);
});
test('EDRでPCへの攻撃を防ぎ、自ターンなら乗っ取りPCを修復できる', () => {
  const g = setup(['brute_force', 'brute_force'], ['edr', 'edr']);
  g.state.players[1].ap = 2;
  g.playCard(0, { targetType: 'pc', pcIndex: 0 });
  assert.strictEqual(g.playCard(0).ok, true); // EDR防御
  assert.strictEqual(g.state.players[1].pcs[0].status, 'normal');
  // 2回目：AP0で防御できず乗っ取り → 次ターンEDR修復
  g.playCard(0, { targetType: 'pc', pcIndex: 0 });
  g.pass();
  assert.strictEqual(g.state.players[1].pcs[0].status, 'hijacked');
  g.endTurn();
  assert.strictEqual(g.playCard(0, { pcIndex: 0 }).ok, true);
  assert.strictEqual(g.state.players[1].pcs[0].status, 'normal');
});
test('SQLインジェクションは通常FWを貫通し、WAFなら完全防御（0ダメージ）', () => {
  const g = setup(['sql_injection', 'sql_injection'], ['firewall', 'waf']);
  g.state.players[1].ap = 4;
  // 1回目：FWで防御しても貫通して3ダメージ＋山札の情報を取得
  g.playCard(0, { targetType: 'server' });
  g.playCard(0); // firewall
  assert.strictEqual(g.state.players[1].hp, 7);
  assert.strictEqual(g.state.players[1].shield, 2); // 貫通したのでFWは消費されない
  assert.ok(g.state.players[0].intel.length > 0);
  // 2回目：WAFで完全ブロック（0ダメージ）
  g.state.players[0].ap = 6;
  g.playCard(0, { targetType: 'server' });
  g.playCard(0); // waf
  assert.strictEqual(g.state.players[1].hp, 7);
});
test('DDoS攻撃で次ターンの回復APが減少し、ランサムウェアは乗っ取りPCから横展開ボーナス', () => {
  const g = setup(['ddos', 'ransomware'], []);
  g.playCard(0, { targetType: 'server' }); g.pass();
  assert.strictEqual(g.state.players[1].hp, 7);
  assert.strictEqual(g.state.players[1].overload, 2);
  g.endTurn();
  assert.strictEqual(g.state.players[1].ap, 4); // 6 - 2 = 4
  g.endTurn();
  // P2のPCを乗っ取り状態にしてランサムウェア → 3+2=5ダメージ＆FW貫通
  g.state.players[1].pcs[0].status = 'hijacked';
  g.state.players[1].shield = 2;
  g.playCard(0, { targetType: 'server' }); g.pass();
  assert.strictEqual(g.state.players[1].hp, 2); // 7 - 5 = 2
});
test('ランダムイベントでメールが届き、正規メールは報酬・詐欺メールはペナルティ', () => {
  // 必ずランダムメールが届き(0.1 < 0.6)、legit_card(0.1 < 0.24)になる乱数
  const g = new SBC.Game({ rng: () => 0.1 });
  g.state.players[0].hand = ['brute_force'];
  g.state.players[1].hand = [];
  g.endTurn();
  assert.strictEqual(g.state.players[1].inbox.length, 1);
  const mail = g.state.players[1].inbox[0];
  assert.strictEqual(mail.safe, true);
  assert.strictEqual(g.openMail(mail.uid).ok, true);
  assert.strictEqual(g.state.players[1].hand.length, 1); // カード1枚獲得

  // 詐欺メール（AP減少）
  const scam = SBC.Mail.create('scam_ap', { source: 'random' });
  g.state.players[1].inbox.push(scam);
  const apBefore = g.state.players[1].ap;
  assert.strictEqual(g.openMail(scam.uid).ok, true);
  assert.strictEqual(g.state.players[1].ap, apBefore - 2);
});
test('フィッシング＆ソーシャルエンジニアリングで相手へメール送信・メール解析で判別・削除回避', () => {
  const g = setup(['phishing', 'social_eng'], ['mail_scan', 'brute_force']);
  assert.strictEqual(g.playCard(0).ok, true); // phishing送信
  assert.strictEqual(g.playCard(0).ok, true); // social_eng送信
  assert.strictEqual(g.state.players[1].inbox.length, 2);
  g.endTurn();

  // P2が1通目（フィッシング）をメール解析で確認してから削除（被害ゼロ！）
  const phishMail = g.state.players[1].inbox[0];
  assert.strictEqual(phishMail.inspected, false);
  assert.strictEqual(g.playCard(0, { mailUid: phishMail.uid }).ok, true);
  assert.strictEqual(phishMail.inspected, true);
  assert.strictEqual(phishMail.safe, false);
  assert.strictEqual(g.deleteMail(phishMail.uid).ok, true);
  assert.strictEqual(g.state.players[1].pcs[0].status, 'normal');

  // 2通目（ソーシャルエンジニアリング）を開いてしまう → AP-2＆手札漏洩
  const seMail = g.state.players[1].inbox[0];
  const apBefore = g.state.players[1].ap;
  assert.strictEqual(g.openMail(seMail.uid).ok, true);
  assert.strictEqual(g.state.players[1].ap, apBefore - 2);
  assert.ok(g.state.players[0].intel.length > 0);
});
test('すべての新イベントに説明文がある', () => {
  const g = setup(['summon_pc', 'phishing', 'ddos', 'sql_injection'], ['mail_scan', 'waf']);
  g.playCard(0, { mode: 'add' });
  g.playCard(0); // phishing
  g.playCard(0, { targetType: 'server' }); g.pass(); // ddos
  g.endTurn();
  const m = g.state.players[1].inbox[0];
  g.playCard(0, { mailUid: m.uid }); // mail_scan
  g.openMail(m.uid); // phishing被害
  g.state.events.forEach((e) => {
    assert.ok(SBC.Describe.lines(e, 0).length > 0, e.type);
    assert.ok(SBC.Describe.lines(e, 1).length > 0, e.type);
    assert.ok(SBC.Describe.title(e) !== e.type, e.type);
  });
});

console.log('[13] ボードゲーム要素：CENTRAL SERVER（4施設・ハニーポット・過去ログ調査・カード交換）');
test('データベース：情報カード取得(AP2)・相手調査(AP2)・特殊情報保存(AP2)', () => {
  const g = setup([], ['firewall']);
  g.state.players[1].shield = 2;
  assert.strictEqual(g.centralAction('db_get_info').ok, true);
  assert.strictEqual(g.state.players[0].ap, 4);
  assert.ok(g.state.players[0].hand.includes('intel_card'));
  assert.strictEqual(g.centralAction('db_investigate').ok, true);
  assert.strictEqual(g.state.players[0].ap, 2);
  assert.ok(g.state.players[0].intel[0].includes('FW待機'));
  assert.strictEqual(g.centralAction('db_save_special').ok, true);
  assert.strictEqual(g.state.players[0].ap, 0);
  assert.strictEqual(g.state.central.savedInfo[0].length, 2); // 調査データ＋保存データ
});
test('カード保管庫：特定カード検索は『カード検索』カード(AP2)が必須・不要カード交換(AP2)', () => {
  const g = setup(['mail_scan', 'card_search'], []);
  // カード検索カードがなければ使えない
  const gNoCard = setup(['mail_scan'], []);
  assert.strictEqual(gNoCard.centralAction('vault_search', { cardType: 'defense' }).ok, false);
  // 『カード検索』カードを使って防御カードを検索
  assert.strictEqual(g.centralAction('vault_search', { cardType: 'defense' }).ok, true);
  assert.strictEqual(g.state.players[0].ap, 4);
  const searched = g.state.players[0].hand[1];
  assert.strictEqual(SBC.CARDS[searched].type, 'defense');
  const handCountBefore = g.state.players[0].hand.length;
  assert.strictEqual(g.centralAction('vault_exchange', { handIndex: 0 }).ok, true);
  assert.strictEqual(g.state.players[0].ap, 2);
  assert.strictEqual(g.state.players[0].hand.length, handCountBefore);
});
test('受信メールは相手のターン中や防御タイミング中でもいつでも開ける・削除できる', () => {
  const g = setup(['brute_force'], []);
  const m1 = SBC.Mail.create('legit_ap', { source: 'random' });
  const m2 = SBC.Mail.create('scam_ap', { source: 'random' });
  g.state.players[0].inbox.push(m1, m2);
  g.endTurn(); // 相手のターン中（current === 1）
  assert.strictEqual(g.openMail(m1.uid, 0).ok, true);
  assert.strictEqual(g.deleteMail(m2.uid, 0).ok, true);
  assert.strictEqual(g.state.players[0].inbox.length, 0);
});
test('情報分析室：情報分析で弱点特定(+2＆FW貫通)・過去ログ調査(AP2)・攻撃痕跡解析(AP2)', () => {
  const g = setup(['brute_force'], ['firewall', 'summon_pc']);
  g.endTurn(); // P2ターン
  g.playCard(0); // P2がFW展開
  g.playCard(0, { mode: 'add' }); // P2がPC召喚
  g.endTurn(); // P1ターン（AP 6）
  // 過去ログ調査（AP2）でP2の隠れた行動を暴く
  assert.strictEqual(g.centralAction('analysis_logs').ok, true);
  assert.strictEqual(g.state.players[0].ap, 4);
  assert.ok(g.state.players[0].intel[0].includes('PC召喚・入替'));
  // データベースで情報カード取得(AP2) → 次ターン情報分析室で分析(AP2) → 弱点特定でFW貫通＋2ダメージ
  assert.strictEqual(g.centralAction('db_get_info').ok, true);
  g.endTurn(); g.endTurn();
  assert.strictEqual(g.centralAction('analysis_intel').ok, true);
  assert.strictEqual(g.state.players[0].weaknessFound, true);
  // ブルートフォース(2) + 弱点特定(+2＆FW貫通) = 4ダメージ！
  g.playCard(0, { targetType: 'server' }); g.pass();
  assert.strictEqual(g.state.players[1].hp, 6);
  // 攻撃痕跡の調査(AP2)でFW+1＆DB保存
  assert.strictEqual(g.centralAction('analysis_traces').ok, true);
  assert.strictEqual(g.state.players[0].shield, 1);
});
test('セキュリティ管理室：ハニーポットはカード(AP3)で設置・相手の施設アクセスを検知＆AP-1／不正アクセス検知で無力化／中央防御強化で調査ブロック', () => {
  const g = setup(['honeypot', 'honeypot'], []);
  // カードがなければハニーポット設置不可
  const gNoCard = setup([], []);
  assert.strictEqual(gNoCard.centralAction('sec_honeypot').ok, false);
  // P1が『ハニーポット』カード(AP3)＆中央防御強化(AP2)
  assert.strictEqual(g.playCard(0).ok, true);
  assert.strictEqual(g.state.players[0].ap, 3); // 6 - 3 = 3
  assert.strictEqual(g.centralAction('sec_fortify').ok, true);
  assert.strictEqual(g.state.players[0].ap, 1); // 3 - 2 = 1
  assert.strictEqual(g.state.central.honeypots[0], 1);
  assert.strictEqual(g.state.central.defense[0], 1);
  g.endTurn(); // P2ターン（AP6）
  // P2がデータベース調査(AP2)を試みる → P1のハニーポット発動(AP-1＆P1へ通知)＋P1の中央防御で調査ブロック！
  assert.strictEqual(g.centralAction('db_investigate').ok, true);
  assert.strictEqual(g.state.players[1].ap, 3); // 6 - 2(調査) - 1(ハニーポット)
  assert.strictEqual(g.state.central.honeypots[0], 0);
  assert.strictEqual(g.state.central.defense[0], 0);
  assert.ok(g.state.players[0].intel[0].includes('ハニーポット検知'));
  // P1が2枚目の『ハニーポット』カードを設置 → P2が「不正アクセス検知」で安全に無力化
  g.endTurn();
  assert.strictEqual(g.playCard(0).ok, true);
  g.endTurn();
  assert.strictEqual(g.centralAction('sec_detect').ok, true);
  assert.strictEqual(g.state.central.honeypots[0], 0);
  assert.strictEqual(g.state.players[1].ap, 4); // 罠解除時はAPペナルティを受けない
});
test('すべてのCENTRAL SERVERイベントに説明文がある', () => {
  const g = setup(['honeypot', 'brute_force'], ['card_search', 'firewall']);
  g.playCard(0); // honeypot (AP3)
  g.centralAction('sec_fortify'); // AP2
  g.endTurn();
  g.centralAction('db_investigate');
  g.centralAction('sec_detect');
  g.endTurn();
  g.centralAction('db_get_info');
  g.centralAction('analysis_intel');
  g.centralAction('analysis_logs');
  g.endTurn();
  g.playCard(0, { cardType: 'attack' }); // card_search (AP2)
  g.centralAction('vault_exchange', { handIndex: 0 });
  g.endTurn();
  g.centralAction('analysis_traces');
  g.state.events.forEach((e) => {
    assert.ok(SBC.Describe.lines(e, 0).length > 0, e.type);
    assert.ok(SBC.Describe.lines(e, 1).length > 0, e.type);
    assert.ok(SBC.Describe.title(e, 0) !== e.type, e.type);
  });
});

console.log('[14] フィールド設置カードシステム（TCG方式）');
test('ファイアウォールはフィールドに設置され、ダメージ軽減後に使用済み置き場へ移動する', () => {
  const g = setup(['malware'], ['firewall']);
  g.endTurn(); // P2ターン
  assert.strictEqual(g.playCard(0).ok, true); // P2がFW設置
  assert.strictEqual(g.state.players[1].field.length, 1);
  assert.strictEqual(g.state.players[1].discard.length, 0);
  const placed = g.state.players[1].field[0];
  assert.strictEqual(placed.cardId, 'firewall');
  assert.strictEqual(placed.owner, 1);
  assert.strictEqual(placed.active, true);
  assert.strictEqual(placed.faceUpForOwner, true);
  assert.strictEqual(placed.faceDownToOpponent, true);
  g.endTurn(); // P1ターン：マルウェア3ダメージ → FWで2軽減し1ダメージ → FWは使用済みへ
  g.playCard(0, { targetType: 'server' }); g.pass();
  assert.strictEqual(g.state.players[1].hp, 9);
  assert.strictEqual(g.state.players[1].field.length, 0);
  assert.deepStrictEqual(g.state.players[1].discard, ['firewall']);
});
test('SQLインジェクションに貫通されたファイアウォールは消費されずフィールドに留まり、WAFは消費されて使用済みへ', () => {
  const g = setup(['sql_injection', 'sql_injection'], ['firewall', 'waf']);
  g.endTurn();
  g.playCard(0); // FW設置
  g.endTurn();
  g.playCard(0, { targetType: 'server' }); g.pass(); // SQLiがFW貫通 → FWはフィールドに残る
  assert.strictEqual(g.state.players[1].field.length, 1);
  assert.strictEqual(g.state.players[1].field[0].cardId, 'firewall');
  // 2回目：WAFで防御 → WAFがSQLi完全ブロックして使用済みへ、FWはまだフィールドに残る
  g.state.players[1].ap = 2;
  g.playCard(0, { targetType: 'server' });
  g.playCard(0); // WAF
  assert.strictEqual(g.state.players[1].field.length, 1);
  assert.strictEqual(g.state.players[1].field[0].cardId, 'firewall');
  assert.deepStrictEqual(g.state.players[1].discard, ['waf']);
});
test('攻撃・回復・カウンターはフィールドに残らず使用済み置き場へ移動する', () => {
  const g = setup(['brute_force', 'backup'], ['counter_program']);
  g.state.players[1].ap = 2;
  g.playCard(0, { targetType: 'server' }); // brute_force
  g.playCard(0);                           // counter_program
  g.playCard(0);                           // backup
  assert.strictEqual(g.state.players[0].field.length, 0);
  assert.strictEqual(g.state.players[1].field.length, 0);
  assert.deepStrictEqual(g.state.players[0].discard, ['brute_force', 'backup']);
  assert.deepStrictEqual(g.state.players[1].discard, ['counter_program']);
});
test('ハニーポットはフィールド設置管理され、発動後に使用済み置き場へ移動する', () => {
  const g = setup(['honeypot'], []);
  g.playCard(0);
  assert.strictEqual(g.state.players[0].field.length, 1);
  assert.strictEqual(g.state.players[0].field[0].cardId, 'honeypot');
  assert.strictEqual(g.state.players[0].discard.length, 0);
  g.endTurn();
  g.centralAction('db_get_info'); // P1のハニーポット発動
  assert.strictEqual(g.state.players[0].field.length, 0);
  assert.deepStrictEqual(g.state.players[0].discard, ['honeypot']);
});

console.log('[15] 調査で見つかった不具合の再発防止');
test('バックアップ：過負荷で減ったAPを取り戻す', () => {
  const g = setup(['ddos'], ['backup']);
  g.playCard(0); g.pass(); g.endTurn();
  const p = g.state.players[1];
  assert.strictEqual(p.ap, 4); // 6 − 過負荷2
  g.playCard(0);
  assert.strictEqual(p.ap, 4); // 4 − 2（カード） + 2（取り戻した分）
  assert.strictEqual(g.state.events[g.state.events.length - 1].apRestored, 2);
});
test('CPUのカード取得・カード取得カード・情報カードの保存も、ハニーポットに検知される', () => {
  let g = setup(['honeypot'], []);
  g.playCard(0); g.endTurn();
  SBC.AI.perform(g, SBC.AI.decide(g, 1));
  assert.strictEqual(g.state.central.honeypots[0], 0);
  ['acquire', 'intel_card'].forEach((id) => {
    g = setup(['honeypot'], [id]);
    g.playCard(0); g.endTurn(); g.playCard(0);
    assert.strictEqual(g.state.central.honeypots[0], 0, id);
  });
});
test('防御タイミング中に施設の操作をしても、防御側のカードは使われない', () => {
  const g = setup(['brute_force', 'honeypot'], ['counter_program']);
  g.playCard(0);
  assert.strictEqual(g.centralAction('sec_honeypot').ok, false);
  assert.strictEqual(g.state.players[1].hand.length, 1);
  assert.strictEqual(g.state.phase, 'response');
});
test('カード交換：情報カードは山札に混ざらず、戻したカードをすぐ引き直さない', () => {
  let g = setup(['intel_card'], []);
  g.centralAction('vault_exchange', { handIndex: 0 });
  assert.strictEqual(g.state.deck.indexOf('intel_card'), -1);
  assert.deepStrictEqual(g.state.players[0].discard, ['intel_card']);
  g = setup(['waf'], []);
  g.state.deck = ['ddos'];
  g.centralAction('vault_exchange', { handIndex: 0 });
  assert.deepStrictEqual(g.state.players[0].hand, ['ddos']);
  assert.deepStrictEqual(g.state.deck, ['waf']);
});
test('APを増やすメールで、残りAPが減ることはない（PCを乗っ取られた直後）', () => {
  const g = setup([], []);
  const p = g.state.players[0];
  p.pcs[0].status = 'hijacked'; // 最大APは4、残りは6
  SBC.AP.gain(p, 2);
  assert.strictEqual(p.ap, 6);
});
test('手札が漏れた本人には、何が漏れたか表示される（相手の行動として隠さない）', () => {
  const g = setup(['social_eng'], ['waf']);
  g.playCard(0);
  g.openMail(g.state.players[1].inbox[0].uid, 1);
  const ev = g.state.events[g.state.events.length - 1];
  assert.strictEqual(ev.type, 'intelGained');
  assert.strictEqual(SBC.Describe.isHidden(ev, 1), false);
  assert.match(SBC.Describe.lines(ev, 1).join(), /WAF/);
});
test('攻撃を受けた側に、攻撃の名前と防ぎ方が表示される', () => {
  const g = setup(['sql_injection'], []);
  g.playCard(0);
  const text = SBC.Describe.lines(g.state.events[g.state.events.length - 1], 1).join();
  assert.match(text, /SQLインジェクション/);
  assert.match(text, /WAF/);
});
test('CPU：設置済みのWAF・FWで防げる攻撃には、手札の防御カードを使わない', () => {
  const g = setup(['sql_injection'], ['waf', 'waf', 'counter_program']);
  g.endTurn(); g.playCard(0); g.endTurn();
  g.playCard(0);
  assert.strictEqual(SBC.AI.decide(g, 1).type, 'pass');
});
test('過去のイベントを見ている間に新しいイベントが起きたら、そちらの表示に切り替わる', () => {
  const evs = [{ id: 0 }];
  const none = () => {};
  const pb = new SBC.Playback(() => evs, { show: none, review: none, idle: none, changed: none }, { set: none, clear: none });
  pb.sync(); pb.finished(0); pb.next(0); pb.back();
  assert.strictEqual(pb.isReviewing(), true);
  evs.push({ id: 1 }); pb.sync();
  assert.strictEqual(pb.isReviewing(), false);
  assert.strictEqual(pb.showing, 1);
});

console.log(`\n${passed} 件成功` + (process.exitCode ? '（失敗あり）' : ''));
