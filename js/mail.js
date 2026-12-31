// =============================================================
// mail.js — 受信トレイ・ランダムメール・フィッシング／ソーシャルエンジニアリング
//
// ゲームロジックのみを扱い、画面には触らない。
// メールの種別（kind）:
//   正規メール（受け入れると得する）
//     'legit_card'   … 中央サーバーからカードを1枚取得
//     'legit_intel'  … 有力な情報（相手の手札2枚と山札の上1枚を確認）
//     'legit_ap'     … APを2回復（上限まで）
//   ランダム詐欺メール（受け入れると損する）
//     'scam_ap'      … 詐欺被害でAPを2失う
//     'scam_malware' … 添付マルウェアで正常なPC1台が乗っ取られる
//   相手プレイヤーが送信した攻撃メール
//     'phishing'     … 正常なPC1台が乗っ取られ、相手に「認証流出」ボーナス
//     'social_eng'   … APを2失い、手札1枚が相手に公開される
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.Mail = (function () {
  var nextUid = 1;

  var TEMPLATES = {
    legit_card: [
      {
        subject: '【中央管理】追加セキュリティ資材の配布通知',
        sender: 'ops-center@sbc-net.jp',
        preview: '定期メンテナンスの協力謝礼として、中央サーバーから追加カードを1枚受け取れます。',
        trueSummary: '【安全・正規メール】受け入れると山札からカードを1枚取得できます。'
      },
      {
        subject: '【公式】リソース支援プログラムのご案内',
        sender: 'support@sbc-net.jp',
        preview: '承認済みの支援パッケージが届いています。受け入れると新しいカードを取得できます。',
        trueSummary: '【安全・正規メール】受け入れると山札からカードを1枚取得できます。'
      }
    ],
    legit_intel: [
      {
        subject: '【SOC共有】外部通信の解析レポート',
        sender: 'soc-intel@sbc-net.jp',
        preview: '最新の監視ログをまとめました。相手の手札や山札に関する有力な情報が含まれています。',
        trueSummary: '【安全・正規メール】受け入れると相手の手札（最大2枚）と山札の上1枚を確認できます。'
      },
      {
        subject: '【脅威情報】不審アクセス元の調査結果',
        sender: 'csirt@sbc-net.jp',
        preview: '相手ネットワークの動向に関する調査レポートが届いています。確認しますか？',
        trueSummary: '【安全・正規メール】受け入れると相手の手札（最大2枚）と山札の上1枚を確認できます。'
      }
    ],
    legit_ap: [
      {
        subject: '【システム通知】余剰計算リソースの割当',
        sender: 'infra@sbc-net.jp',
        preview: '共有基盤の空きリソースが割り当てられました。受け入れるとAPが2回復します。',
        trueSummary: '【安全・正規メール】受け入れると現在のAPが+2回復します。'
      }
    ],
    scam_ap: [
      {
        subject: '【緊急】アカウント停止予告・至急ご確認ください',
        sender: 'admin-verify@sbc-n3t-alert.xyz',
        preview: '24時間以内に確認手続きを行わないと利用制限がかかります。今すぐ承認してください。',
        trueSummary: '【危険・詐欺メール】開くと詐欺処理に時間を奪われ、APを2失います！削除してください。'
      },
      {
        subject: '【重要】追加リソース特別支給（本日限定）',
        sender: 'bonus-claim@free-sbc-gift.info',
        preview: '限定キャンペーンに当選しました！開いて報酬を受け取ってください。',
        trueSummary: '【危険・詐欺メール】報酬を装った詐欺です。開くとAPを2失います！削除してください。'
      }
    ],
    // ※ 危険なメールの一部は、差出人の表示も正規と同じ（表示上の差出人は偽装できるため）。
    //   差出人だけでは見抜けないので『メール解析』に意味がある
    scam_malware: [
      {
        subject: '【中央管理】設定更新ファイルの配布.zip',
        sender: 'ops-center@sbc-net.jp',
        preview: '新しい設定ファイルを添付しました。すべてのPCで開いて適用してください。',
        trueSummary: '【危険・マルウェア添付メール】差出人の表示は偽装です。開くと正常なPC1台が乗っ取られます！削除してください。'
      },
      {
        subject: '【請求書送付】今月分のご利用明細.zip',
        sender: 'billing@invoice-sbc-mail.biz',
        preview: 'お支払い金額に差異があるため、添付の明細ファイルを至急開いてご確認ください。',
        trueSummary: '【危険・マルウェア添付メール】開くと正常なPC1台が乗っ取られます！削除してください。'
      }
    ],
    phishing: [
      {
        subject: '【公式】支援パッケージの受け取り確認',
        sender: 'support@sbc-net.jp',
        preview: '承認済みの支援パッケージが届いています。受け取るにはログイン情報を確認してください。',
        trueSummary: '【危険・相手のフィッシング攻撃】差出人の表示は偽装です。開くとPC1台が乗っ取られ、相手の次のサーバー攻撃が+2＆FW貫通になります！削除してください。'
      },
      {
        subject: '【再認証のお願い】中央サーバー接続トークン更新',
        sender: 'auth-update@sbc-net-login.co',
        preview: 'セキュリティ強化のため認証トークンの更新が必要です。承認すると接続が維持されます。',
        trueSummary: '【危険・相手のフィッシング攻撃】開くとPC1台が乗っ取られ、相手の次のサーバー攻撃が+2＆FW貫通になります！削除してください。'
      },
      {
        subject: '【中央管理】新カード受領の最終確認',
        sender: 'ops-center@sbc-net-secure.org',
        preview: '配布されたカードを受け取るため、ワンクリックで本人確認を完了してください。',
        trueSummary: '【危険・相手のフィッシング攻撃】開くとPC1台が乗っ取られ、相手の次のサーバー攻撃が+2＆FW貫通になります！削除してください。'
      }
    ],
    social_eng: [
      {
        subject: '【システム通知】構成確認のお願い',
        sender: 'infra@sbc-net.jp',
        preview: '共有基盤の点検中です。現在の構成情報を返信してください。確認後にリソースを割り当てます。',
        trueSummary: '【危険・相手のソーシャルエンジニアリング】差出人の表示は偽装です。開くとAPを2失い、手札1枚が相手に漏洩します！削除してください。'
      },
      {
        subject: '【至急・運用担当より】障害切り分けの協力依頼',
        sender: 'urgent-desk@sbc-ops-help.net',
        preview: '現在サーバー障害の調査中です。至急この確認応答を開いて設定情報を共有してください。',
        trueSummary: '【危険・相手のソーシャルエンジニアリング】開くとAPを2失い、手札1枚が相手に漏洩します！削除してください。'
      },
      {
        subject: '【SOC緊急連絡】監視設定の確認をお願いします',
        sender: 'soc-urgent@sbc-support-check.com',
        preview: '重大な脆弱性が見つかりました。今すぐ手順書を開いて対応してください。',
        trueSummary: '【危険・相手のソーシャルエンジニアリング】開くとAPを2失い、手札1枚が相手に漏洩します！削除してください。'
      }
    ]
  };

  function isSafe(kind) {
    return kind === 'legit_card' || kind === 'legit_intel' || kind === 'legit_ap';
  }

  function pick(arr, rng) {
    var r = rng || Math.random;
    return arr[Math.floor(r() * arr.length)];
  }

  function create(kind, opts) {
    opts = opts || {};
    var tpl = pick(TEMPLATES[kind], opts.rng);
    return {
      uid: nextUid++,
      kind: kind,
      safe: isSafe(kind),
      source: opts.source || 'random',
      fromPlayer: opts.fromPlayer !== undefined ? opts.fromPlayer : null,
      subject: tpl.subject,
      sender: tpl.sender,
      preview: tpl.preview,
      trueSummary: tpl.trueSummary,
      inspected: false
    };
  }

  // ランダムメールの抽選（約60%が正規メール、約40%が詐欺メール）
  function pickRandomKind(rng) {
    var r = (rng || Math.random)();
    if (r < 0.24) return 'legit_card';
    if (r < 0.44) return 'legit_intel';
    if (r < 0.60) return 'legit_ap';
    if (r < 0.82) return 'scam_ap';
    return 'scam_malware';
  }

  function maybeCreateRandom(rng) {
    var r = rng || Math.random;
    if (r() >= SBC.Config.RANDOM_MAIL_CHANCE) return null;
    return create(pickRandomKind(r), { source: 'random', rng: r });
  }

  function clone(mail) {
    return {
      uid: mail.uid,
      kind: mail.kind,
      safe: mail.safe,
      source: mail.source,
      fromPlayer: mail.fromPlayer,
      subject: mail.subject,
      sender: mail.sender,
      preview: mail.preview,
      trueSummary: mail.trueSummary,
      inspected: mail.inspected
    };
  }

  function resetCounter() { nextUid = 1; }

  return {
    create: create,
    isSafe: isSafe,
    maybeCreateRandom: maybeCreateRandom,
    clone: clone,
    resetCounter: resetCounter
  };
})();
