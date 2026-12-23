// =============================================================
// field.js — フィールド設置カードの管理（設置状態とカード効果の分離）
//
// カードの「所有者・設置場所・表裏の状態・効果の有効状態」を一元管理する。
// 実際の数値計算（hp.js / ap.js / effects.js）には触れず、
// フィールド設置・有効状態管理・使用済み置き場への移動のみを受け持つ。
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Field = (function () {
  var nextUid = 1;

  // カード種別がフィールド設置型かどうか
  function isDeployable(cardDef) {
    if (!cardDef || !cardDef.effect) return false;
    var k = cardDef.effect.kind;
    return k === 'shield' || k === 'waf' || k === 'honeypot';
  }

  // 設置場所の種別
  function zoneFor(cardDef) {
    if (!cardDef || !cardDef.effect) return 'field';
    return cardDef.effect.kind === 'honeypot' ? 'central_security' : 'field';
  }

  // プレイヤーのフィールドにカードを設置する
  // 表裏管理：ownerには表向き、相手には裏向き（faceDownToOpponent: true）
  function place(player, cardId) {
    var def = SBC.CARDS[cardId];
    var entry = {
      uid: nextUid++,
      cardId: cardId,
      owner: player.index,
      zone: zoneFor(def),
      kind: def.effect.kind,
      amount: def.effect.amount || 0,
      faceUpForOwner: true,
      faceDownToOpponent: true,
      active: true
    };
    player.field.push(entry);
    return entry;
  }

  // 指定した効果種別の設置カードをすべて無効化してフィールドから取り除き、使用済み置き場へ移す
  function consumeByKind(player, kind) {
    var removed = [];
    var remain = [];
    player.field.forEach(function (entry) {
      if (entry.active && entry.kind === kind) {
        entry.active = false;
        player.discard.push(entry.cardId);
        removed.push(entry);
      } else {
        remain.push(entry);
      }
    });
    player.field = remain;
    return removed;
  }

  // 指定した効果種別の設置カードを1枚だけ無効化して使用済み置き場へ移す（ハニーポット発動など）
  function consumeOneByKind(player, kind) {
    for (var i = 0; i < player.field.length; i++) {
      var entry = player.field[i];
      if (entry.active && entry.kind === kind) {
        entry.active = false;
        player.field.splice(i, 1);
        player.discard.push(entry.cardId);
        return entry;
      }
    }
    return null;
  }

  function clone(entry) {
    return {
      uid: entry.uid,
      cardId: entry.cardId,
      owner: entry.owner,
      zone: entry.zone,
      kind: entry.kind,
      amount: entry.amount,
      faceUpForOwner: entry.faceUpForOwner,
      faceDownToOpponent: entry.faceDownToOpponent,
      active: entry.active
    };
  }

  function resetCounter() { nextUid = 1; }

  return {
    isDeployable: isDeployable,
    zoneFor: zoneFor,
    place: place,
    consumeByKind: consumeByKind,
    consumeOneByKind: consumeOneByKind,
    clone: clone,
    resetCounter: resetCounter
  };
})();
