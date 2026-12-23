// =============================================================
// central.js — CENTRAL SERVER（共有施設）のデータとアクション定義
//
// 4つの共有施設領域（各アクションは基本 AP 2）：
//   1. database（データベース）   : 情報カード取得 / 相手情報調査 / 特殊情報保存
//   2. vault（カード保管庫）      : カードを引く / 特定カードを探す / 不要カード交換
//   3. analysis（情報分析室）     : 情報カード分析 / 相手過去ログ調査 / 攻撃痕跡調査
//   4. security（セキュリティ管理室）: ハニーポット設置 / 不正アクセス検知 / 中央防御強化
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Central = (function () {
  var ROOMS = [
    {
      id: 'database',
      name: 'データベース',
      icon: '🗄',
      desc: '情報カードの取得・相手の調査・特殊情報の保存',
      actions: [
        {
          id: 'db_get_info',
          label: '情報カード取得',
          cost: 2,
          desc: 'データベースから『情報カード』を1枚取得して手札に加えます。情報分析室で分析すると強力な効果を発揮します。'
        },
        {
          id: 'db_investigate',
          label: '相手の情報を調査',
          cost: 2,
          desc: '相手の待機中防御（FW/WAF）・手札1枚を調査して取得します（相手が中央サーバー防御を強化中だと防がれます）。'
        },
        {
          id: 'db_save_special',
          label: '特殊情報を保存',
          cost: 2,
          desc: '特殊な戦術データ（脆弱性プロファイル）をデータベースに保存します。情報分析室で分析して攻撃強化に使えます。'
        }
      ]
    },
    {
      id: 'vault',
      name: 'カード保管庫',
      icon: '📦',
      desc: 'カード取得・種類指定検索・不要カードの交換',
      actions: [
        {
          id: 'vault_draw',
          label: 'カードを引く',
          cost: 2,
          desc: '山札からカードを1枚取得して手札に加えます。'
        },
        {
          id: 'vault_search',
          label: '特定カードを探す',
          cost: 2,
          desc: '種類（攻撃／防御／特殊行動）を指定して、山札から該当カードを1枚探し出して手札に加えます。'
        },
        {
          id: 'vault_exchange',
          label: '不要カードを交換',
          cost: 2,
          desc: '手札の不要なカード1枚を山札に戻し、新しく1枚引き直します。'
        }
      ]
    },
    {
      id: 'analysis',
      name: '情報分析室',
      icon: '🔬',
      desc: '情報カードの分析・過去ログ調査・攻撃痕跡の解析',
      actions: [
        {
          id: 'analysis_intel',
          label: '情報カードを分析',
          cost: 2,
          desc: '手札の『情報カード』またはDB保存済みの特殊情報を1件分析し、相手の防御＆手札を暴露＋自分の未解析メール全自動スキャン＋次の攻撃+2＆FW貫通！'
        },
        {
          id: 'analysis_logs',
          label: '過去ログを調査',
          cost: 2,
          desc: '通常は見えない相手の過去の行動ログ（直近3件）をフォレンジック調査して暴きます。'
        },
        {
          id: 'analysis_traces',
          label: '攻撃の痕跡を調査',
          cost: 2,
          desc: 'ネットワークに残された攻撃の痕跡を解析し、特殊情報としてDBに保存＋自分のネットワークFWを+1強化します。'
        }
      ]
    },
    {
      id: 'security',
      name: 'セキュリティ管理室',
      icon: '🛡',
      desc: 'ハニーポット設置・不正アクセス検知・中央サーバー防御強化',
      actions: [
        {
          id: 'sec_honeypot',
          label: 'ハニーポット設置',
          cost: 2,
          desc: 'CENTRAL SERVERに罠を設置。相手が施設へアクセスすると自動検知して通知し、相手のAPを1奪います（最大2個）。'
        },
        {
          id: 'sec_detect',
          label: '不正アクセス検知',
          cost: 2,
          desc: '相手のハニーポットを安全に無力化し、相手の直近のCENTRAL SERVERアクセス履歴を検知・確認します。'
        },
        {
          id: 'sec_fortify',
          label: '中央防御を強化',
          cost: 2,
          desc: 'CENTRAL SERVERの防御を強化（相手のDB調査・ログ調査を1回ブロック・最大2段階）し、自ネットワークFWも+1します。'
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
