# 예약 실행·안전 전송·인수의 격리 계약

실행 범위는 합성 Source Registry와 Miniflare의 두 격리 D1이다. 기존 Workers 진단 및 Windows E의 DEV-10R-A 수집 CLI는 변경하지 않았다. DEV-R01의 12개 kind를 전송 metadata에서 표현한다. JSON·과학 분야 파서·공개 UI 연동은 DEV-R03 이후다.

## 입구 및 Source 승인

- `ScheduledCollector.tick`는 UTC 3시간 슬롯을 기준으로 지연된 현재 슬롯 하나만 받고 지나간 슬롯을 소급 실행하지 않는다. 기존 JST 일정과 3시간 간격은 같다. 각 호출은 lane과 source 하나를 받는다. 공급자의 실제 Cron이나 새로운 원격 진입점은 현재 구성에 없다.
- 기존 `assertApproval`, `SafeHttpCollector`, `safeUrl`, `inScope`, robots/이용약관, HTTP 오류 분류, 본문 디코드와 SHA-256을 재사용한다. 기존 Node 구현의 전체 DNS·공인 IPv4·숫자 주소 pin·실제 피어·TLS 1.2+·SNI 검사를 보존한다. 새 runner는 시험 fixture 모드의 전송만 사용한다. 관리형 시험의 직접 Node 소켓은 별도 제한 실행기가 필요하다. Worker의 일반 fetch 폴백은 없다.
- 승인은 id·정확한 host/경로·kind·만료·지문의 현재 상태로 확인한다. 부트스트랩 레지스트리의 읽기, 사전 요청·robots·리다이렉트·캡처 전 검증과 원자적 DB 저장에서 다시 확인한다. 철회될 때 이미 진행한 바이트는 회수할 수 없으며 새 요청과 캡처/인수 저장이 차단된다. fixture scope에서 이벤트와 과학은 하나의 source ID를 공유하지 않는다.
- 각 attempt는 최대 4개 HTTP 요청, 30초 wall 제한, 60초 lease다. 요청당 기존 5초 및 응답 최대 256KiB를 유지한다. 보호 정책의 간격·리다이렉트·Retry-After도 유지한다. 예약은 source별 UTC 하루 최대 8번·32 HTTP 요청, lane/슬롯 최대 두 attempt다. 오류 후 최소 1분 지수 백오프를 source 최소 간격과 비교하고, Retry-After가 다음 슬롯까지 이어질 때도 준수한다.

## 체크포인트와 비용 경계

- 최근 슬롯의 상태와 owner lease, 시도, 실행 시각, 실패 코드를 DB에 저장한다. CAS 조건에는 일일 계정 예약 수, 현재 slot predecessor의 상태·만료, 직전 source 간격, source 승인과 상한이 포함된다. 종료 전 lease가 만료돼도 원래 owner가 나중에 커밋할 수 없다. 종료/재시작으로 이미 예약한 비용을 반환하지 않는다.
- `assess`의 기존 Free, 15분 freshness, 지표 불명, 80% 여유, CPU 정책을 재사용한다. 과학 lane은 이벤트용 일 최대 16시도분을 더 예약해서 이벤트 한도를 먼저 보전한다. 계정의 다른 프로젝트 트래픽 증가는 이 보호와 별개다. 두 lane의 lease와 오류/체크포인트는 독립적이다.
- 본문과 ETag/Last-Modified·lease 완료는 D1 batch로 원자 기록한다. ETag는 같은 URL·승인 지문일 때만 재사용한다. 내용과 scope가 같은 결과는 한 번만 캡처한다. DB를 다시 연결한 뒤 저장된 ID로 캡처를 읽어 다시 전송할 수 있다. 304의 근거가 되는 로컬 판본이 없으면 결과를 거부한다.

## Ed25519 인수와 복구

바이트 단위의 결정적 본문과 SHA-256, 고정 audience, key ID, 발행·만료 시각을 서명한다. 개인키는 Node 측 메모리, 공개키는 인수 측 lane별 키링이다. 5분 wire 만료와 24시간 캡처 상한, key notBefore/notAfter, lane과 kind, URL scope·quota 관련 현재 승인을 검사한다. 캡처 본문은 UTF-8 256KiB, 직렬화 320KiB로 제한한다. 서명은 제공자 콘텐츠의 정확성이나 권리 증명이 아니다. 합성 본문은 검역 데이터이며 HTML 렌더링·코드 실행·알림과 연결하지 않는다.

별도 intake DB는 artifact ID로 원자적 UNIQUE를 두고 전달 성공의 receipt를 기록한다. 동일 ID·동일 바이트 재전송은 duplicate, 동일 ID·다른 바이트는 conflict다. 처리 이력을 재구성할 때 원래 캡처 ID로 다시 서명할 수 있다. 만료·폐기된 키는 키링에서 제거하고 새 키의 제한된 창으로 교체한다. 같은 승인 지문을 사용해도 호스트·경로·kind가 바뀐 수신은 거부한다. 인수 route, 원격 D1 스키마, 실전 공개키/receipt 채널, 원격 저장 보존 정책은 승인된 시험에서 별도로 검증할 항목이다. 기존 스키마 0001–0012에는 변경이 없다.

[예약기](../../src/unattended/runner.ts) · [lease와 인수](../../src/unattended/store.ts) · [서명·검증](../../src/unattended/envelope.ts) · [격리 D1 테스트](../../tests/unattended-runner.test.mjs) · [기존 Node HTTPS 테스트](../../tests/dev10r-a-transport.test.mjs)
