// =============================================================
// central.js — CENTRAL SERVER（共有施設）のデータとアクション定義
//
// 4つの共有施設領域：
//   1. database（データベース）      : 情報カード取得(AP2) / 相手調査(AP2) / 特殊情報保存(AP2)
//   2. vault（カード保管庫）         : カードを引く(AP2) / 不要カード交換(AP2)
//                                      ※「特定カードを探す」は『カード検索』カード(AP2)で使用
//   3. analysis（情報分析室）        : 情報カード分析(AP2) / 過去ログ調査(AP2) / 攻撃痕跡調査(AP2)
//   4. security（セキュリティ管理室）: 不正アクセス検知(AP2) / 中央防御強化(AP2)
//                                      ※「ハニーポット設置」は『ハニーポット』カード(AP3)で使用
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Central = (function () {
  var ROOMS = [
    {
      id: 'database',
      name: 'データベース',
      icon: '🗄',
      desc: '情報カード取得・相手調査・特殊情報保存',
      actions: [
        {
          id: 'db_get_info',
          label: '情報カード取得',
          cost: 2,
          desc: '『情報カード』を1枚取得（情報分析室で分析すると強力）。'
        },
        {
          id: 'db_investigate',
          label: '相手情報を調査',
          cost: 2,
          desc: '相手の待機防御・手札1枚を調査（相手の中央防御でブロック可）。'
        },
        {
          id: 'db_save_special',
          label: '特殊情報を保存',
          cost: 2,
          desc: '脆弱性プロファイルをDB保存（情報分析室で使用可能）。'
        }
      ]
    },
    {
      id: 'vault',
      name: 'カード保管庫',
      icon: '📦',
      desc: 'ドロー・カード交換（※特定検索はカード使用）',
      actions: [
        {
          id: 'vault_draw',
          label: 'カードを引く',
          cost: 2,
          desc: '山札からカードを1枚取得。'
        },
        {
          id: 'vault_search',
          label: '特定カード検索',
          cost: 2,
          requiresCard: 'card_search',
          desc: '手札の『カード検索』カードを使い、種類を指定して山札から1枚取得。'
        },
        {
          id: 'vault_exchange',
          label: 'カードを交換',
          cost: 2,
          desc: '手札1枚を山札に戻し、新しく1枚引き直す。'
        }
      ]
    },
    {
      id: 'analysis',
      name: '情報分析室',
      icon: '🔬',
      desc: '情報分析・過去ログ調査・攻撃痕跡解析',
      actions: [
        {
          id: 'analysis_intel',
          label: '情報分析',
          cost: 2,
          desc: '情報カード／DB情報を分析。相手防御暴露＋メール全スキャン＋次攻撃+2＆FW貫通。'
        },
        {
          id: 'analysis_logs',
          label: '過去ログ調査',
          cost: 2,
          desc: '非公開になっている相手の過去行動（直近3件）を調査。'
        },
        {
          id: 'analysis_traces',
          label: '攻撃痕跡調査',
          cost: 2,
          desc: '攻撃痕跡を解析しDB保存＋自ネットワークFW+1。'
        }
      ]
    },
    {
      id: 'security',
      name: 'セキュリティ管理室',
      icon: '🛡',
      desc: 'ハニーポット・不正検知・中央防御強化',
      actions: [
        {
          id: 'sec_honeypot',
          label: 'ハニーポット設置',
          cost: 3,
          requiresCard: 'honeypot',
          desc: '手札の『ハニーポット』カード（AP3）を使い、相手の施設アクセスを監視＆AP-1。'
        },
        {
          id: 'sec_detect',
          label: '不正アクセス検知',
          cost: 2,
          desc: '相手のハニーポットを解除し、相手の施設アクセス履歴を確認。'
        },
        {
          id: 'sec_fortify',
          label: '中央防御を強化',
          cost: 2,
          desc: '相手のDB／ログ調査を1回ブロック（最大Lv.2）＋自FW+1。'
        }
      ]
    }
  ];

  var ACTION_MAP = {};
  ROOMS.forEach(function (room) {
    room.actions.forEach(function (act) {
      ACTION_MAP[act.id] = {
        id: act.id,
        roomId: room.id,
        roomName: room.name,
        label: act.label,
        cost: act.cost,
        requiresCard: act.requiresCard || null,
        desc: act.desc
      };
    });
  });

  function createState() {
    return {
      honeypots: [0, 0],
      defense: [0, 0],
      savedInfo: [[], []],
      accessHistory: [],
      traces: [],
      nextInfoId: 1
    };
  }

  function snapshot(c) {
    return {
      honeypots: c.honeypots.slice(),
      defense: c.defense.slice(),
      savedInfo: c.savedInfo.map(function (list) {
        return list.map(function (item) {
          return { uid: item.uid, label: item.label, detail: item.detail };
        });
      }),
      accessHistoryCount: c.accessHistory.length,
      traceCount: c.traces.length
    };
  }

  return {
    ROOMS: ROOMS,
    ACTIONS: ACTION_MAP,
    createState: createState,
    snapshot: snapshot
  };
})();
