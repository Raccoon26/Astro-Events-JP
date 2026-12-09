# DEV-R10B Cloudflare Free 단독 수집 검토

**BLOCKED — 실제 외부 수집과 PC 종료 실증은 보류한다.** 별도 승인 전 원격 실험을 만들거나 실행하지 않는다. R02의 `READY_FOR_CONTROLLED_TEST`는 기존 격리 산출물의 이력이다. 이번 계획은 R10A의 Cloud Run Jobs/Scheduler 제안을 Cloudflare Free로 대체한다. 기존 공급자 비교 기록을 보존한다.

## 통합 경계

- 목표는 Cloudflare Cron `0 */3 * * *` → D1의 유한한 작업 → 승인된 HTTP 전송 → 서명·검역·검증 → 최신 판본 저장 → 일본어 편집 → Telegram Outbox다. 00:00 UTC는 09:00 JST이고 일간 사용량 전환 시각이다. 앱 커뮤니티, 공개 읽기, 광고 및 사진의 운영 여부와 별개다.
- 이번 격리 구현은 현재 슬롯·재개 시각·지속 중지·새 사용량 증거를 먼저 검사한다. 승인된 합성 Source 하나씩 기존 R02 예약기와 네이티브 D1의 소유권·일일 예약·슬롯 고유성·체크포인트를 사용한다. 전일 사용량은 다시 사용할 수 없으며 실패 슬롯을 한꺼번에 되돌려 실행하지 않는다. 이미 생성한 캡처와 서명된 인수 receipt를 재사용할 수 있다.
- 운영 단계의 지역·VTuber 공정성, 이벤트 16회분 우선 예약, R03 검역, R04 판본·권리·철회, R07 편집과 Outbox, R08 독립 승인, R09R2 공통 예산·보호 정지·복구 장벽을 유지한다. `uncertain`은 전일 성공 상태를 추정하거나 다음 날 재발송하지 않는다. Telegram 유료 발송 옵션을 사용하지 않는다. [기존 편집과 전달](../dev-r07/) · [공통 정지·복구](../dev-r09r2/README.md) · [Telegram 일반 발송 한도](https://core.telegram.org/bots/faq#broadcasting-to-users)
- 지속 중지와 일간 한도는 신뢰된 실제 제어 계층이 확보해야 하는 입력이다. 테스트는 합성 값을 공급한다. 계정의 검증된 plan·시각·공유 사용량·중단/복구 관측이 없다면 운영에서는 진입을 닫는다. D1 한도까지 소진되면 당일 DB에 별도 중지 행을 쓸 수 없으므로 중지 표식의 존재를 전제로 재시도하지 않는다. 한도 복귀 후 다음 정상 슬롯에서 최신 승인을 확인한다.
- 단계별 독립 호출은 별개의 런타임 진입 증거가 있을 때만 인정한다. 한 Cron 안에서 호출한 함수, RPC 또는 Service Binding에 새 CPU 예산을 가정하지 않는다. 기존 배포 Worker, 바인딩, Cron 및 스키마에는 변경이 없다. `tests/r10b-collection-worker.ts`는 격리 모듈이며 자원 생성이 필요한 실제 수집 Worker로 사용할 수 없다.

## 증거

- [전송 기술과 보안 판정](transport.md), [등록 출처별 검토](sources.md), [Free 한도와 모델](free.md), [원격 실증 승인 초안](controlled-test.md).
- R10A 기준선은 PR #51 squash `f52642576c2d8efb7c037c3bc95bff991da81639`다. 최신 HEAD의 필수 quality와 플랫폼 검사, 기존 장시간 부하·복구, 디자인 및 migration 보존을 확인했다. [PR #51](https://github.com/Raccoon26/Astro-Events-JP/pull/51)
