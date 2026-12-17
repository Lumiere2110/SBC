// =============================================================
// logic.test.js — ゲームロジックの自動テスト（画面なしで動く）
// 実行：node tests/logic.test.js
// =============================================================
const path = require('path');
const assert = require('assert');

// ブラウザと同じ順番で読み込む
['config', 'cards', 'player', 'hp', 'ap', 'deck', 'effects', 'turn', 'victory', 'game']
  .forEach((f) => require(path.join(__dirname, '..', 'js', f + '.js')));
const SBC = globalThis.SBC;

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  OK  ' + name); }
  catch (e) { console.error('  NG  ' + name + '\n      ' + e.message); process.exitCode = 1; }
}

// 手札を決め打ちにしたゲームをつくる（テストを安定させるため）
function setup(hand0, hand1) {
  const g = new SBC.Game();
  g.state.players[0].hand = hand0.slice();
  g.state.players[1].hand = hand1.slice();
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
test('初期HP20・手番プレイヤーはAP6', () => {
  const g = new SBC.Game();
  assert.strictEqual(g.state.players[0].hp, 20);
  assert.strictEqual(g.state.players[1].hp, 20);
  assert.strictEqual(g.state.players[0].ap, 6);
});
test('APが足りないカードは使えない', () => {
  const g = setup(['strong_attack', 'strong_attack', 'basic_attack'], []);
  g.state.players[0].ap = 2;
  const r = g.playCard(0);
  assert.strictEqual(r.ok, false);
  assert.match(r.reason, /AP/);
});
test('回復はHP上限20を超えない', () => {
  const g = setup(['backup'], []);
  g.state.players[0].hp = 19;
  g.playCard(0);
  assert.strictEqual(g.state.players[0].hp, 20);
});

console.log('[3] ターン交代');
test('ターン終了で相手の番になり、APは6にリセット（加算しない）', () => {
  const g = setup([], []);
  g.state.deck.push('basic_attack'); // 引き分け判定にならないように
  g.state.players[1].ap = 4;          // 前のターンの残り
  g.endTurn();
  assert.strictEqual(g.state.current, 1);
  assert.strictEqual(g.state.turnNumber, 2);
  assert.strictEqual(g.state.players[1].ap, 6);
});

console.log('[4] 基本攻撃・強力攻撃');
test('基本攻撃：相手に2ダメージ、AP-2、使用済みへ', () => {
  const g = setup(['basic_attack'], []);
  g.playCard(0);
  assert.strictEqual(g.state.phase, 'response');
  g.pass();
  assert.strictEqual(g.state.players[1].hp, 18);
  assert.strictEqual(g.state.players[0].ap, 4);
  assert.deepStrictEqual(g.state.players[0].hand, []);
  assert.deepStrictEqual(g.state.players[0].discard, ['basic_attack']);
});
test('強力攻撃：相手に4ダメージ、AP-3', () => {
  const g = setup(['strong_attack'], []);
  g.playCard(0); g.pass();
  assert.strictEqual(g.state.players[1].hp, 16);
  assert.strictEqual(g.state.players[0].ap, 3);
});

console.log('[5] 防御・カウンター');
test('ファイアウォール（自分のターンに設置）：次の攻撃を2軽減し、効果は1回で消える', () => {
  const g = setup(['basic_attack', 'strong_attack'], ['firewall']);
  g.state.current = 1; g.state.players[1].ap = 6;
  g.playCard(0); // P2がファイアウォールを設置
  assert.strictEqual(g.state.players[1].shield, 2);
  g.state.current = 0;
  g.playCard(1); g.pass(); // 強力攻撃4 → 2
  assert.strictEqual(g.state.players[1].hp, 18);
  assert.strictEqual(g.state.players[1].shield, 0);
  g.playCard(0); g.pass(); // 基本攻撃2 → そのまま
  assert.strictEqual(g.state.players[1].hp, 16);
});
test('ファイアウォール（攻撃を受けたときに使用）：その攻撃を2軽減、防御側のAPを消費', () => {
  const g = setup(['strong_attack'], ['firewall']);
  g.state.players[1].ap = 3;
  g.playCard(0);
  assert.strictEqual(g.checkCard(1, 0), null);
  g.playCard(0);
  assert.strictEqual(g.state.players[1].hp, 18);
  assert.strictEqual(g.state.players[1].ap, 1);
  assert.strictEqual(g.state.phase, 'main');
});
test('反撃プログラム：攻撃を防ぎ、相手に1ダメージ', () => {
  const g = setup(['strong_attack'], ['counter_program']);
  g.state.players[1].ap = 2;
  g.playCard(0); g.playCard(0);
  assert.strictEqual(g.state.players[1].hp, 20);
  assert.strictEqual(g.state.players[0].hp, 19);
});
test('反撃プログラムは自分のターンには使えない', () => {
  const g = setup(['counter_program'], []);
  assert.match(g.checkCard(0, 0), /攻撃を受けたとき/);
});
test('バックアップ・攻撃カードは防御タイミングには使えない', () => {
  const g = setup(['basic_attack'], ['backup', 'basic_attack']);
  g.state.players[1].ap = 6;
  g.playCard(0);
  assert.ok(g.checkCard(1, 0));
  assert.ok(g.checkCard(1, 1));
});
test('攻撃1回につき防御・カウンターは1回だけ', () => {
  const g = setup(['basic_attack'], ['firewall', 'firewall']);
  g.state.players[1].ap = 6;
  g.playCard(0); g.playCard(0);
  assert.strictEqual(g.state.phase, 'main');       // 1回使った時点で攻撃は確定
  assert.strictEqual(g.state.players[1].hand.length, 1);
  assert.strictEqual(g.state.players[1].hp, 20);   // 2-2=0ダメージ
});
test('防御タイミング中は攻撃側は行動・ターン終了できない', () => {
  const g = setup(['basic_attack', 'basic_attack'], []);
  g.playCard(0);
  assert.strictEqual(g.endTurn().ok, false);
  assert.strictEqual(g.accessServer().ok, false);
});
test('防御側のAPが0なら防御カードは使えない', () => {
  const g = setup(['basic_attack'], ['firewall']);
  g.state.players[1].ap = 0;
  g.playCard(0);
  assert.match(g.checkCard(1, 0), /AP/);
});

console.log('[6] 中央サーバーからのカード取得');
test('アクセス：AP-2で1枚取得、山札が1枚減る、ログは本人だけにカード名', () => {
  const g = setup([], []);
  const before = g.state.deck.length;
  g.accessServer();
  assert.strictEqual(g.state.players[0].ap, 4);
  assert.strictEqual(g.state.players[0].hand.length, 1);
  assert.strictEqual(g.state.deck.length, before - 1);
  const last = g.state.logs[g.state.logs.length - 1];
  assert.strictEqual(last.secretFor, 0);
  assert.ok(!last.text.includes('『'));
});
test('カード取得カードでも1枚取得できる', () => {
  const g = setup(['acquire'], []);
  g.playCard(0);
  assert.strictEqual(g.state.players[0].hand.length, 1);
  assert.strictEqual(g.state.players[0].ap, 4);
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
  const g = setup(['strong_attack'], []);
  g.state.players[1].hp = 3;
  g.playCard(0); g.pass();
  assert.strictEqual(g.state.winner, 0);
  assert.strictEqual(g.state.phase, 'over');
  assert.strictEqual(g.endTurn().ok, false);
});
test('反撃プログラムで攻撃側が倒れることもある', () => {
  const g = setup(['basic_attack'], ['counter_program']);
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
  const g = setup(['strong_attack'], []);
  g.state.players[1].hp = 1;
  g.playCard(0); g.pass();
  g.reset();
  assert.strictEqual(g.state.winner, null);
  assert.strictEqual(g.state.players[1].hp, 20);
  assert.strictEqual(g.state.current, 0);
});

console.log('[8] ランダム対戦を最後まで回す（エラーが出ないか）');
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
        assert.ok(pl.ap >= 0 && pl.ap <= 6, 'APが範囲外');
        assert.ok(pl.hp <= 20, 'HPが上限超え');
      });
    }
  }
});

console.log(`\n${passed} 件成功` + (process.exitCode ? '（失敗あり）' : ''));
