# Implementation and release constraints
## Mandatory
1. 이전 Astro-Events-JP 데이터 수집·검증·보안·기존 테스트를 보존. DEV-10R-A 보고는 ALTERNATIVE_READY, 전체 CODE_READY / OPERATIONS_PENDING. Workers 외부 수집 fail-closed 유지. 로컬 Node HTTPS 경로 보안 보존.
2. 회사 XServer Business 및 회사 계정/인프라/데이터 사용 절대 금지. 유료 플랜 전환/자동 과금/결제/외부 계약 금지. 별도 승인 전 실수집·알림·실운영 배포 금지.
3. PC OFF 상태를 목표로 하되 Dots 실행 지속성, 네트워크 접근, 3시간 주기, 무료 한도/보안 등 검증 전 가능하다고 단정하지 말 것. Raspberry Pi/상시 PC 강제하지 말 것.
4. Soramaru 재활용은 사용자가 소유/허가한 범용 코드만. Flutter/Riverpod/go_router, API, 인증, 사진 저장, 댓글, 알림, 관리자 등의 실제 코드와 라이선스 검토 후 이식. 기존 앱 브랜드/사진/사용자 데이터/API key/Secret/환경 설정 복사 금지. 원본 리포 변경 금지.
5. 콘텐츠 수집은 출처 승인/저작권/요청 상한/공식 링크/확인 날짜 기록. 기사 본문·이미지 재게시 권리 없으면 요약·공식 링크만. 개인 촬영 사진과 외부 수집 데이터를 구분. 오래된 수집 정보의 수명은 기존 정책 유지; 사용자 게시글·사진을 자동 삭제 정책에 섞지 말 것.
6. 갤러리: 이미지 1개 이상, 검증된 MIME/크기/개수 제한, 서버 인증/권한/악성 파일 검사, 위치/EXIF 제거, 비공개 객체 저장, 삭제/차단/신고/운영자 처리. 게시판은 텍스트 단독 가능.
7. 모든 일반 사용자 기능 무료. 광고 정책(별도 운영 승인): 상단 직접 광고 최대 1, 콘텐츠 안에서 함께 스크롤, 없으면 본인 앱 광고 또는 미표시. 하단 일반 배너 최대 1, 강제/동영상/전면 광고 금지. 표시 명확히 구분. 운영자가 예약/기간/우선순위/타겟/실적 확인. 기본 광고 OFF, 광고 계약 자동화 금지.
8. 디자인 PNG, HTML, 토큰은 참고 자료. 앱에 PNG 전체 스크린을 배경으로 넣지 말 것. 실제 위젯·반응형·접근성·상태 처리 구현. 추출된 임시 사진을 실제 서비스에 번들링 금지.
9. 인증/게시·댓글·이미지 업로드·삭제 권한/CSRF·XSS·SSRF/Rate limit/개인정보 정책 및 검증. 관리자 별도 강한 인증, 최소권한, 감사 로그. Delete account/콘텐츠 삭제 경로 최종 공개 전 확보.
10. 본 패키지에는 실제 광고·추적 SDK, 결제, 맵 API, Dots/Worker 호출, Firebase 설정, 키·토큰 없음. 실제 SDK/가격/한도/약관 사용 전 확인.

## Admin web — 추후 구현 범위
Soramaru 관리자 구현을 근거로 현재 코드의 재사용 가능성 먼저 조사. 별도 데스크톱 UI 및 role. 아래 화면은 mobile 32개와 별도 제안 사항:
- Dashboard: 수집·알림·광고 각각 OFF/ON, staging/production 분리, 수집 실패/승인 Source/신고 큐 집계.
- Moderation: 게시글/사진/댓글 신고 목록, 상세/증거, 처리 사유/감사 기록, 권한 분리.
- Source registry: Source 승인/철회, 호스트·경로·상한, 검증 시각, 실제 수집은 별도 게이트.
- Ads: 직접 광고/일반 광고 구분, 노출 위치/기간/타겟/우선순위/표시명/비활성 상태, 미리보기, 실적. 임의 과금/자동 외부 계약 금지.
관리자 디자인은 admin/의 4개 별도 제안 시안과 요구사항 단계이며 생산용 권한과 실제 운영 기능은 별도 단계에서 확정.

## Acceptance
- route 5-tabs; community nested two-tabs; no standalone 投稿 tab.
- tested user workflows: public read, sign-in gate, board compose, photo required, details/comment/reply, like/save/report, empty/error/loading, back state.
- flutter analyze/test (existing tests retained), format/lint/build, screenshot/golden light/dark as specified, small screen and larger fonts.
- backend changes require independent scoped PR, security checks, explicit operation approval. UI work must not activate collectors, migrations, timers, notifications, ads, production deployment.
