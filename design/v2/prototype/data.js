const MOBILE = [
  {
    "id": "01-home",
    "title": "星空ひろば",
    "route": "/home",
    "tab": "home",
    "blocks": [
      {
        "type": "hero",
        "title": "宇宙を、もっと身近に。",
        "sub": "知る・行く・撮る・語る",
        "img": "milkyway",
        "tag": "星空ひろば・情報の入口",
        "to": "14-knowledge"
      },
      {
        "type": "heading",
        "title": "天文情報を探す",
        "link": null,
        "to": null
      },
      {
        "type": "grid",
        "items": [
          {
            "title": "ニュース",
            "sub": "",
            "img": "probe",
            "to": "02-news",
            "tag": null
          },
          {
            "title": "研究・論文",
            "sub": "",
            "img": "galaxy",
            "to": "04-research",
            "tag": null
          },
          {
            "title": "公式天体写真",
            "sub": "",
            "img": "nebula",
            "to": "06-official-photos",
            "tag": null
          },
          {
            "title": "天体図鑑",
            "sub": "",
            "img": "orion",
            "to": "08-catalog",
            "tag": null
          },
          {
            "title": "天文現象",
            "sub": "",
            "img": "startrails",
            "to": "10-phenomena",
            "tag": null
          },
          {
            "title": "宇宙開発",
            "sub": "",
            "img": "probe",
            "to": "11-missions",
            "tag": null
          },
          {
            "title": "宇宙天気",
            "sub": "",
            "img": "aurora",
            "to": "13-weather",
            "tag": null
          },
          {
            "title": "天文知識",
            "sub": "",
            "img": "moon",
            "to": "14-knowledge",
            "tag": null
          },
          {
            "title": "観測ガイド",
            "sub": "",
            "img": "observatory",
            "to": "15-guide",
            "tag": null
          },
          {
            "title": "季節の星空",
            "sub": "",
            "img": "sky",
            "to": "16-seasonal",
            "tag": null
          },
          {
            "title": "観測機材",
            "sub": "",
            "img": "saturn",
            "to": "17-gear",
            "tag": null
          }
        ]
      },
      {
        "type": "heading",
        "title": "今週末のイベント",
        "link": "一覧 ›",
        "to": "v1:events"
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "全国の観望会を探す",
            "sub": "47都道府県・開催情報",
            "img": "observatory",
            "to": "v1:events",
            "tag": null
          }
        ]
      },
      {
        "type": "heading",
        "title": "最新の天文ニュース",
        "link": "一覧 ›",
        "to": "02-news"
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "宇宙の研究を読む",
            "sub": "公式発表 · 見本",
            "img": "galaxy",
            "to": "03-news-detail",
            "tag": null
          }
        ]
      },
      {
        "type": "heading",
        "title": "みんなの最新写真",
        "link": "ギャラリー ›",
        "to": "v1:gallery"
      },
      {
        "type": "grid",
        "items": [
          {
            "title": "月の写真",
            "sub": "ユーザー投稿の見本",
            "img": "moon",
            "to": "v1:gallery",
            "tag": null
          },
          {
            "title": "星雲の写真",
            "sub": "ユーザー投稿の見本",
            "img": "nebula",
            "to": "v1:gallery",
            "tag": null
          }
        ]
      }
    ],
    "note": "v1 홈의 이벤트·지식·최신 커뮤니티 사진을 보존하고 정보 허브만 추가. 광고 승인 시 히어로 앞 콘텐츠 내 최대 1장."
  },
  {
    "id": "02-news",
    "title": "天文ニュース",
    "route": "/information/news",
    "tab": "home",
    "blocks": [
      {
        "type": "chips",
        "items": [
          "すべて",
          "天文学",
          "宇宙科学",
          "国内",
          "海外"
        ]
      },
      {
        "type": "hero",
        "title": "宇宙の研究を読む",
        "sub": "公式発表と原典から学ぶ",
        "img": "galaxy",
        "tag": "公式発表・見本",
        "to": "03-news-detail"
      },
      {
        "type": "heading",
        "title": "新着ニュース",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "銀河の観測について",
            "sub": "研究機関の発表 · 見本",
            "img": "galaxy",
            "to": "03-news-detail",
            "tag": "公式発表"
          },
          {
            "title": "宇宙望遠鏡の観測成果",
            "sub": "宇宙機関 · 見本",
            "img": "nebula",
            "to": "03-news-detail",
            "tag": null
          },
          {
            "title": "探査ミッションの進捗",
            "sub": "宇宙機関 · 見本",
            "img": "probe",
            "to": "12-mission-detail",
            "tag": null
          },
          {
            "title": "天文学の研究をもっと知る",
            "sub": "論文と研究成果",
            "img": "orion",
            "to": "04-research",
            "tag": null
          }
        ]
      }
    ],
    "note": ""
  },
  {
    "id": "03-news-detail",
    "title": "ニュース詳細",
    "route": "/information/news/:id",
    "tab": "home",
    "blocks": [
      {
        "type": "photo",
        "img": "galaxy",
        "title": "銀河の観測について",
        "sub": "画像はデザイン用見本",
        "to": null
      },
      {
        "type": "chips",
        "items": [
          "公式発表・見本",
          "検証前"
        ]
      },
      {
        "type": "text",
        "title": "研究のポイント",
        "body": "銀河の観測から何が分かるのかを、公式発表に沿って日本語で解説します。ここは表示例です。"
      },
      {
        "type": "kv",
        "items": [
          [
            "発表機関",
            "未設定（見本）"
          ],
          [
            "発表日",
            "未確認"
          ],
          [
            "更新・検証日時",
            "未確認"
          ]
        ]
      },
      {
        "type": "notice",
        "title": "出典・画像利用条件",
        "body": "実データ未接続。画像の再掲載・共有は未許可です。",
        "kind": "warn"
      },
      {
        "type": "button",
        "title": "原文・出典を確認",
        "to": null
      },
      {
        "type": "button",
        "title": "保存・共有の表示例",
        "to": null
      }
    ],
    "note": ""
  },
  {
    "id": "04-research",
    "title": "研究・論文",
    "route": "/information/research",
    "tab": "home",
    "blocks": [
      {
        "type": "chips",
        "items": [
          "すべて",
          "査読済",
          "プレプリント",
          "公式発表"
        ]
      },
      {
        "type": "notice",
        "title": "研究段階を区別",
        "body": "査読前の論文は確定した成果として扱いません。",
        "kind": "info"
      },
      {
        "type": "heading",
        "title": "最近の研究",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "銀河の形成と進化",
            "sub": "研究テーマ例 · 書誌未設定",
            "img": "galaxy",
            "to": "05-research-detail",
            "tag": "査読状況不明"
          },
          {
            "title": "星形成領域の観測",
            "sub": "研究テーマ例 · 書誌未設定",
            "img": "nebula",
            "to": "05-research-detail",
            "tag": "プレプリント例"
          },
          {
            "title": "太陽活動の研究",
            "sub": "研究テーマ例 · 書誌未設定",
            "img": "aurora",
            "to": "05-research-detail",
            "tag": "公式発表例"
          },
          {
            "title": "惑星大気の観測",
            "sub": "研究テーマ例 · 書誌未設定",
            "img": "saturn",
            "to": "05-research-detail",
            "tag": null
          }
        ]
      }
    ],
    "note": ""
  },
  {
    "id": "05-research-detail",
    "title": "研究・論文詳細",
    "route": "/information/research/:id",
    "tab": "home",
    "blocks": [
      {
        "type": "chips",
        "items": [
          "プレプリント表示例",
          "査読状況未確認"
        ]
      },
      {
        "type": "text",
        "title": "星形成領域の観測（見本）",
        "body": "研究内容を一般向けに説明する欄です。実際の論文・結果を表すものではありません。"
      },
      {
        "type": "kv",
        "items": [
          [
            "著者・所属",
            "未設定"
          ],
          [
            "公開日 / 改訂",
            "未確認"
          ],
          [
            "DOI / arXiv ID",
            "未設定"
          ],
          [
            "査読・撤回状態",
            "不明"
          ]
        ]
      },
      {
        "type": "heading",
        "title": "科学的な解説",
        "link": null,
        "to": null
      },
      {
        "type": "text",
        "title": "分かったこと・分からないこと",
        "body": "原文に根拠のある結果、研究の限界、仮説を分けて表示します。"
      },
      {
        "type": "notice",
        "title": "確認済みの主張のみ公開",
        "body": "数値・単位・引用箇所を確認できない場合は保留。",
        "kind": "warn"
      },
      {
        "type": "button",
        "title": "論文の原文を確認",
        "to": null
      }
    ],
    "note": ""
  },
  {
    "id": "06-official-photos",
    "title": "公式天体写真",
    "route": "/information/photos",
    "tab": "home",
    "blocks": [
      {
        "type": "notice",
        "title": "公式機関の写真",
        "body": "ユーザーのフォトギャラリーとは別の情報です。",
        "kind": "info"
      },
      {
        "type": "chips",
        "items": [
          "すべて",
          "銀河",
          "星雲",
          "惑星",
          "月",
          "利用条件"
        ]
      },
      {
        "type": "grid",
        "items": [
          {
            "title": "星雲の画像",
            "sub": "見本・利用未確認",
            "img": "nebula",
            "to": "07-official-photo-detail",
            "tag": null
          },
          {
            "title": "銀河の画像",
            "sub": "見本・利用未確認",
            "img": "galaxy",
            "to": "07-official-photo-detail",
            "tag": null
          },
          {
            "title": "月の画像",
            "sub": "見本・利用未確認",
            "img": "moon",
            "to": "07-official-photo-detail",
            "tag": null
          },
          {
            "title": "土星の画像",
            "sub": "見本・利用未確認",
            "img": "saturn",
            "to": "07-official-photo-detail",
            "tag": null
          },
          {
            "title": "星形成領域",
            "sub": "見本・利用未確認",
            "img": "orion",
            "to": "07-official-photo-detail",
            "tag": null
          },
          {
            "title": "探査機の画像",
            "sub": "見本・利用未確認",
            "img": "probe",
            "to": "07-official-photo-detail",
            "tag": null
          }
        ]
      }
    ],
    "note": ""
  },
  {
    "id": "07-official-photo-detail",
    "title": "公式写真詳細",
    "route": "/information/photos/:id",
    "tab": "home",
    "blocks": [
      {
        "type": "photo",
        "img": "nebula",
        "title": "星雲の写真（見本）",
        "sub": "原本ではありません · UI用画像",
        "to": null
      },
      {
        "type": "notice",
        "title": "再掲載不可・条件未確認",
        "body": "実際の画像は権利確認後のみ表示。原文リンクに切替。",
        "kind": "warn"
      },
      {
        "type": "kv",
        "items": [
          [
            "天体名・番号",
            "未確認"
          ],
          [
            "分類・距離・星座",
            "未確認"
          ],
          [
            "観測機関・機材",
            "未確認"
          ],
          [
            "撮影日",
            "未確認"
          ]
        ]
      },
      {
        "type": "text",
        "title": "科学的な解説",
        "body": "観測波長・物理的特徴・科学的意義を出典に基づいて説明します。"
      },
      {
        "type": "heading",
        "title": "クレジットと利用条件",
        "link": null,
        "to": null
      },
      {
        "type": "kv",
        "items": [
          [
            "著作権者・原文URL",
            "未設定"
          ],
          [
            "広告付きアプリ / Telegram / X",
            "未確認・利用不可"
          ],
          [
            "加工・再配布",
            "未確認・不可"
          ]
        ]
      },
      {
        "type": "button",
        "title": "原文・利用条件を確認",
        "to": null
      }
    ],
    "note": ""
  },
  {
    "id": "08-catalog",
    "title": "天体図鑑",
    "route": "/information/objects",
    "tab": "home",
    "blocks": [
      {
        "type": "search",
        "placeholder": "天体名・M番号・NGC番号"
      },
      {
        "type": "chips",
        "items": [
          "すべて",
          "銀河",
          "星雲",
          "星団",
          "恒星",
          "惑星",
          "衛星"
        ]
      },
      {
        "type": "hero",
        "title": "星空の天体を知る",
        "sub": "名称・分類・科学的な特徴",
        "img": "orion",
        "tag": "天体図鑑",
        "to": "09-object-detail"
      },
      {
        "type": "heading",
        "title": "天体を探す",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "オリオン大星雲",
            "sub": "M42 · 星雲",
            "img": "orion",
            "to": "09-object-detail",
            "tag": null
          },
          {
            "title": "アンドロメダ銀河",
            "sub": "M31 · 銀河",
            "img": "galaxy",
            "to": "09-object-detail",
            "tag": null
          },
          {
            "title": "土星",
            "sub": "太陽系 · 惑星",
            "img": "saturn",
            "to": "09-object-detail",
            "tag": null
          },
          {
            "title": "月",
            "sub": "地球の衛星",
            "img": "moon",
            "to": "09-object-detail",
            "tag": null
          }
        ]
      }
    ],
    "note": ""
  },
  {
    "id": "09-object-detail",
    "title": "天体詳細",
    "route": "/information/objects/:id",
    "tab": "home",
    "blocks": [
      {
        "type": "photo",
        "img": "orion",
        "title": "オリオン大星雲",
        "sub": "M42 · 星雲 / 画像は見本",
        "to": null
      },
      {
        "type": "chips",
        "items": [
          "天体図鑑",
          "出典確認待ち"
        ]
      },
      {
        "type": "kv",
        "items": [
          [
            "天体番号",
            "M42（表示例）"
          ],
          [
            "分類",
            "星雲"
          ],
          [
            "星座",
            "オリオン座"
          ],
          [
            "地球からの距離",
            "未確認"
          ],
          [
            "サイズ・物理的特徴",
            "未確認"
          ]
        ]
      },
      {
        "type": "text",
        "title": "どんな天体？",
        "body": "星が生まれる領域として知られます。観測に基づく特徴・数値は出典を確認して掲載します。"
      },
      {
        "type": "heading",
        "title": "関連情報",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "関連する公式天体写真",
            "sub": "権利確認後に表示",
            "img": "nebula",
            "to": "06-official-photos",
            "tag": null
          },
          {
            "title": "関連する研究",
            "sub": "研究・論文",
            "img": "galaxy",
            "to": "04-research",
            "tag": null
          }
        ]
      },
      {
        "type": "button",
        "title": "科学情報の出典を確認",
        "to": null
      }
    ],
    "note": ""
  },
  {
    "id": "10-phenomena",
    "title": "天文現象",
    "route": "/information/phenomena",
    "tab": "home",
    "blocks": [
      {
        "type": "chips",
        "items": [
          "今月",
          "今後",
          "流星群",
          "日食・月食",
          "惑星"
        ]
      },
      {
        "type": "hero",
        "title": "空を見上げるきっかけ",
        "sub": "日時・地域・見え方を確認",
        "img": "startrails",
        "tag": "天文現象・見本",
        "to": null
      },
      {
        "type": "heading",
        "title": "天文現象カレンダー",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "流星群",
            "sub": "極大時刻・条件は未取得",
            "img": "startrails",
            "to": null,
            "tag": "日時未確認"
          },
          {
            "title": "月食",
            "sub": "可視地域・時刻は未取得",
            "img": "moon",
            "to": null,
            "tag": "日時未確認"
          },
          {
            "title": "惑星の接近",
            "sub": "方向・時刻は未取得",
            "img": "saturn",
            "to": null,
            "tag": "日時未確認"
          }
        ]
      },
      {
        "type": "notice",
        "title": "観測条件について",
        "body": "公式予報・日本時間・可視地域を確認。太陽を直接見ないでください。",
        "kind": "warn"
      }
    ],
    "note": ""
  },
  {
    "id": "11-missions",
    "title": "宇宙開発",
    "route": "/information/missions",
    "tab": "home",
    "blocks": [
      {
        "type": "chips",
        "items": [
          "すべて",
          "ロケット",
          "月・惑星",
          "宇宙望遠鏡"
        ]
      },
      {
        "type": "hero",
        "title": "宇宙探査の最前線",
        "sub": "公式発表からミッションを知る",
        "img": "probe",
        "tag": "ミッション・見本",
        "to": "12-mission-detail"
      },
      {
        "type": "heading",
        "title": "ミッション情報",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "月探査ミッション",
            "sub": "探査目的・日程の表示例",
            "img": "moon",
            "to": "12-mission-detail",
            "tag": "予定未確認"
          },
          {
            "title": "宇宙望遠鏡",
            "sub": "観測・運用状況の表示例",
            "img": "nebula",
            "to": "12-mission-detail",
            "tag": null
          },
          {
            "title": "ロケット打ち上げ",
            "sub": "予定・延期・中止を区別",
            "img": "probe",
            "to": "12-mission-detail",
            "tag": null
          }
        ]
      }
    ],
    "note": ""
  },
  {
    "id": "12-mission-detail",
    "title": "ミッション詳細",
    "route": "/information/missions/:id",
    "tab": "home",
    "blocks": [
      {
        "type": "photo",
        "img": "probe",
        "title": "月探査ミッション（見本）",
        "sub": "ミッション情報の表示例",
        "to": null
      },
      {
        "type": "chips",
        "items": [
          "日程未確認",
          "公式発表待ち"
        ]
      },
      {
        "type": "kv",
        "items": [
          [
            "機関・名称",
            "未設定"
          ],
          [
            "打ち上げ予定（JST）",
            "未確認"
          ],
          [
            "目標天体",
            "月（表示例）"
          ],
          [
            "最終情報確認",
            "未確認"
          ]
        ]
      },
      {
        "type": "heading",
        "title": "ミッションの流れ",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "01  準備",
            "sub": "公表日程待ち",
            "img": null,
            "to": null,
            "tag": null
          },
          {
            "title": "02  打ち上げ",
            "sub": "予定未確認",
            "img": null,
            "to": null,
            "tag": null
          },
          {
            "title": "03  探査・観測",
            "sub": "公式更新待ち",
            "img": null,
            "to": null,
            "tag": null
          }
        ]
      },
      {
        "type": "notice",
        "title": "日程の変更に注意",
        "body": "延期・中止・変更履歴は公式発表に基づいて更新。",
        "kind": "info"
      },
      {
        "type": "button",
        "title": "公式ミッションページを確認",
        "to": null
      }
    ],
    "note": ""
  },
  {
    "id": "13-weather",
    "title": "宇宙天気",
    "route": "/information/space-weather",
    "tab": "home",
    "blocks": [
      {
        "type": "notice",
        "title": "最新データ未取得",
        "body": "リアルタイムの観測値ではありません。",
        "kind": "warn"
      },
      {
        "type": "kv",
        "items": [
          [
            "太陽フレア",
            "—  未取得"
          ],
          [
            "地磁気活動 Kp",
            "—  未取得"
          ],
          [
            "太陽風速度 km/s",
            "—  未取得"
          ],
          [
            "情報確認時刻 (JST)",
            "—"
          ]
        ]
      },
      {
        "type": "heading",
        "title": "宇宙天気を知る",
        "link": null,
        "to": null
      },
      {
        "type": "hero",
        "title": "オーロラと太陽活動",
        "sub": "太陽と地球の環境のつながり",
        "img": "aurora",
        "tag": "科学解説・見本",
        "to": null
      },
      {
        "type": "text",
        "title": "観測値と予報を区別",
        "body": "取得した時刻、有効期限、発表機関を表示。欠測・期限切れでは数値を推測しません。"
      },
      {
        "type": "button",
        "title": "公式の宇宙天気情報を確認",
        "to": null
      }
    ],
    "note": ""
  },
  {
    "id": "14-knowledge",
    "title": "天文を知る",
    "route": "/information/knowledge",
    "tab": "home",
    "blocks": [
      {
        "type": "chips",
        "items": [
          "基礎知識",
          "科学の豆知識",
          "天文学史",
          "宇宙開発史"
        ]
      },
      {
        "type": "hero",
        "title": "なぜ星は輝くの？",
        "sub": "身近な疑問から宇宙を知る",
        "img": "milkyway",
        "tag": "天文知識",
        "to": "v1:article"
      },
      {
        "type": "heading",
        "title": "基礎知識・歴史",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "星の一生",
            "sub": "天文学の基礎",
            "img": "nebula",
            "to": "v1:article",
            "tag": null
          },
          {
            "title": "銀河とは何か",
            "sub": "科学の豆知識",
            "img": "galaxy",
            "to": "v1:article",
            "tag": null
          },
          {
            "title": "望遠鏡と天文学の歴史",
            "sub": "歴史・公式出典を確認",
            "img": "observatory",
            "to": "v1:article",
            "tag": null
          },
          {
            "title": "宇宙探査の歩み",
            "sub": "宇宙開発史",
            "img": "probe",
            "to": "v1:article",
            "tag": null
          }
        ]
      },
      {
        "type": "notice",
        "title": "読みやすく正確に",
        "body": "事実・仮説・未確認情報を区別します。",
        "kind": "info"
      }
    ],
    "note": ""
  },
  {
    "id": "15-guide",
    "title": "観測・撮影ガイド",
    "route": "/information/observing",
    "tab": "home",
    "blocks": [
      {
        "type": "hero",
        "title": "はじめての星空観測",
        "sub": "観測の基本を知ろう",
        "img": "observatory",
        "tag": "一般向けガイド",
        "to": null
      },
      {
        "type": "chips",
        "items": [
          "肉眼",
          "双眼鏡",
          "望遠鏡",
          "天体写真"
        ]
      },
      {
        "type": "heading",
        "title": "観測のヒント",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "観測地選びの基本",
            "sub": "暗さ・安全・施設のルール",
            "img": "sky",
            "to": "v1:article",
            "tag": null
          },
          {
            "title": "星空写真の基礎",
            "sub": "露出・焦点・手ぶれの一般知識",
            "img": "startrails",
            "to": "v1:article",
            "tag": null
          },
          {
            "title": "望遠鏡の扱い方",
            "sub": "観測の準備と注意点",
            "img": "observatory",
            "to": "17-gear",
            "tag": null
          }
        ]
      },
      {
        "type": "notice",
        "title": "安全に観測を",
        "body": "太陽観測には適切な専用機材が必要。直接見ないこと。",
        "kind": "warn"
      }
    ],
    "note": ""
  },
  {
    "id": "16-seasonal",
    "title": "季節の星空",
    "route": "/information/seasonal",
    "tab": "home",
    "blocks": [
      {
        "type": "chips",
        "items": [
          "春",
          "夏",
          "秋",
          "冬"
        ]
      },
      {
        "type": "hero",
        "title": "冬の星空",
        "sub": "見つけやすい天体を知ろう",
        "img": "orion",
        "tag": "季節の見本",
        "to": null
      },
      {
        "type": "heading",
        "title": "季節の観測対象",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "オリオン座",
            "sub": "冬の星座の例",
            "img": "orion",
            "to": "09-object-detail",
            "tag": null
          },
          {
            "title": "オリオン大星雲",
            "sub": "M42 · 星雲",
            "img": "nebula",
            "to": "09-object-detail",
            "tag": null
          },
          {
            "title": "月",
            "sub": "季節にかかわらず条件を確認",
            "img": "moon",
            "to": "09-object-detail",
            "tag": null
          }
        ]
      },
      {
        "type": "notice",
        "title": "見え方は地域と日時で変化",
        "body": "正確な位置・観測時刻は確認済み資料を参照。",
        "kind": "info"
      }
    ],
    "note": ""
  },
  {
    "id": "17-gear",
    "title": "観測機材",
    "route": "/information/equipment",
    "tab": "home",
    "blocks": [
      {
        "type": "chips",
        "items": [
          "望遠鏡",
          "双眼鏡",
          "カメラ",
          "アクセサリー"
        ]
      },
      {
        "type": "hero",
        "title": "自分に合う観測機材",
        "sub": "仕組みと選び方を学ぶ",
        "img": "observatory",
        "tag": "機材ガイド",
        "to": null
      },
      {
        "type": "heading",
        "title": "機材の基礎知識",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "天体望遠鏡の種類",
            "sub": "屈折式・反射式の一般知識",
            "img": "observatory",
            "to": "v1:article",
            "tag": null
          },
          {
            "title": "倍率と口径",
            "sub": "基本用語と選び方",
            "img": "saturn",
            "to": "v1:article",
            "tag": null
          },
          {
            "title": "天体写真の観測機材",
            "sub": "一般向けの説明",
            "img": "startrails",
            "to": "v1:article",
            "tag": null
          }
        ]
      },
      {
        "type": "notice",
        "title": "中立な機材情報",
        "body": "広告と編集記事を明確に区別。個人機材の操作・設定は対象外。",
        "kind": "info"
      }
    ],
    "note": ""
  },
  {
    "id": "18-notifications",
    "title": "天文情報の通知設定",
    "route": "/settings/notifications/science",
    "tab": "profile",
    "blocks": [
      {
        "type": "notice",
        "title": "通知配信は現在 OFF",
        "body": "設定画面の見本。実際の通知は送信されません。",
        "kind": "warn"
      },
      {
        "type": "toggles",
        "items": [
          [
            "天文情報の通知",
            "全体スイッチ",
            false
          ],
          [
            "イベント通知",
            "既存イベント設定を保持",
            false
          ],
          [
            "天文ニュース",
            "公式発表",
            false
          ],
          [
            "研究・論文",
            "査読状況を明記",
            false
          ],
          [
            "公式天体写真",
            "利用条件を確認",
            false
          ],
          [
            "天体図鑑",
            "科学情報",
            false
          ],
          [
            "天文の豆知識",
            "基礎知識",
            false
          ],
          [
            "天文学・宇宙開発史",
            "歴史情報",
            false
          ],
          [
            "宇宙開発・探査",
            "ミッション更新",
            false
          ],
          [
            "天文現象",
            "確認済みの日時",
            false
          ],
          [
            "宇宙天気",
            "確認済みの観測・予報",
            false
          ],
          [
            "観測・撮影ガイド",
            "一般向けの情報",
            false
          ],
          [
            "季節の星空",
            "季節別観測対象",
            false
          ],
          [
            "観測機材",
            "一般向けの情報",
            false
          ]
        ]
      },
      {
        "type": "notice",
        "title": "重要情報を優先",
        "body": "分野ごとの選択は全体の運用停止状態を変更しません。",
        "kind": "info"
      },
      {
        "type": "heading",
        "title": "配信頻度・優先度",
        "link": null,
        "to": null
      },
      {
        "type": "choices",
        "items": [
          "重要な情報のみ",
          "毎日のまとめ",
          "毎週のまとめ"
        ]
      },
      {
        "type": "kv",
        "items": [
          [
            "配信時刻",
            "日本時間・未設定"
          ],
          [
            "配信先",
            "アプリ / Telegram（連携未設定）"
          ]
        ]
      },
      {
        "type": "button",
        "title": "設定を保存（見本）",
        "to": null
      }
    ],
    "note": ""
  },
  {
    "id": "19-search",
    "title": "検索結果",
    "route": "/search/results?scope=information",
    "tab": "search",
    "blocks": [
      {
        "type": "search",
        "placeholder": "星雲",
        "value": "星雲"
      },
      {
        "type": "chips",
        "items": [
          "すべて",
          "イベント",
          "公式情報",
          "天体",
          "掲示板",
          "写真",
          "ユーザー"
        ]
      },
      {
        "type": "heading",
        "title": "天体・公式情報",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "オリオン大星雲",
            "sub": "天体図鑑 · M42",
            "img": "orion",
            "to": "09-object-detail",
            "tag": null
          },
          {
            "title": "星形成領域の観測",
            "sub": "研究・論文 · 見本",
            "img": "nebula",
            "to": "05-research-detail",
            "tag": null
          },
          {
            "title": "星雲の公式写真",
            "sub": "公式機関 · 利用未確認",
            "img": "nebula",
            "to": "07-official-photo-detail",
            "tag": null
          }
        ]
      },
      {
        "type": "heading",
        "title": "コミュニティ",
        "link": null,
        "to": null
      },
      {
        "type": "rows",
        "items": [
          {
            "title": "星雲の写真",
            "sub": "ユーザー投稿 · 見本",
            "img": "nebula",
            "to": "v1:gallery",
            "tag": null
          },
          {
            "title": "星雲の観測について",
            "sub": "交流掲示板 · 見本",
            "img": null,
            "to": "v1:board",
            "tag": null
          }
        ]
      }
    ],
    "note": ""
  },
  {
    "id": "20-rights-restricted",
    "title": "写真の利用条件",
    "route": "/information/photos/:id?state=restricted",
    "tab": "home",
    "blocks": [
      {
        "type": "placeholder",
        "title": "画像は表示できません",
        "body": "利用条件が確認できていません"
      },
      {
        "type": "notice",
        "title": "原文へのリンクのみ",
        "body": "広告付きアプリ・Telegram・Xへの転載は許可されていません。",
        "kind": "warn"
      },
      {
        "type": "kv",
        "items": [
          [
            "著作権者",
            "未確認"
          ],
          [
            "再配布 / 加工",
            "未確認"
          ],
          [
            "閲覧方法",
            "公式の原文で確認"
          ]
        ]
      },
      {
        "type": "button",
        "title": "公式ページを確認",
        "to": null
      },
      {
        "type": "button",
        "title": "写真の一覧に戻る",
        "to": "06-official-photos"
      }
    ],
    "note": ""
  },
  {
    "id": "21-correction",
    "title": "訂正・更新のお知らせ",
    "route": "/information/news/:id?state=corrected",
    "tab": "home",
    "blocks": [
      {
        "type": "notice",
        "title": "内容が訂正されました",
        "body": "以前の記事と現在の内容を区別して表示します。",
        "kind": "warn"
      },
      {
        "type": "text",
        "title": "更新された情報（見本）",
        "body": "根拠が確認された新しい内容を掲載する欄です。"
      },
      {
        "type": "kv",
        "items": [
          [
            "旧版",
            "非表示・監査用保管"
          ],
          [
            "訂正理由",
            "公式発表の更新（例）"
          ],
          [
            "確認日時",
            "未設定"
          ],
          [
            "出典",
            "未設定"
          ]
        ]
      },
      {
        "type": "button",
        "title": "最新の内容を確認",
        "to": "03-news-detail"
      },
      {
        "type": "button",
        "title": "ニュース一覧へ",
        "to": "02-news"
      }
    ],
    "note": ""
  },
  {
    "id": "22-withdrawn",
    "title": "公開終了のお知らせ",
    "route": "/information/research/:id?state=withdrawn",
    "tab": "home",
    "blocks": [
      {
        "type": "placeholder",
        "title": "この記事は公開終了しました",
        "body": "撤回・利用条件の変更など"
      },
      {
        "type": "notice",
        "title": "再配信・共有を停止",
        "body": "撤回された情報を検索結果や通知に再掲載しません。",
        "kind": "warn"
      },
      {
        "type": "kv",
        "items": [
          [
            "理由",
            "撤回（表示例）"
          ],
          [
            "更新時刻",
            "未確認"
          ]
        ]
      },
      {
        "type": "button",
        "title": "研究・論文一覧へ",
        "to": "04-research"
      }
    ],
    "note": ""
  },
  {
    "id": "23-stale",
    "title": "情報の更新待ち",
    "route": "/information/space-weather?state=stale",
    "tab": "home",
    "blocks": [
      {
        "type": "notice",
        "title": "取得データの有効期限切れ",
        "body": "現在の値として利用できません。",
        "kind": "warn"
      },
      {
        "type": "kv",
        "items": [
          [
            "最新観測値",
            "—"
          ],
          [
            "有効期限",
            "経過（見本）"
          ],
          [
            "最終確認",
            "未確認"
          ]
        ]
      },
      {
        "type": "text",
        "title": "更新ができない場合",
        "body": "安全・無料枠・出典の制約で取得を停止することがあります。表示可能な公式リンクを案内します。"
      },
      {
        "type": "button",
        "title": "宇宙天気の基本情報",
        "to": "13-weather"
      },
      {
        "type": "button",
        "title": "再試行（見本）",
        "to": null
      }
    ],
    "note": ""
  },
  {
    "id": "24-capacity",
    "title": "サービス利用状況",
    "route": "/community/compose?state=quota",
    "tab": "community",
    "blocks": [
      {
        "type": "notice",
        "title": "写真の受付を一時停止中",
        "body": "無料運用の上限を超えないよう新規アップロードを停止しています。",
        "kind": "warn"
      },
      {
        "type": "text",
        "title": "投稿内容は保持されます",
        "body": "再開後に投稿できます。既存の写真は勝手に削除しません。"
      },
      {
        "type": "kv",
        "items": [
          [
            "写真投稿",
            "受付停止（見本）"
          ],
          [
            "交流掲示板",
            "テキスト投稿は利用可能"
          ],
          [
            "閲覧・検索",
            "利用可能な範囲で継続"
          ]
        ]
      },
      {
        "type": "button",
        "title": "交流掲示板へ",
        "to": "v1:board"
      },
      {
        "type": "button",
        "title": "ギャラリーを見る",
        "to": "v1:gallery"
      }
    ],
    "note": ""
  }
];
const ADMIN = [
  {
    "id": "01-content",
    "title": "天文コンテンツ管理",
    "sub": "収集・編集・検証をイベントから独立して管理。",
    "metrics": [
      [
        "下書き",
        "3"
      ],
      [
        "検証待ち",
        "2"
      ],
      [
        "公開中",
        "0"
      ],
      [
        "配信",
        "OFF"
      ]
    ],
    "cols": [
      "タイトル",
      "分野",
      "出典",
      "状態",
      "操作"
    ],
    "records": [
      [
        "銀河の観測（見本）",
        "ニュース",
        "未設定",
        "検証待ち",
        "確認"
      ],
      [
        "星形成領域（見本）",
        "研究",
        "未設定",
        "下書き",
        "編集"
      ],
      [
        "星雲の写真（見本）",
        "公式写真",
        "未設定",
        "権利待ち",
        "確認"
      ],
      [
        "太陽活動（見本）",
        "宇宙天気",
        "未設定",
        "期限切れ",
        "保留"
      ]
    ],
    "detail": [
      [
        "分類",
        "12分野・イベントとは独立"
      ],
      [
        "公開条件",
        "根拠・権利・承認が必要"
      ],
      [
        "対象環境",
        "staging / production 分離"
      ]
    ],
    "notes": [
      "取得・翻訳・検証・公開は別状態。",
      "新規収集故障で既存イベントを停止しない。"
    ],
    "route": "/admin/content"
  },
  {
    "id": "02-science-review",
    "title": "科学的根拠の検証",
    "sub": "主張単位で原文・測定・不確かさを確認。",
    "metrics": [
      [
        "未確認",
        "3"
      ],
      [
        "根拠あり",
        "0"
      ],
      [
        "差戻し",
        "1"
      ],
      [
        "公開",
        "停止"
      ]
    ],
    "cols": [
      "主張・測定値",
      "原文の位置",
      "根拠種別",
      "状態",
      "判定"
    ],
    "records": [
      [
        "天体の距離",
        "未設定",
        "測定値",
        "未確認",
        "保留"
      ],
      [
        "研究結果の説明",
        "未設定",
        "論文",
        "査読不明",
        "保留"
      ],
      [
        "撮影日時",
        "未設定",
        "公式資料",
        "未確認",
        "保留"
      ],
      [
        "翻訳の意味一致",
        "未設定",
        "公式発表",
        "差戻し",
        "確認"
      ]
    ],
    "detail": [
      [
        "原文 / DOI",
        "未設定"
      ],
      [
        "値・単位・誤差",
        "未確認"
      ],
      [
        "翻訳・解釈",
        "仮説と観測結果を区別"
      ]
    ],
    "notes": [
      "根拠なしの数値は入力を強制しない。",
      "担当者と承認者の分離、変更履歴を記録。"
    ],
    "route": "/admin/science-review"
  },
  {
    "id": "03-rights",
    "title": "画像・著作権管理",
    "sub": "写真ごと・配信先ごとに使用許可を判定。",
    "metrics": [
      [
        "許可済",
        "0"
      ],
      [
        "条件不明",
        "3"
      ],
      [
        "転載停止",
        "1"
      ],
      [
        "外部配信",
        "OFF"
      ]
    ],
    "cols": [
      "画像",
      "広告付きアプリ",
      "Telegram",
      "X",
      "加工・再配布"
    ],
    "records": [
      [
        "星雲画像（見本）",
        "未確認",
        "未確認",
        "未確認",
        "不可"
      ],
      [
        "銀河画像（見本）",
        "未確認",
        "未確認",
        "未確認",
        "不可"
      ],
      [
        "月画像（見本）",
        "リンクのみ",
        "リンクのみ",
        "リンクのみ",
        "不可"
      ],
      [
        "旧版画像（見本）",
        "停止",
        "停止",
        "停止",
        "不可"
      ]
    ],
    "detail": [
      [
        "権利者 / Credit",
        "未設定"
      ],
      [
        "条件・証拠URL",
        "未設定"
      ],
      [
        "商用・加工・期限",
        "不明・承認不可"
      ]
    ],
    "notes": [
      "出典が公式でも転載自由とは限らない。",
      "失効・撤回時は配布停止、キャッシュ無効化。"
    ],
    "route": "/admin/rights"
  },
  {
    "id": "04-corrections",
    "title": "訂正・撤回管理",
    "sub": "旧版・新版・配信履歴を紐付け、誤情報を停止する。",
    "metrics": [
      [
        "訂正待ち",
        "1"
      ],
      [
        "撤回",
        "1"
      ],
      [
        "通知候補",
        "0"
      ],
      [
        "外部配信",
        "OFF"
      ]
    ],
    "cols": [
      "対象",
      "変更種別",
      "版",
      "公開状態",
      "次の操作"
    ],
    "records": [
      [
        "ニュース見本",
        "訂正",
        "v2",
        "確認待ち",
        "差分確認"
      ],
      [
        "論文見本",
        "撤回",
        "v1",
        "非表示",
        "配信停止確認"
      ],
      [
        "写真見本",
        "権利失効",
        "v1",
        "非表示",
        "キャッシュ確認"
      ]
    ],
    "detail": [
      [
        "変更理由",
        "公式訂正・撤回・権利変更"
      ],
      [
        "対象チャネル",
        "アプリ / Telegram / X"
      ],
      [
        "監査",
        "旧版と配信済み履歴を保全"
      ]
    ],
    "notes": [
      "外部に送った情報は修正候補を作成し別途承認。",
      "公開の取り消しと監査データの削除は別処理。"
    ],
    "route": "/admin/corrections"
  },
  {
    "id": "05-telegram",
    "title": "Telegram 配信キュー",
    "sub": "分類・頻度・重複・権利を確認して配信候補を管理。",
    "metrics": [
      [
        "配信候補",
        "3"
      ],
      [
        "重複",
        "1"
      ],
      [
        "送信済",
        "0"
      ],
      [
        "送信",
        "OFF"
      ]
    ],
    "cols": [
      "候補",
      "分類",
      "頻度",
      "画像条件",
      "状態"
    ],
    "records": [
      [
        "ニュース見本",
        "ニュース",
        "日次",
        "リンクのみ",
        "保留"
      ],
      [
        "天文現象見本",
        "現象",
        "重要",
        "未確認",
        "保留"
      ],
      [
        "週刊まとめ見本",
        "まとめ",
        "週次",
        "テキスト",
        "保留"
      ],
      [
        "重複記事見本",
        "研究",
        "日次",
        "未確認",
        "除外"
      ]
    ],
    "detail": [
      [
        "日本語メッセージ",
        "タイトル・解説・出典URL"
      ],
      [
        "冪等キー",
        "見本のみ / 未発行"
      ],
      [
        "送信承認",
        "未承認、送信不可"
      ]
    ],
    "notes": [
      "既存イベント通知の契約・重複防止を保存。",
      "送信結果不明時は再送を自動実行しない。"
    ],
    "route": "/admin/telegram"
  },
  {
    "id": "06-x-drafts",
    "title": "X 投稿下書き",
    "sub": "手動投稿用の日本語原稿を作成・確認・記録。",
    "metrics": [
      [
        "下書き",
        "3"
      ],
      [
        "権利待ち",
        "1"
      ],
      [
        "投稿済",
        "0"
      ],
      [
        "自動投稿",
        "なし"
      ]
    ],
    "cols": [
      "候補",
      "重要度",
      "鮮度",
      "画像",
      "状態"
    ],
    "records": [
      [
        "銀河の観測（見本）",
        "通常",
        "未確認",
        "未許可",
        "下書き"
      ],
      [
        "天文現象（見本）",
        "重要候補",
        "未確認",
        "なし",
        "確認待ち"
      ],
      [
        "自分の写真（見本）",
        "通常",
        "未確認",
        "権利確認待ち",
        "下書き"
      ]
    ],
    "detail": [
      [
        "原稿",
        "一般向けの科学解説（見本）"
      ],
      [
        "ハッシュタグ / 文字数",
        "#天文 #星空 / 未計測"
      ],
      [
        "投稿記録",
        "手動でURL・日時・指紋を記録"
      ]
    ],
    "notes": [
      "有料X API不要。投稿ボタンではなくコピー・確認。",
      "科学・画像権利・重複を承認した後に手動公開。"
    ],
    "route": "/admin/x-drafts"
  },
  {
    "id": "07-object-lookup",
    "title": "撮影天体の情報検索",
    "sub": "個人撮影の天体名から科学的情報と原文を検索。",
    "metrics": [
      [
        "検索候補",
        "3"
      ],
      [
        "確認済",
        "0"
      ],
      [
        "権利未確認",
        "3"
      ],
      [
        "外部操作",
        "なし"
      ]
    ],
    "cols": [
      "検索名・候補",
      "番号",
      "分類",
      "出典",
      "状態"
    ],
    "records": [
      [
        "オリオン大星雲",
        "M42",
        "星雲",
        "未設定",
        "候補"
      ],
      [
        "アンドロメダ銀河",
        "M31",
        "銀河",
        "未設定",
        "候補"
      ],
      [
        "土星",
        "—",
        "惑星",
        "未設定",
        "候補"
      ]
    ],
    "detail": [
      [
        "入力",
        "天体名または番号（M42など）"
      ],
      [
        "科学情報",
        "出典・数値の根拠確認"
      ],
      [
        "利用方法",
        "自分の撮影写真に説明を付ける"
      ]
    ],
    "notes": [
      "個人の位置・撮影設定・撮影計画・機材制御は対象外。",
      "候補の同定は自動確定せず選択・確認。"
    ],
    "route": "/admin/object-lookup"
  },
  {
    "id": "08-budget",
    "title": "無料枠・容量管理",
    "sub": "無料枠内で停止・縮退し、課金を回避する設計。",
    "metrics": [
      [
        "月額目標",
        "¥0"
      ],
      [
        "実測",
        "未取得"
      ],
      [
        "写真受付",
        "OFF"
      ],
      [
        "有料化",
        "禁止"
      ]
    ],
    "cols": [
      "サービス",
      "計測値",
      "上限・余裕",
      "状態",
      "縮退動作"
    ],
    "records": [
      [
        "Workers",
        "未取得",
        "未確認",
        "停止",
        "新規処理制限"
      ],
      [
        "D1",
        "未取得",
        "未確認",
        "停止",
        "書込・検索制限"
      ],
      [
        "R2",
        "未取得",
        "未確認",
        "停止",
        "新規写真停止"
      ],
      [
        "公式API",
        "未取得",
        "未確認",
        "停止",
        "収集間隔調整"
      ],
      [
        "Telegram",
        "未取得",
        "未確認",
        "停止",
        "配信待機"
      ]
    ],
    "detail": [
      [
        "アカウント予算",
        "他プロジェクト利用も含め確認"
      ],
      [
        "保持ポリシー",
        "収集データとUGCを分離"
      ],
      [
        "運用承認",
        "有料化・課金・削除は自動実行不可"
      ]
    ],
    "notes": [
      "表示値は実績ではなく未接続の見本。",
      "上限到達前に停止し、ユーザー写真を勝手に削除しない。"
    ],
    "route": "/admin/budget"
  }
];
