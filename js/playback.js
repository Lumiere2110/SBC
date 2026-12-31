// =============================================================
// playback.js — イベントの再生係（ステップ進行）
//
// game.state.events に積まれたイベントを、1つずつ順番に画面へ渡す。
// ・「次へ」で1つ進む。演出中（busy）や、表示中と違うイベントへの「次へ」は無視する
//   → 連打してもイベントが飛ばされたり二重に進んだりしない。
// ・「戻る」は過去のイベントの説明を見るだけ。ゲームの状態は巻き戻さない。
// ・速度：manual（次へを押すまで待つ）/ normal（数秒待って自動）/ fast（短く待って自動）
// ここは画面（DOM）にも、ゲームの計算にも触らない。表示は ui.js が受け持つ。
//
// 画面側に渡すコールバック（hooks）
//   show(event, { replay })  … イベントを表示する。演出が終わったら finished(event.id) を呼ぶこと
//   review(event)            … 過去のイベントの説明を表示する
//   idle()                   … 再生するイベントがなくなった
//   changed()                … ボタンの状態などを描き直す
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.SPEEDS = {
  manual: { label: '手動', wait: null },   // 「次へ」を押すまで進まない
  normal: { label: '標準', wait: 2500 },   // 演出のあと2.5秒待って次へ
  fast:   { label: '高速', wait: 700 }     // 演出のあと0.7秒待って次へ
};

SBC.Playback = function (getEvents, hooks, timers) {
  this.getEvents = getEvents;
  this.hooks = hooks;
  // テストで差し替えられるようにタイマーを受け取る
  this.timers = timers || { set: function (f, ms) { return setTimeout(f, ms); }, clear: function (t) { clearTimeout(t); } };
  this.speed = 'manual';
  this.reset();
};

SBC.Playback.prototype = {
  reset: function () {
    this.cancelTimer();
    this.acked = -1;      // ここまでのイベントは見終わった（index）
    this.showing = null;  // いま表示中のイベントの index（null = 再生していない）
    this.reviewing = null;// 「戻る」で見ている過去のイベントの index（null = 見ていない）
    this.busy = false;    // 演出の再生中
    this.paused = false;  // モーダル表示中などの一時停止
    this.timer = null;
  },

  isPlaying: function () { return this.showing !== null; },
  isReviewing: function () { return this.reviewing !== null; },

  // ゲームの操作のあとに呼ぶ：まだ見ていないイベントがあれば再生を始める
  sync: function () {
    if (this.showing === null && this.acked < this.getEvents().length - 1) {
      this.reviewing = null; // 過去を見ている途中でも、新しいイベントの表示に切り替える
      this.showEvent(this.acked + 1, false);
    }
  },

  showEvent: function (index, replay) {
    this.showing = index;
    this.busy = true;
    this.hooks.show(this.getEvents()[index], { replay: replay });
  },

  // 画面側から：演出が終わった
  finished: function (id) {
    if (this.showing !== id) return; // 古い演出の終了通知は無視
    this.busy = false;
    this.scheduleAuto();
    this.hooks.changed();
  },

  // 「次へ」。token は「次へ」を押したときに表示していたイベントの index
  next: function (token) {
    var events = this.getEvents();
    if (this.reviewing !== null) {
      // 過去のイベントを見ている → 1つ新しいほうへ
      if (token !== this.reviewing) return false;
      this.reviewing++;
      if (this.showing !== null && this.reviewing >= this.showing) {
        this.reviewing = null;
        this.showEvent(this.showing, true); // 表示中だったイベントに戻る（演出はやり直さない）
      } else if (this.showing === null && this.reviewing > this.acked) {
        this.reviewing = null;
        this.hooks.idle();
      } else {
        this.hooks.review(events[this.reviewing]);
      }
      return true;
    }
    if (this.showing === null || token !== this.showing || this.busy) return false;
    this.cancelTimer();
    this.acked = this.showing;
    this.showing = null;
    if (this.acked < events.length - 1) this.showEvent(this.acked + 1, false);
    else this.hooks.idle();
    return true;
  },

  // 「戻る」：1つ前のイベントの説明を表示する（状態は戻さない）
  back: function () {
    var from = this.reviewing !== null ? this.reviewing : (this.showing !== null ? this.showing : this.acked + 1);
    if (from - 1 < 0) return false;
    this.cancelTimer();
    this.reviewing = from - 1;
    this.hooks.review(this.getEvents()[this.reviewing]);
    return true;
  },

  // 「次へ」が押せるか
  canNext: function () {
    if (this.reviewing !== null) return true;
    return this.showing !== null && !this.busy;
  },
  canBack: function () {
    var from = this.reviewing !== null ? this.reviewing : (this.showing !== null ? this.showing : this.acked + 1);
    return from - 1 >= 0;
  },
  // 「次へ」に渡す token
  token: function () {
    return this.reviewing !== null ? this.reviewing : this.showing;
  },

  setSpeed: function (speed) {
    this.speed = speed;
    this.cancelTimer();
    this.scheduleAuto();
  },

  setPaused: function (paused) {
    this.paused = !!paused;
    if (this.paused) this.cancelTimer();
    else this.scheduleAuto();
  },

  // 標準・高速のとき、演出が終わってから少し待って自動で次へ
  scheduleAuto: function () {
    var wait = SBC.SPEEDS[this.speed].wait;
    if (this.paused || wait === null || this.showing === null || this.busy || this.reviewing !== null) return;
    var self = this, token = this.showing;
    this.cancelTimer();
    this.timer = this.timers.set(function () { self.timer = null; self.next(token); }, wait);
  },

  cancelTimer: function () {
    if (this.timer) { this.timers.clear(this.timer); this.timer = null; }
  }
};
