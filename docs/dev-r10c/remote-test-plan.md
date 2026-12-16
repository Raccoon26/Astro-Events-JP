# 별도 승인이 필요한 Cloudflare Free 표본 계획

2026-12-10 JST에 아래 합성 시험의 최대 범위가 승인됐다. 시작일·만료일·슬롯은 아직 설정되지 않았다. 구독과 계정 사용량을 자율 확인하고 바로 이전 슬롯의 공급자 CPU와 검역을 검증할 수 있을 때 예약한다. BR6의 최대 3회 스키마와 고정 제한을 보존한다. 장기 시험은 별도 격리 상태를 쓰며 기존 staging·Production D1의 조회와 변경을 차단한다. PR #53 병합과 staging migration은 별도 승인이다. [실행 준비와 관측 게이트](campaign-runbook.md)

## 대상 및 비용 경계

시험 대상은 중지 상태인 `astro-r10br2-trial` 예약 Worker, `astro-r10br5-processor` 소비자, `astro-r10br2-fixture` 합성 HTTPS 응답 Worker와 기존 `astro-r10br5-trial` Queue다. 별도 격리 D1은 최대 하나이며 운영 D1/R2, 사용자 데이터, 개인 사이트 및 외부 정보원과 연결하지 않는다. 합성 호스트의 두 경로와 지정 Cloudflare DoH만 허용한다. 시험 Worker와 Queue는 전용 권한을 사용하고 provider analytics는 읽기 전용으로 조회한다. 전용 Ed25519 키와 원격 제어 권한은 승인 범위를 지정하고 캠페인 종료 시 폐기한다.

