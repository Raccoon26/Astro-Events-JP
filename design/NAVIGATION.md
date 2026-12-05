# Navigation & screen matrix
하단 5개 고정: **ホーム / イベント / コミュニティ / 検索 / マイページ**.
갤러리와 투고는 독립 하단 탭이 아니다. 아래는 논리적 경로 예시이며 기존 go_router를 확인한 후 충돌 없이 매핑한다.

| PNG | 화면 | 논리 경로 / 이동 |
|---|---|---|
| 01-home | ホーム | /home; 이벤트/지식/사진/알림 |
| 02-events | イベント・リスト | /events?view=list |
| 03-calendar | イベント・カレンダー | /events?view=calendar |
| 04-map | イベント・地図 | /events?view=map |
| 05-event-detail | イベント詳細 | /events/:id |
| 06-community | 交流掲示板 | /community?tab=board |
| 07-gallery | フォトギャラリー | /community?tab=gallery |
| 08-post-editor | 新しい投稿 | /community/compose?type=board |
| 09-photo-editor | 写真を投稿 | /community/compose?type=photo |
| 10-post-detail | 投稿詳細 | /community/posts/:id |
| 11-photo-detail | 写真詳細 | /community/photos/:id |
| 12-search | 検索 | /search |
| 13-search-results | 検索結果 | /search/results |
| 14-profile | マイページ | /me |
| 15-profile-edit | プロフィール編集 | /me/edit |
| 16-my-posts | 自分の投稿・掲示板 | /me/posts |
| 17-my-photos | 自分の投稿・写真 | /me/posts?tab=photos |
| 18-saved | 保存した投稿 | /me/saved |
| 19-planned | 参加予定のイベント | /me/events |
| 20-following | フォロー・フォロワー | /me/following |
| 21-notifications | お知らせ | /notifications |
| 22-settings | アプリの設定 | /settings |
| 23-notification-settings | 通知設定 | /settings/notifications |
| 24-privacy | プライバシー・安全 | /settings/privacy |
| 25-help | ヘルプ・お問い合わせ | /help |
| 26-knowledge | 天文を知る | /knowledge |
| 27-article | 天文記事 | /knowledge/:id |
| 28-login | ログイン | /login |
| 29-report | 通報する | /report?target= |
| 30-empty | 保存した投稿・空 | saved empty state |
| 31-error | イベント・通信エラー | event error state |
| 32-loading | イベント・読込 | event loading state |

## Navigation behavior
- 홈에서 이벤트/천문 지식/사진, 알림으로 진입. 뒤로 이동 시 기존 스크롤/필터/탭 유지.
- 이벤트 상단 カレンダー / リスト / 地図. 날짜·지역·종류 필터 공유. 지도의 그림은 개념용이며 실제 좌표/프로바이더 사용 전 승인 필요.
- 커뮤니티 상단 交流掲示板 / フォトギャラリー. FAB는 선택된 유형의 작성 화면 열기. 상세와 작성은 풀 화면 및 뒤로가기 제공.
- 게시판 분류 新着, 質問・相談, 観測報告, 機材, 雑談. 갤러리 분류 新着, 人気, 月, 星雲・星団, 銀河, 星景. 구체적인 분류 정책은 API 모델과 맞춘다.
- 사진에는 댓글, 답글, 좋아요, 저장, 신고, 차단을 제공. 사진만 올리는 갤러리의 의미는 이미지 필수, 텍스트 단독 투고 금지. 캡션/촬영정보는 선택.
- 검색은 행사·게시물·사진·사용자·시설/관측지·태그. 각 결과의 실제 상세 연결. 권한 밖/삭제/차단 콘텐츠 노출 금지.
- 로그인 전 공개 콘텐츠는 열람 가능. 댓글/작성/좋아요/저장 등 계정 동작은 로그인 또는 정책에 맞는 게이트. 접근 불가/삭제 시 오류 후 안정적 뒤로가기.
