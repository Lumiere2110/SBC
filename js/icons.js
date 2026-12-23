// =============================================================
// icons.js — カードごとの専用SVGアイコン（一目でカードの種類と内容が分かる）
// =============================================================
var SBC = globalThis.SBC = globalThis.SBC || {};

SBC.CardIcons = (function () {
  var PATHS = {
    // ブルートフォース：鍵を叩き割る総当たり
    brute_force:
      '<circle cx="15" cy="24" r="7"/><path d="M22 24h20M34 24v6M40 24v4"/><path d="M29 10l4 5M37 8l-1 6M42 13l-4 3" stroke-width="2"/>',
    // マルウェア感染：サイバーバグ
    malware:
      '<ellipse cx="24" cy="26" rx="8" ry="10"/><path d="M18 17c0-4 12-4 12 0M16 23H9M32 23h7M16 29l-6 4M32 29l6 4M18 19l-5-4M30 19l5-4"/>',
    // DDoS攻撃：複数方向からの集中フラッド矢印
    ddos:
      '<rect x="17" y="17" width="14" height="14" rx="2"/><path d="M5 10l10 8M5 24h10M5 38l10-8M43 10l-10 8M43 24H33M43 38l-10-8"/><circle cx="24" cy="24" r="2.5" fill="currentColor" stroke="none"/>',
    // SQLインジェクション：DB円筒に刺さるコード矢印
    sql_injection:
      '<ellipse cx="28" cy="14" rx="11" ry="4"/><path d="M17 14v18c0 2.5 5 4 11 4s11-1.5 11-4V14"/><path d="M17 23c0 2.5 5 4 11 4s11-1.5 11-4"/><path d="M4 26h17M16 21l5 5-5 5" stroke-width="3"/>',
    // ランサムウェア：警告付き暗号ロック
    ransomware:
      '<rect x="11" y="21" width="26" height="20" rx="3"/><path d="M16 21v-6a8 8 0 0 1 16 0v6"/><circle cx="24" cy="30" r="2.5" fill="currentColor" stroke="none"/><path d="M24 32.5v4.5"/>',
    // フィッシング：封筒＋釣り針
    phishing:
      '<rect x="7" y="20" width="26" height="18" rx="2"/><path d="M7 22l13 9 13-9"/><path d="M37 8v15a5 5 0 0 1-10 0c0-2 1.5-3 3-3"/>',
    // ソーシャルエンジニアリング：なりすまし吹き出し＋封筒
    social_eng:
      '<circle cx="17" cy="16" r="6"/><path d="M7 33c0-5 4.5-8 10-8s10 3 10 8"/><path d="M27 12h14v11h-6l-4 4v-4h-4z"/>',
    // ファイアウォール：炎のブロック壁
    firewall:
      '<rect x="7" y="13" width="34" height="24" rx="2"/><path d="M7 21h34M7 29h34M18 13v8M30 13v8M24 21v8M14 29v8M34 29v8"/>',
    // WAF：多層シールド＋グリッド
    waf:
      '<path d="M24 6l15 6v12c0 9-6.5 15-15 18-8.5-3-15-9-15-18V12z"/><path d="M15 20h18M15 27h18M24 13v22"/>',
    // EDR駆除：ターゲットレーダー＋駆除チェック
    edr:
      '<circle cx="24" cy="24" r="14"/><circle cx="24" cy="24" r="6"/><path d="M24 6v6M24 36v6M6 24h6M36 24h6"/>',
    // バックアップ：復元ループ矢印＋ディスク
    backup:
      '<path d="M11 22a13 13 0 1 1 3 10"/><path d="M11 13v9h9"/><rect x="19" y="20" width="10" height="10" rx="2"/>',
    // ハニーポット：ハニカム＋監視の目
    honeypot:
      '<polygon points="24,6 39,14 39,32 24,40 9,32 9,14"/><path d="M14 23s4.5-6 10-6 10 6 10 6-4.5 6-10 6-10-6-10-6z"/><circle cx="24" cy="23" r="2.8" fill="currentColor" stroke="none"/>',
    // 反撃プログラム：跳ね返しカウンター矢印
    counter_program:
      '<path d="M24 8l14 6v10c0 8-5.5 13-14 16-8.5-3-14-8-14-16V14z"/><path d="M18 26l6-7 6 7M24 19v13"/>',
    // PC召喚・入替：PCモニター＋プラス
    summon_pc:
      '<rect x="7" y="10" width="28" height="20" rx="2"/><path d="M15 36h12M21 30v6"/><path d="M38 14v10M33 19h10" stroke-width="3"/>',
    // メール解析：封筒＋虫眼鏡
    mail_scan:
      '<rect x="6" y="12" width="26" height="18" rx="2"/><path d="M6 14l13 8 13-8"/><circle cx="33" cy="31" r="6" fill="#07121f"/><path d="M37.5 35.5L43 41" stroke-width="3"/>',
    // カード検索：カード＋虫眼鏡
    card_search:
      '<rect x="8" y="8" width="20" height="28" rx="3"/><path d="M13 15h10M13 21h8"/><circle cx="32" cy="30" r="6" fill="#07121f"/><path d="M36.5 34.5L42 40" stroke-width="3"/>',
    // 情報カード：機密チップ／ファイル
    intel_card:
      '<path d="M12 7h17l9 9v25H12z"/><path d="M29 7v9h9"/><path d="M17 23h14M17 29h14M17 35h9"/>',
    // カード取得：カードドロー矢印
    acquire:
      '<rect x="14" y="14" width="20" height="26" rx="3"/><path d="M24 5v14M19 14l5 5 5-5"/>'
  };

  function svg(cardId, size) {
    size = size || 38;
    var body = PATHS[cardId] || PATHS.acquire;
    return '<svg class="card-svg" width="' + size + '" height="' + size +
      '" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
      body + '</svg>';
  }

  return { svg: svg };
})();
