# 星空ひろば — UI Design Pack v1.0
2026-12-05 | Astro-Events-JP / 디자인 인수인계용

## 먼저 읽기
- 확정된 방향: `reference/master-design.png` (이전 채팅에서 승인한 수정 시안).
- 완성된 구현 기준: `DESIGN_SYSTEM.md`, `NAVIGATION.md`, `DESIGN_RULES.md`, `design-tokens.json`.
- `screens/`: 32개 모바일 화면의 780×1688 PNG 정적 설계 시안. HTML 화면의 브라우저 캡처가 아니라 동일한 화면 내용을 별도로 렌더링한 그림이므로 미세한 배치/아이콘 차이는 있을 수 있다.
- `overview-01.jpg` ~ `overview-04.jpg`: 화면 전체 목록.
- `prototype/index.html`: ZIP을 푼 후 Chrome/Edge에서 열면 화면 이동을 확인하는 독립형 HTML/CSS/JS 프리뷰. 외부 네트워크, 서버, 앱 설치 불필요. 픽셀 기준은 HTML/CSS와 토큰, 최종 레이아웃 기준은 승인 원본·명세.
- `reference/previous-showcase.png`: 과거 시안. 하단 投稿 탭이 있는 구버전이므로 **탭 구조는 참조하지 않는다**.
- `assets/`: 참조 이미지에서 추출한 임시 사진. 출시용 배포 금지. 원본 고해상도 및 권리 확인 후 교체.
- `CODEX_PROMPT.md`: Codex에 붙여넣을 실무 프롬프트.
- `COMMIT_GUIDE.md`: Windows에서 GitHub PR로 디자인만 반영하는 순서.

모든 인물·사진·이벤트·날짜·수치·장소·기사·계정은 UI용 예시이다. 실제 수집/발송/등록/인증/결제/광고 보고/URL 연결은 없음.
이 패키지는 UI 설계 자료이지 Flutter 앱, 백엔드 코드, 배포 완료 결과가 아니다.
검증: JavaScript 문법 검사, 화면 정의 32개, 이미지 파일/PNG 크기/라우트 참조 검사. 이 환경에 Chromium 실행 파일이 없어 실제 브라우저 실행 및 Flutter 시각 회귀 테스트는 아직 수행하지 않았다.

## 관리자 참고 시안 (4개, 별도 승인 사항)
`admin/01-dashboard.png`, `02-moderation.png`, `03-sources.png`, `04-ads.png`: PC용 운영자 콘솔의 1280×800 정적 제안. 실제 기존 관리자 데이터나 권한을 반영하지 않은 예시이며 모바일 확정 디자인과 별도로 구현 시 검토한다.