설치 시 기존 관리 권한은 시험 명세에 고정된 Worker·D1·Queue에 한정해서 일회 사용한다. 장기 Worker에는 시험 Worker에 한정된 개별 Editor 권한과 읽기 자격만 연결한다. 영속 정지는 격리 D1 바인딩이 적용하며 Queue 연결 제거에 필요한 계정 수준 권한은 운영자가 종료 확인 후 사용한다. 조회는 Analytics Read, Observability Read, Queue 메타데이터 및 최신 요금제 증거에 필요한 Billing Read로 제한한다. DNS, 결제 변경, 운영 저장소 권한은 시험 자격에 포함하지 않는다. [현재 종료 권한](queue-stop.md) · [Queue 계측 API](https://developers.cloudflare.com/api/queues/metrics/methods/get/)

승인 상한은 최대 12개 UTC 날짜에 하루 100회, 총 1,200회다. 기존 1분 간격 후보는 공급자 CPU가 다음 슬롯 전에 집계된다는 근거가 필요하다. 시작일과 만료일은 조정 폭을 포함해 명세에서 고정한다. 한 번에 슬롯·Cron 1개, 소비자 동시성 1개, 재시도 0개를 사용한다. 테스트 할당 보고에는 슬롯 최대 30초, 단일 요청 최대 5초, 응답 최대 256KiB를 적용한다. Cron 등록 전 슬롯을 원자적으로 예약하고 큐가 비었거나 이전 슬롯이 봉인됐음을 확인한다. 각 슬롯에는 RSS·robots HTTPS 2건, DoH 4건, Queue 4메시지, 필수 Worker invocation 7건이 예상된다. 외부의 합성 엔드포인트 접근은 별도 계정 부하로 기록한다.

| 계량               | 예상 또는 보수적 예약 / UTC일 |         최대 캠페인 기준 |
| ------------------ | ----------------------------: | -----------------------: |
| Workers invocation |  정상 700, 여유 포함 900 예약 |  정상 8,400, 예약 10,800 |
| D1 읽기/쓰기       |           20,000 / 5,000 예약 |    240,000 / 60,000 예약 |
| D1 격리 저장       |           최대 32MB 누적 예약 |                     32MB |
| Queue operations   |        정상 1,200, 1,600 예약 | 정상 14,400, 예약 19,200 |
| 합성 HTTPS / DoH   |                     200 / 400 |            2,400 / 4,800 |
| Observability      |                최대 10MB 예약 |                    120MB |

이 값은 추산이다. 첫 3회는 위 상한에 포함해 JSON 시료, D1 쓰기·크기, Queue operations, 실제 telemetry, 실행 지연을 확인한다. 실제 계량이 예약을 넘거나 잘못된 비용·사용량 지표가 나타나면 중단하고 사용량 상한을 자동 확대하지 않는다.

BR6와 동일한 합성 경로를 3시간마다 한 슬롯으로 계산하면 하루 56 호출, Queue 96 ops, HTTPS 16건, DoH 32건, D1 1,600읽기·400쓰기 예약이다. 30일 모델은 각각 1,680 호출, 2,880 ops, 480건, 960건, 48,000읽기·12,000쓰기다. 이 모델은 [기존 전체 서비스 모델](../dev-r10b/free.md)의 공식 수집·앱 부하와 별도다. 브라우저, 앱, R2 사진 및 실제 출처 운영에까지 이 작은 고정 응답의 비용을 적용하지 않는다.

## 계정 보호와 정리

2026-12-10 01:36 JST 계정 조회는 Workers 59건, Worker subrequests 36건, D1 읽기 673행·쓰기 134행·저장 925,696B, Cron 1개, Queue 60 operations·backlog 0건을 반환했다. 계정 범위는 다른 개인 프로젝트 사용량을 포함하며 프로젝트 수치에서 차감하지 않는다. 현재 사용량과 청구 정보는 별개다. 구독과 Observability 사용량 API가 403을 반환했다. BR6의 Workers Free 사용자 확인은 과거 증거이며 현재 계정 수집 바이트는 미확인이다. 확인하지 못한 지표를 0으로 두지 않는다. [Observability 사용량 API](https://developers.cloudflare.com/api/observability/methods/usage/)

매 UTC일 시작과 각 예약 전 계정 지표와 여유, 지표 시각, 무료 플랜, 프로젝트·시험 소비를 독립 확인한다. 기존 프로젝트 한도와 다음 시험 상한 중 더 보수적인 것을 먼저 적용한다. 공급자 Free의 80%는 Workers 80,000 요청, D1 4,000,000행 읽기·80,000행 쓰기, Queue 8,000 operations, Observability 400MB, 공유 Cron 4개다. 기존 프로젝트 경고가 더 먼저 작동하면 기존 기준을 적용한다. 메모리 128MB와 50 subrequests/호출을 유지한다. 로그 유실에도 D1이 제어·복구 권위를 가진다. 무료 잔량을 확인하지 못하거나 CPU 초과·누락·배송 중단·검역 불일치·요금 변경이 발생하면 새 슬롯을 차단하고 Cron을 내린다. 일상 처리에서는 UTC 자정 뒤 다음 정상 슬롯만 재개하며 정지·철회·저장 부족과 불확실 전달은 자동 복구하지 않는다. [Workers 한도](https://developers.cloudflare.com/workers/platform/limits/) · [D1 가격](https://developers.cloudflare.com/d1/platform/pricing/) · [Queues 가격](https://developers.cloudflare.com/queues/platform/pricing/) · [Observability 가격](https://developers.cloudflare.com/observability/pricing/)

완료·차단·승인 만료 시 격리 DB를 영속 정지하고 Cloudflare 안에서 신규 작업과 잔여 메시지의 수집·저장 효과를 차단한다. 시험 Worker별 제어로 Cron·공개 주소·Preview를 비활성화하는 경로와 지연 비용을 먼저 검증한다. 운영자는 시험 Queue의 생산·소비 연결만 제거하고 중지·잔여량과 키 폐기를 독립 확인한다. 실행·비용·검역 증거와 기존 BR6 DB는 E 드라이브의 검증 기록에 보존한다. 시험의 예상 추가 비용은 계정 Free와 모든 상한이 확인될 때 0엔이다.

## CPU와 통계

동일 fixture, 호스트, 리전 정보, 계획 한도, 서명 크기, Workerd 호환 설정과 단계 경계를 사용한다. 후보·기준 순서를 균형 있게 배치하고 slot/generation, 버전, 단계, 지역, 상태, 호출 CPU, 별도 시작 CPU와 메모리 지표를 대응시킨다. 결측·실패·provider sampling을 함께 보고한다. 레코드 단위 CPU를 확보할 경우 단계별 nearest-rank P50/P95/P99, 최대, 표본 수 및 미분류 수를 계산한다. 시작 CPU를 전체 호출 CPU에서 감산하지 않는다.

robots·DNS의 1차 목표는 BR6과 R10C 각각 시작이 확인된 표본 300개와 재사용이 확인된 표본 300개다. 300개의 독립 시료에서 초과 0건이면 95% 단측 이항 상한이 약 1%다. 실제 시료가 같은 isolate나 지역을 공유하면 독립을 보장할 수 없으므로 지역·버전·시간도 함께 기록한다. 공급자의 양수 시작 CPU와 재사용을 뒷받침하는 런타임 증거를 별개로 대조한다. 0 또는 누락만으로 warm으로 판정하지 않는다. 기한 내 유효 표본을 확보하지 못하면 검증 보류로 보고하고 실행 상한을 넘기지 않는다. 필수 호출의 10ms 기준과 8ms P99는 각각 판정한다. 로컬 벽시계와 JS 프로세스 CPU는 공급자 CPU에 합산하지 않는다. [Cloudflare CPU 프로파일링](https://developers.cloudflare.com/workers/observability/dev-tools/cpu-usage/)

## 별도 staging 스키마 및 API 승인

위 Queue 시험과 원격 migration은 독립 승인 범위다. 스키마 PR 대상은 `astro-events-jp-staging` D1에 한정하고, 각 단계의 승인된 backup/restore 시각, 적용 파일 해시, 이전 버전 읽기, FK 및 복구 기준을 리뷰한다. 운영 DB에 쓰기 전 검증 계정과 합성 자료만 있는 격리 D1에서 실패 복구까지 먼저 수행한다.

이후 별도 승인된 staging 진단 창에서 기존 이벤트·천문 읽기, 검색, 회원을 흉내 낸 격리 인증, 관리자 권한·광고·공지, 내부 Outbox 등의 대표 경로를 구분해 측정한다. 실제 회원, 공식 출처 및 외부 발송 자격은 연결하지 않는다. 제안 초기 상한은 단일 30분 창과 경로별 10회, 전체 100회 이내이며 동일한 계정 예약 및 중단 조건을 적용한다. 경로별 CPU·메모리, D1 행수, subrequest 및 권한 거부를 보고한다. 이 초기 API 시료는 장기 P99 검증을 대체하지 않는다.
