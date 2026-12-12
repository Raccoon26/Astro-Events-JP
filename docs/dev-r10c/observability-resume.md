# DEV-R10C Observability 연결과 실증 재개 조건

## 보호 입력과 읽기 확인

`scripts/r10c-observability-secret.ps1 -Mode install`을 기존 E 드라이브 체크아웃에서 실행한다. PowerShell의 숨김 입력에 Observability 전용 토큰만 전달한다. 기존 DEV06R과 같은 사용자 단위 Windows DPAPI로 `E:\Astro-Events-JP\tools\config\r10c-observability.dpapi`에 신규 저장한다. 기존 자격이나 파일을 덮어쓰지 않는다.

`-Mode verify`는 전용 Node 프로세스의 stdin을 사용한다. 출력은 HTTP 상태, 성공 여부, UTC 계측 구간 및 계정 합계만 포함한다. 파일·로그·PR의 원문 토큰 사용, argv에 토큰 값 지정, 권한 확대, 기존 Wrangler 토큰을 Worker에 등록하는 행위는 금지한다. 시험을 마치고 정리가 검증된 후 공급자에서 시험 자격을 폐기한다.

2026-12-10 21:40 JST의 전용 자격 조회는 **HTTP 200**, UTC 당일 **23,730바이트**와 **20 events**였다. 공급자가 적응형 샘플링(ABR)으로 보정한 계측 합계다. UTC bin을 정규화한 후 구간과 합계를 검사하며 누락을 0바이트로 환산하지 않는다. 별도 Wrangler 계정 조회의 Worker 5요청, D1 6행 읽기·0행 쓰기, 저장 925,696B, Cron 1개, Queue backlog 0을 확인했다. Wrangler의 구독 API는 403이며 청구서 확인은 대기다. [Observability 사용량 API](https://developers.cloudflare.com/api/observability/methods/usage/)

## 공식 CPU와 슬롯 정산

기존 Analytics 자격으로 동일 개인 계정의 Analytics SQL을 사용했다. `events.workersInvocations`의 날짜·스크립트·버전·invocation 종류·별도 시작 CPU와 샘플 간격 열을 확인했다. BR6 최종 실행의 기존 서명 격리 시작/종료 구간과 버전 해시를 대조해 **sampleInterval=1**인 호출 7개를 확인했다. 최고 CPU는 robots·DNS **9.676ms**였고 별도 시작 CPU는 **7.377ms**였다. 두 값을 서로 차감하지 않는다. 이 결과는 승인된 BR6 역사적 실증의 재조회다.

`trials/r10c/invocations.ts`는 D1 서명 검증 영수증의 시작·종료 구간을 고정 Analytics SQL 요청으로 전달한다. 승인된 세 Worker 이름, 버전, 정확한 단계 수, 샘플 간격, 시간 구간을 검증한다. 같은 Worker의 초 단위 타임스탬프가 중복돼 단계 순서를 증명할 수 없거나 집계가 누락되면 다음 슬롯을 정산하지 않는다. 선형 단계 순서로 단계를 대응시키므로 실제 바인딩 검증에서 슬롯과 무관한 fixture 호출이 CPU 증거로 채택될 가능성도 확인해야 한다. 공식 호출 실패 또는 CPU 초과는 기존 D1 정지 처리로 전달한다. `startupCpuTimeUs=0`만으로 warm을 판정하지 않는다. Workers binding은 공식 지원 API이며 이번 저장소의 테스트는 모의 binding으로 정산 경계만 검증했다. [SQL Workers binding](https://developers.cloudflare.com/analytics/sql-api/workers-binding/) · [Workers CPU 계측](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/)

## 자동 실행과 물리적 정리

읽기 토큰과 Analytics SQL binding에는 Cloudflare 제어 API의 수정 권한이 없다. Trial Worker별 Cron·주소·Preview·Secret은 공급자가 지원하는 **Individual Workers Editor** 범위에 묶을 수 있다. Queue의 일시 정지와 consumer 제거 API는 **Queues Write**, 계정 Workers Admin 또는 Workers Scripts Write 등 계정 수준 쓰기 권한을 요구한다. 개인 계정의 다른 리소스까지 수정 가능한 기존 OAuth를 장기 실행 Worker Secret에 설치하지 않았다.

Cloudflare 쪽 예약·정산·정리를 열기 전에 시험 리소스에만 권한이 위임된 제어 경계와 만료·재시도·읽기 확인을 증명해야 한다. 시험 외 계정 사용량, Free 상태의 유효성, 비정상 응답 시 차단을 PC 독립형 실행에서 검증해야 한다. 정리 권한 문제를 해결하지 못하면 물리적 Queue 정리 조건을 별도로 변경 승인받아야 한다. 현재 승인 기준은 그대로 적용한다. [Worker별 관리 권한](https://developers.cloudflare.com/workers/authorization/workers/) · [Queue 수정 API](https://developers.cloudflare.com/api/queues/methods/edit/) · [Queue 소비자 제거 API](https://developers.cloudflare.com/api/queues/consumers/methods/delete/)

R10C 신규 원격 시작일·만료일은 미설정이다. Pilot 0/3 및 신규 캠페인 0/1,200이다. 공식 R10C P50/P95/P99/MAX와 실제 cold/warm, 자동 예약 및 PC 종료 중 제어는 미검증이다. BR6 시험 자원의 비활성화, 기존 운영 배포, Cron 1/0개, 수집·알림 OFF를 다시 검증했다. 운영 DB에 직접 접근하거나 변경하지 않았다.

## 기존 의존성 권고

`css-select@7.0.0`이 `css-what@8.0.0`을 사용한다. HTML 수집기와 천문 정보 어댑터의 셀렉터 평가 경로에 이 패키지가 들어간다. 기존 동적 셀렉터는 160자·8그룹과 의사 클래스 금지 등의 제한을 적용하며, 확인한 수집 경로는 HTML에서 받은 셀렉터를 스타일시트로 재출력하지 않는다. 이 제한은 공급자 보안 패치 적용을 대체하지 않는다.

공급자 8.1.0은 세 권고의 패치를 제공한다. E 드라이브 격리 사본에서 lockfile-only 갱신 시 `css-what` 항목 하나만 8.0.0→8.1.0으로 바뀌었고 그 사본의 의존성 감사 결과는 0건이었다. 본 PR 의존성은 유지했다. 적용할 경우 별도 변경에서 기존 HTML·수집 회귀를 검증한다. [공급자 8.1.0](https://github.com/fb55/css-what/releases/tag/v8.1.0)
