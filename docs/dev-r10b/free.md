# Cloudflare Free 사용량 및 차단 모델

공식 문서 확인일 2026-12-08 JST. Core 수집 모델은 Workers·Cron·D1과 일반 Telegram만 사용한다. 과금 상태를 확인하지 못한 컴포넌트는 실행하지 않는다. Cloud Run Jobs와 Scheduler의 이전 추정은 R10A 이력에 남기고 이 모델의 필수 비용에서 제외한다.

| 서비스        | Free 공급자 한도 및 경계                                                                                                                                              | 프로젝트 적용                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workers       | 100,000 요청/UTC일, HTTP와 Cron 각각 10ms CPU, 128MB, 외부 subrequest 50회/호출, 동시 송신 연결 6개, Cron 계정당 5개. 일일 요청 초과 시 1027, CPU/메모리 초과 시 1102 | 기존 80,000 요청, P99 8ms, 출처·승인·예산과 fail-closed 유지. 메모리 및 CPU는 날짜 초기화로 판정 해제하지 않음. [Workers 한도](https://developers.cloudflare.com/workers/platform/limits/)                                                                                                                                                                                                                                        |
| D1            | 하루 500만 read rows·10만 written rows, UTC 00:00 초기화. 전체 5GB, Free DB별 500MB. 일일 한도 초과 시 읽기/쓰기 쿼리 정지, 저장 한도는 초기화되지 않음               | 내부 400만·8만, 프로젝트 저장 400MB 유지. 작성 행에는 인덱스 비용 포함. DB 오류에서도 상위 단계 완료·Outbox 성공으로 처리하지 않음. [D1 가격](https://developers.cloudflare.com/d1/platform/pricing/) · [D1 한도](https://developers.cloudflare.com/d1/platform/limits/) · [시행 공지](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/)                                               |
| Queues        | 10,000 ops/일, 무료 메시지 24h 유효. 64,000바이트 단위, 정상 쓰기·읽기·삭제 3 ops, 재시도마다 읽기 및 DLQ 추가. Free 한도 에러 10253. 중복 가능                       | 채택 보류. 추후 64,000바이트 미만의 메타데이터만 전송하고 소비자 동시 실행 1개·최대 재시도 1개를 초기 실측 대상으로 제안한다. D1을 복구 권위로 유지. 24시간 후 메시지가 없어져도 해당 날짜를 소급 실행하지 않음. [가격](https://developers.cloudflare.com/queues/platform/pricing/) · [한도](https://developers.cloudflare.com/queues/platform/limits/) · [오류](https://developers.cloudflare.com/queues/reference/error-codes/) |
| Workflows     | 계정 Workers 요청과 공유, Free 10ms/호출, 단계 3,000/일, 1GB-month, 상태 보존 기본 3일                                                                                | 채택 보류. 한 호출 내 workflow step의 CPU를 독립 호출 예산으로 계산하지 않음. [공식 한도 및 가격](https://developers.cloudflare.com/workflows/reference/pricing/)                                                                                                                                                                                                                                                                 |
| Observability | Free 계정 공유 수집 0.5GB/일·7일. 소진하면 새 관측 누락                                                                                                               | JSON 코드 및 단계 시간만 사용. 의사결정 audit/lease 복구 권위는 D1. [가격](https://developers.cloudflare.com/observability/pricing/)                                                                                                                                                                                                                                                                                              |
| Telegram      | 일반 봇 무료 및 rate limit, 유료 broadcast 별도                                                                                                                       | 429/Retry-After와 uncertain 사용. 앱의 FCM/APNs, 광고 및 X는 별개. [Bot FAQ](https://core.telegram.org/bots/faq#broadcasting-to-users)                                                                                                                                                                                                                                                                                            |

## 단독 수집 계획 상한

기준은 30일, 하루 8개 UTC 슬롯과 하나의 3시간 Cron, 슬롯당 각 lane 한 출처, 최대 2회 시도. 동일 출처 최소 간격과 기존 source당 8회 시도/일 상한을 우선한다. 32회는 최대 예약이며 Source 순서·실제 완료량·공정성은 별도다. 정상 단일 슬롯으로 소량 재개하며 누락 전체를 소급 처리하지 않는다.

| 수집 경로                 |                     하루 모델 |                 30일 모델 |
| ------------------------- | ----------------------------: | ------------------------: |
| Cron                      |                             8 |                       240 |
| 이벤트 / 천문 attempts    |                       16 / 16 |                 480 / 480 |
| Workers 예약              |   96 + Cron 8 보수 합산 = 104 |                     3,120 |
| D1 read/written rows 예약 |              640,000 / 25,600 |      19,200,000 / 768,000 |
| 출처 요청 상한            |                128 HTTPS 요청 |                     3,840 |
| DNS 보수치                | A+AAAA 2개 × HTTPS 상한 = 256 |                     7,680 |
| 격리 로그 여유            |                       256 KiB |                   7.5 MiB |
| Queue/Workflow/R2         |                             0 |                         0 |
| 일반 Telegram             |              예시 개인 2건/일 | 60. 전송 한도 실증과 구분 |

DNS 재검증·HTTP redirects는 같은 호출 subrequest 상한을 받는다. Cloudflare 실제 내부 호출과 DNS 구현의 요청 계산은 원격 미측정이다. 위 표는 기존 R02 예약 per attempt 3 Workers, 20,000 reads, 800 writes, 2MB 저장 여유와 8 KiB 로그를 사용한다. 네트워크 payload는 출처별 최대 256 KiB를 저장판본 1건으로 계산하면 최대 8 MiB/일, 240 MiB/30일이다. 90일이면 720 MiB로 내부 D1 저장 보호를 넘는다. 검역 원문을 모두 지속 보존할 여유가 없다. HTTP 검증자와 digest 중복 제거, 측정한 메타데이터/인덱스 크기 및 보관 검토가 선행되어야 한다. 기존 보존 정책을 변경하지 않는다.

Queue 대안은 시도당 작은 메시지 1건을 가정할 때 하루 32×3=96 ops이고, 각 메시지의 consumer 재시도 1회를 추가하면 128 ops다. DLQ나 더 큰 메시지면 증가한다. Queue ops를 계산했다고 실제 소비자 호출·CPU·보존이 확인되지는 않는다. Cron/D1로 격리 검증을 진행하며 독립 소비자 경계는 필요성과 피어 보증이 입증된 뒤 결정한다.

Durable Objects의 상태·alarms와 KV 캐시는 연결 피어의 보증을 제공하지 않는다. 이번 격리 구현의 소유권·예약은 D1에서 보존하므로 별도 저장소를 채택하지 않는다. R2·Browser Run·Containers는 수집 경로에 포함하지 않는다.

커뮤니티·광고·사진은 [R10A의 별도 MAU·R2 모델](../dev-r10a/cost.md)을 유지한다. 계정에서 함께 가동하면 중복 경로를 제거해 R02 수집 예약을 1회만 계산한다. 이미 100 MAU의 전체 모델이 내부 쓰기 상한 80,000의 78,748행을 쓰며, 500 MAU 모델 86,428행은 내부 상한을 넘는다. 예측 글쓰기 여유로 실제 사용자/출처 운영 승인을 갈음하지 않는다. 새 공통 장부 SQL 조합은 적용하지 않았다. R10A의 네이티브 비교에서 쓰기 5–6행은 동일하고 읽기가 10–15→15–20행으로 증가했다. 이번 선행 차단은 메모리 내 판정이므로 차단된 요청이 R02 쿼리나 수집 요청을 시작하지 않는다.

격리 시험에 신규 원격 자원을 사용하지 않았다. 실제 운영 모델은 확인된 Free와 계정 여유 안에서 월 0엔, 부족하면 중단을 전제로 한다. 직접 연결한 읽기 세션에서는 구독 조회가 403이었다. PR #51의 기존 staging 배포가 21:49 JST에 전용 자격으로 현재 Free 구독 검사를 통과했다. 계정 보고치는 UTC 당일 Workers 11요청, D1 15읽기·0쓰기, DB 778,240바이트, Cron 1개였다. 지연·샘플링 가능성이 있는 단일 시점이며 실증 당일에는 다시 확인해야 한다. 청구서와 R10B 경로의 운영 사용량은 미확인이다. [배포 증거](https://github.com/Raccoon26/Astro-Events-JP/actions/runs/48062579404/job/147464203780) · [2026-11-12 Free 관측](../../data/cloudflare-plan-evidence.json)
