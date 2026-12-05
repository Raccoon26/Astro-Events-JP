# 星空ひろば 앱 통합안

첫 소비 앱은 별도 디렉터리·패키지, 앱별 staging/production 프로젝트로 생성한다. 소스 공급자는 고정한 Foundation main, 설계 소유자는 이 저장소의 design v1이다. 기존 Astro Workers의 HTTP/Cron 엔트리, D1, private Reports, DPAPI와 기존 사용자 데이터는 앱 생성 입력에 포함하지 않는다.

1. 소유자에게 Foundation 코드의 대상 앱 배포 권리를 확인한다. 프로젝트 생성 전 Bundle ID/Application ID, API audience, 키체인 그룹, Firebase 프로젝트, WebAuthn RP ID, D1·R2 namespace, 개발/배포 팀을 앱 단위로 예약한다. 개인 계정만 사용한다.
2. 첫 화면 검증은 minimal/offline 기반으로 한다. 후속 승인 시 tools/create-app.py로 community,photos,gallery,auth,network,secure 조합을 선택하고 push 및 announcements는 후속 단계에서 추가한다. effectiveFeatures, Android manifest/iOS plist, Pub lock과 네이티브 의존성을 비교한다. 오디오·녹음·백그라운드 마이크와 데모 브랜딩은 제외한다.
3. go_router/Riverpod의 탭별 스택과 SQLite 복원을 재사용하고 화면·테마는 v1 토큰을 읽는 앱 테마로 교체한다. 공개 홈·행사는 비로그인 읽기, 투고·댓글·저장은 사용자 세션, 운영 UI는 별도 직원 도메인·세션이다. 캐시 키에 권한·locale·revision을 넣고 탈퇴/권리 철회 때 무효화한다.
4. 공개 API 초안은 행사 목록·상세, 콘텐츠·천체 검색, source/credit/revision을 포함한 상세 읽기다. 페이지 크기 20, opaque cursor, ETag/304, 입력 길이·정렬 allowlist, 기간·지역 필터의 인덱스를 먼저 설계한다. 읽기 모델에는 내부 검토 원문, 메일·회원 ID, 공급자 토큰을 담지 않는다. stale/withdrawn은 explicit status로 렌더링한다.
5. 커뮤니티 쓰기는 앱 세션·게시물 owner·If-Match·동일 요청 키를 요구한다. 交流掲示板은 텍스트 가능, フォトギャラリー는 서버 검역을 통과한 사진 1장 이상이 필수다. 게시물과 댓글/답글의 차단·숨김을 모든 목록·딥링크·알림에서 재검사한다. 경합 시 신규 revision을 읽고 사람이 재편집한다.
6. 업로드는 업로더 권리 확인, 크기/개수/픽셀·매직 바이트 검증, 기기 축소·EXIF 위치 제거, private quarantine, 승인 파생본 공개 순서다. 원본 GPS나 베란다 방향을 수집하지 않는다. 이미지 디코딩이 10ms를 넘을 수 있으므로 Worker에서 무조건 재인코딩하지 않는다. 서버 안전 검역이 무료로 입증되기 전 업로드 자체를 OFF로 둔다. HEIF 미지원 기기는 안내 후 취소 가능해야 한다.
7. 관리 웹은 독립 WebAuthn/role, 민감 작업 재인증, 2인 승인 가능한 grants로 구성한다. Source 승인, 출처·과학 검증, 이미지 권리, 정정 전파, Telegram/개인 X 큐, 신고·이의, 예산·감사·비상 중지를 메뉴별 권한으로 분리한다. 회원 쿠키로 접근할 수 없다.
8. 광고는 별도 기본 OFF 모듈이다. 일반 하단 배너 0–1개, 본문과 같이 스크롤하는 상단 직접 광고 0–1개, 전면·동영상·강제 광고 금지. 외부 광고주가 없으면 자사 앱 홍보 또는 빈 슬롯. 관리자만 예약·종료·우선순위·지역/분야(콘텐츠 문맥) 조건을 설정한다. impression/click을 비식별 일별 집계하고 중복을 제한한다. 중요 공지는 별도 고정 슬롯이다. 광고 권리가 없는 과학 사진은 광고 노출 조합에서 제외한다.

### 업스트림과 인수

기준 SHA, 생성기 옵션, effectiveFeatures, 플랫폼 의존성 잠금, upstream 파일 hash, 앱별 수정 이유를 소비 앱 manifest로 남긴다. Foundation 변경은 별도 update PR에서 재생성한 임시 앱과 비교하고 현지화를 3-way 검토한다. 앱 원본을 무조건 재생성하지 않는다. 프로젝트별 서명·원격 리소스는 이 흐름에 들어가지 않는다.

인수는 일본어 Dynamic Type·TalkBack/VoiceOver, 상태 복원, 지도 미사용 모드, 로그인 만료와 탈퇴 직후 캐시, 신고된 사진의 직접 접근, EXIF와 권리 철회, iOS/Android 실제 기기 및 권한 거부, CI의 unsigned build와 출시 서명을 각각 검사한다. Firebase/푸시·스토어·광고 실제 연결은 승인 후 검증한다. 공통 데모의 emulator 통과는 이 앱의 실기기 합격 근거가 아니다.
