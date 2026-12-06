# 천문 콘텐츠 API·데이터 계약 v1

[TypeScript 계약](../../src/astronomy/contracts.ts)과 [JSON 검사](../../src/astronomy/decode.ts)가 정규 의미를 정의한다. `GET /v1/content`의 kind는 아래 값 한 개 또는 허용된 최대 12개의 쉼표 구분 집합이다. `GET /v1/content/{id}` 및 `GET /v1/search?scope=information`는 독립 편집 도메인이다. 기존 Event, VerifiedEvent, GeneratedPost와 event Outbox는 원래 ID 및 API를 유지한다.

| 종류               | 상세 데이터와 공개 확인                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------- |
| `news`             | 발표 시각과 사건 날짜를 구분한다. 사건 날짜 미상은 null                                      |
| `research`         | DOI·arXiv 식별자 및 판본, peer-reviewed/preprint/unknown. 동료심사는 판본 근거를 요구        |
| `official-photo`   | 대표 media ID와 천체 ID, 설명·가능한 촬영일/장비·소유자·출처·출력 크레디트                   |
| `celestial-object` | Messier/NGC/IC 및 타 목록, 별칭, 분류·별자리, 거리/크기 주장 참조                            |
| `fact`             | 주제, 과학적 설명과 해석/한계                                                                |
| `history`          | 정밀도 year/month/day, 달력과 사료 근거. 불확실한 비그레고리력 역사명은 원표기와 null을 보존 |
| `mission`          | 미션 ID, 예정/지연/발사/완료/미상, 확인된 발사 가능 구간 또는 null                           |
| `phenomenon`       | 구간·지역·가시성 근거, 모두 검증된 범위만 표시                                               |
| `space-weather`    | 관측/예보, 발행 시각, 유효 구간과 수치 주장 ID. 만료 구간의 오래된 지표를 숨김               |
| `observing-guide`  | 일반 관측·촬영 주제, 난이도, 환경 조건                                                       |
| `seasonal-target`  | 월 집합, 지역, 천체 ID, 예외 조건                                                            |
| `equipment`        | 제조사·모델과 근거 있는 사양 주장. 판매 가격이나 협찬 조건과 분리                            |

## 와이어와 검증 책임

- 입력은 UTF-8 96KiB 이내 JSON이다. 호환성을 위해 버전 1의 필드 집합을 엄격하게 검증하며 확장은 새 버전으로 협의한다. 각 ID는 1–80자 ASCII, 제목·라벨은 최대 240자, 본문은 1,600자다. control·방향/제로폭 제어·HTML 표식을 제거 대상으로 넘기지 않고 요청을 거부한다. 날짜-only에 임의 시각을 추가하지 않는다. 시각은 UTC ISO 8601 밀리초 형식으로 받고 일본어 UI에서 JST로 표시한다.
- 내부 문서는 검증일·출처 등급·publisher·문서 판본·승인 정책 판본·근거 위치와 원본 URL을 포함한다. 출처와 claim 참조는 같은 문서의 ID로 검증한다. 관련 천체처럼 외부 도메인 ID는 후속 저장소가 실제 존재를 확인한다. 출처 URL 구조 검사는 연결 허가가 아니다. Source Registry와 승인 Host/경로, DNS pin, 실제 TLS peer를 갖춘 별도 전송 게이트가 수집을 판단한다.
- 원문에서 확인한 값·단위 토큰·방법·기준계·오차를 유지한다. 값이 미상일 때 측정 레코드를 생략하고, 확인한 값에서 오차만 미상이면 uncertainty=null을 사용한다. 수치 변환과 단위 어휘의 학술 합의는 별도 규칙 버전의 일이다. 근거가 다른 수치를 측정 배열에 보존한다. observation/interpretation/hypothesis를 섞지 않는다. 편집자가 공식 자료와 일본어 초안을 대조하여 claim 상태를 승인한다.
- 공개 판단은 현재 revision, source 정책 버전, 검증 유효 기간, claim 상태, 채널별 권리를 함께 확인한다. 내부 문서를 그대로 응답하지 않는다. 공개 200은 안전하게 선택한 제목·설명·종류·시간/정밀도·표시 가능 근거/매체·크레디트·revision만 반환한다. query의 상태값으로 공개 조건을 우회할 수 없다. 비공개·초안은 404, 기존에 공개됐던 철회는 비공개 정보를 제거한 상태 표시만 허용한다. 오래된 조회 캐시는 판본과 철회 watermark로 차단한다.
- 개정 번호는 1부터 증가한다. 1은 initial, 후속은 update/correction/withdrawal로, 직전 revision을 보관한다. 정정·철회는 근거와 사유가 필요하다. 영속 저장의 CAS, 감사 이력, 동시 반영 및 철회 캐시 무효화는 후속 단계에서 연결한다.

## 검색·알림·채널

검색은 `AstronomySearchQuery`와 `SearchResult`를 경계로 삼는다. 최대 20개, 커서와 요청 기간/정렬 기준을 고정한다. 천체 내부 ID와 목록 식별자는 별도로 유지하며 NFKC 검색 키의 충돌·동명은 다중 후보로 반환한다. 일반 행사와 UGC가 같은 ID 문자열을 가지더라도 결과 도메인 및 접근 권한을 구분한다. 차단·만료·철회 자료와 내부 원문은 색인에서 제거한다.

텔레그램 `NotificationPreferences`는 범주별 off/immediate/daily/weekly, 전역 동의와 JST 조용한 시각대를 별도로 보존한다. 후속 스케줄러가 자정을 넘는 시간대, cursor, digest와 예산을 처리한다. 순수 `NotificationIntent`는 revision·채널·목적·수신자 키로 중복 제거한다. 이전 발송 이력과 consent는 실제 Outbox가 읽고, 보내기 직전에 현재 승인/권리/검증을 재검사한다. 철회 의도는 이미 전달받은 수신자에게만 상태 변경 식별자를 전달할 수 있으며 철회된 원문이나 매체를 복사하지 않는다. 발송 결과가 불확실하면 기존 Outbox 정책으로 보류한다.

앱·광고 앱·Telegram·수동 X는 별도 grant를 요구한다. 원본·썸네일·텍스트 권리를 분리하고, 광고에 commercial, 번역 텍스트에 translate, 썸네일에 modify 권리를 추가로 확인한다. 공식 원본 페이지 링크는 link 허용 시만 대체한다. [공개·매체 판단 구현](../../src/astronomy/disclosure.ts) · [출처별 권리 심사](source-rights.md)

X에는 수동 투고 초안 및 수동 receipt만 계획한다. 초안은 Verified 판본과 전송 권리, X 280 가중자, 필수 출처·credit, 사람 승인, 목적/판본 지문을 요구한다. 기존 Japanese Post 길이 검증이 유지된다. 추후 출판 이력에서 정정 대상을 역추적한다. 콘텐츠 작성을 위한 유료 AI 및 유료 X API 의존성은 없다.

앱의 200 응답은 `PublicAstronomyContent`다. `publicContent`가 내부 정책 버전과 원본 사진 URL을 직접 전달하지 않고, 현재 판본과 근거 요약 및 허용된 썸네일·출처 링크를 투영한다. `corrected`는 정정된 현재판의 표시다. HTTP 라우터는 후속 구현에서 이 결과와 서버가 확인한 접근·철회 상태를 사용한다.
