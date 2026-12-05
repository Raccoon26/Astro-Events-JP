# Navigation extension v2

기존 design/NAVIGATION.md 보존. 하단 5탭 ホーム / イベント / コミュニティ / 検索 / マイページ 그대로. 커뮤니티 안에 交流掲示板 / フォトギャラリー, 투고는 하단 탭 아님. 아래는 논리 경로이며 실제 router 계약 확인 후 매핑. 목록의 번호는 시안 번호.

| 번호 | PNG | 일본어 화면명 | 논리 경로 |
|---|---|---|---|
| M01 | screens/01-home.png | 星空ひろば | /home |
| M02 | screens/02-news.png | 天文ニュース | /information/news |
| M03 | screens/03-news-detail.png | ニュース詳細 | /information/news/:id |
| M04 | screens/04-research.png | 研究・論文 | /information/research |
| M05 | screens/05-research-detail.png | 研究・論文詳細 | /information/research/:id |
| M06 | screens/06-official-photos.png | 公式天体写真 | /information/photos |
| M07 | screens/07-official-photo-detail.png | 公式写真詳細 | /information/photos/:id |
| M08 | screens/08-catalog.png | 天体図鑑 | /information/objects |
| M09 | screens/09-object-detail.png | 天体詳細 | /information/objects/:id |
| M10 | screens/10-phenomena.png | 天文現象 | /information/phenomena |
| M11 | screens/11-missions.png | 宇宙開発 | /information/missions |
| M12 | screens/12-mission-detail.png | ミッション詳細 | /information/missions/:id |
| M13 | screens/13-weather.png | 宇宙天気 | /information/space-weather |
| M14 | screens/14-knowledge.png | 天文を知る | /information/knowledge |
| M15 | screens/15-guide.png | 観測・撮影ガイド | /information/observing |
| M16 | screens/16-seasonal.png | 季節の星空 | /information/seasonal |
| M17 | screens/17-gear.png | 観測機材 | /information/equipment |
| M18 | screens/18-notifications.png | 天文情報の通知設定 | /settings/notifications/science |
| M19 | screens/19-search.png | 検索結果 | /search/results?scope=information |
| M20 | screens/20-rights-restricted.png | 写真の利用条件 | /information/photos/:id?state=restricted |
| M21 | screens/21-correction.png | 訂正・更新のお知らせ | /information/news/:id?state=corrected |
| M22 | screens/22-withdrawn.png | 公開終了のお知らせ | /information/research/:id?state=withdrawn |
| M23 | screens/23-stale.png | 情報の更新待ち | /information/space-weather?state=stale |
| M24 | screens/24-capacity.png | サービス利用状況 | /community/compose?state=quota |
| A01 | admin/01-content.png | 天文コンテンツ管理 | /admin/content |
| A02 | admin/02-science-review.png | 科学的根拠の検証 | /admin/science-review |
| A03 | admin/03-rights.png | 画像・著作権管理 | /admin/rights |
| A04 | admin/04-corrections.png | 訂正・撤回管理 | /admin/corrections |
| A05 | admin/05-telegram.png | Telegram 配信キュー | /admin/telegram |
| A06 | admin/06-x-drafts.png | X 投稿下書き | /admin/x-drafts |
| A07 | admin/07-object-lookup.png | 撮影天体の情報検索 | /admin/object-lookup |
| A08 | admin/08-budget.png | 無料枠・容量管理 | /admin/budget |

## Flow
- 홈 → 11개 정보 분야 → 리스트/상세; 기존 이벤트/게시판/포토갤러리로 이동 유지. 홈 정보 섹션은 새 카테고리이며 독립 하단 탭 아님.
- 공식 정보와 사용자 콘텐츠 검색 결과 구분. 권한 밖, 삭제, 차단, 철회 정보 노출 금지.
- マイページ → 기존 알림 설정 → 천문 정보 설정. 각 상세는 뒤로가기 시 이전 탭, 스크롤, 필터 복원.
- 우주기상/현상: 만료·누락·정정 시 정상 상태를 흉내내지 않고 관련 상태로 교체.
- 관리자 기존 4개(대시보드, 모더레이션, 출처, 광고) 유지. 신규 8개 역할 전용 탭을 더한다. 관리자 접근은 별도 강한 인증.
- 단독 HTML의 v1 연결은 안내 페이지로 대체되며 Git 등록 후 기존 PNG 미리보기 가능.
- 모든 새 화면은 게스트 읽기 정책과 로그인 게이트를 v1에 맞춘다. 실제 공개/저장/사진/외부 링크의 권한은 서버에서 검증한다.
