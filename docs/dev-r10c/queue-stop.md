# DEV-R10C 시험 종료와 원격 시작 조건

2026-12-10 JST의 후속 승인으로 운영자가 시험 Queue의 연결을 제거할 수 있다. Cloudflare의 개별 Worker Editor는 해당 Worker의 스케줄과 설정을 수정할 수 있다. Queue 소비자 제거는 계정 범위의 `Queues Write`, `Workers Scripts Write` 또는 `Workers Admin`을 요구한다. 해당 Queue만 지정한 수정 자격은 확인되지 않았다. [개별 Worker 권한](https://developers.cloudflare.com/workers/authorization/workers/) · [Queue 소비자 제거](https://developers.cloudflare.com/api/queues/consumers/methods/delete/)

## 격리 실행

- `protected-wake.ts`는 한 슬롯의 감독 선점을 한 번만 허용한다. 이전 슬롯이 미정산이면 격리 D1의 서명 검역 결과와 정확한 버전의 공식 호출 기록을 확인한다. 기록이 누락·샘플링·초과·모호하거나 계정 조회가 실패하면 캠페인을 영속 정지한다. 과거 슬롯 소급 실행과 자동 재시도는 없다.
- `protected-trial.ts`는 새 격리 DB만 초기화한다. 정지 시 트리거가 단계 제어에도 같은 트랜잭션에서 적용된다. 승인 기간 안의 정확한 슬롯과 세대를 선점해야 새 Queue 메시지가 생성된다. 기존 DNS/IP, HTTPS 예약, 서명, 검역과 단계 순서를 유지한다. 정지 뒤 재전달된 메시지와 만료된 작업은 DNS·HTTPS·다음 Queue 전송·검역 기록을 만들지 않는다.
- 합성 endpoint는 기존 호스트·경로·메서드 제한에 더해, 승인된 단계에서 경로별 성공 응답을 1건만 허용한다. 일반 요청이나 중복 전달 자체는 공급자 계측에 반영될 수 있다. 정지 전에 이미 송신된 요청이나 Queue 등록은 되돌릴 수 없다. 잔여 메시지는 현행 D1 기한과 정지 상태를 다시 검사한다.

로컬 Miniflare와 모의 Analytics로 검증했다. 실제 Cloudflare에서 새 버전의 계측 지연, Cold/Warm, CPU 및 중복 전달은 미측정이다.

## 시작 전 남은 증거

1. 기존 Wrangler 계정 구독 조회는 다시 HTTP 403이었고 당일 Queue 집계 그룹도 반환되지 않았다. Observability 전용 읽기는 앞선 HTTP 200을 보존한다. PC 없이 신선한 Free 증거와 계정 전체 계량을 읽고 공식 호출을 증거에 대응시키는 런타임 연결을 검증해야 한다. 기존 토큰의 권한은 유지하며 구독 확인에는 계정 전용 Billing Read가 제공된다. [Billing 읽기](https://developers.cloudflare.com/billing/understand/billing-permissions/) · [Workers Analytics SQL](https://developers.cloudflare.com/analytics/sql-api/workers-binding/)
2. 1분 반복 Cron은 12개 UTC 날짜에 최대 17,280회로 전체 승인 10,800회를 초과한다. 누락·종료에 쓰이는 감독 호출까지 합산한 유한 시간표를 확인해야 한다. 시험 Worker별 제어 연결, Cron·공개 주소·Preview 비활성화 재조회와 제어 API 장애 경로가 필요하다. [Cloudflare Cron](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
3. 한 슬롯은 최대 네 메시지를 생성한다. 공급자는 메시지별 쓰기·읽기·삭제를 집계한다. 시험은 소비자 1개, 일괄 크기 1, 재시도 0, DLQ 없음이 필요하다. 빈 push Queue는 요청을 만들지 않으며 Free의 보존 한도는 24시간이다. 중복 배송이 예약을 얼마나 소비하는지는 공급자 기록으로 확인해야 한다. [Queue 재시도](https://developers.cloudflare.com/queues/configuration/batching-retries/) · [Queue 한도](https://developers.cloudflare.com/queues/platform/limits/) · [Queue 작업 단위](https://developers.cloudflare.com/queues/platform/pricing/)

한 달 안에서 UTC 날짜를 고정하고 15분 간격으로 계획하면 최대 96회/일, 12일 합계 1,152슬롯이다. 슬롯당 9회 예약으로 10,368회이며 전체 예약 10,800회에서 최대 432회가 남는다. 기동·정지·제어 실패·공개 경로 요청을 이 여유에 포함하고 일일 보호 상한도 각각 확인한다. Cron에는 연도 필드가 없어 날짜 패턴만으로 영구 종료를 보장할 수 없다. 격리 D1 만료와 별개로 Worker별 Cron 비활성화 및 전파 지연을 입증하기 전에는 시간표를 등록하지 않는다.

## 운영자 정리

자동 정지와 외부 효과 차단이 확인된 뒤 시험 Queue `astro-r10br5-trial`의 소비자 `astro-r10br5-processor`와 `astro-r10br2-trial`·`astro-r10br5-processor`의 해당 생산 바인딩만, 실제로 연결된 경우 제거한다. 일시정지와 생산자·소비자·backlog 0을 조회한다. 자동 제어의 Cron·공개·Preview·시험 키 비활성화도 확인하고 DB와 증거는 보존한다.

재조회 시 시험 Queue 일시정지, 연결 및 backlog 0을 확인했다. 시험 Worker 3개의 공개 주소·Preview·Cron·서명 키도 비활성이다. 신규 pilot 0/3, 전체 0/1,200이다. 시험 기간은 미설정이다.
