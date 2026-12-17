# 최초 Staging 연결

대상은 Draft [PR #55](https://github.com/Raccoon26/Astro-Events-JP/pull/55), 계정 `1514f5aa90cda572796a699965567bee`, Worker `astro-events-jp-staging` 및 D1 `14a756a0-4721-482a-9021-47d237be6f02`다. 지정 D1의 읽기 재확인 결과는 `0004_collection.sql`, 최초 사용 원장 0개다. 활성 배포 `4c2128ee-8b92-4555-872f-61180841c7e3`에서 수집·알림 모두 `false`이고 운영 계측 바인딩은 미설치다. `/health`의 기존 확인 결과는 200이다.

## 코드 연결

Staging 후보 빌드의 `FirstStagingOperations`와 `FirstStagingMeter`를 비공개 RPC로 연결했다. [`wrangler.first-staging.json`](../../wrangler.first-staging.json)은 승인 전용 빌드 설정이며 기존 자동 배포의 설정을 보존한다. CI는 기존 Staging과 같은 Worker·계정·D1·Cron인지 확인한 뒤 이 후보를 dry-run으로 패키징한다. 공개 `/health`와 기존 진단 Cron은 기존 핸들러를 공유한다. 새 Cron, 큐, 공개 라우트, Production 진입점 및 실제 외부 발송 자격을 추가하지 않았다. 체크인 설정은 `FIRST_STAGING_MODE=off`, `FIRST_NASA_ENABLED=false`, `FIRST_TELEGRAM_ENABLED=false`다. 기존 전역 수집·발송 플래그도 계속 `false`로 유지한다. [Cloudflare Service Bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/)

- 수집 역할은 지정 NASA 출처·승인 지문의 1회 예약을 D1에서 선점한다. `robots.txt` 및 RSS 순서와 해시, 활성 승인, DNS·HTTPS, 응답 한도를 기존 수집기로 확인한다. Staging 전용 서명 audience와 키로 봉인한 본문만 원장에 결속한다. R02의 합성 audience와 합성 승인 행은 사용할 수 없다. R03는 이 서명 본문만 검역하며 후속 페이지를 가져오는 코드 경로가 없다.
- 일본어 편집 역할은 현재 검역 기사에서 초안을 만들고 검토된 텍스트 권리의 판본과 근거를 기록한다. 별도의 검토 역할에서 원문 증거를 비교한 뒤 R04가 독립 승인, 현재 판본 및 권리를 재확인한다. 기존 R07 일본어 X 초안과 Telegram 복사본을 사용한다. 본인 대화의 현재 동의 행과 기사 한 건을 고정하여 Outbox의 복사용 부분만 발송 대상으로 삼는다.
- Staging 전용 승인에 만료와 정지를 적용한다. NASA 1회 선점과 Telegram 본문·대화·임대 결속은 원자적 갱신으로 제한한다. D1의 영속 정지는 계측·공급자 연결 없이 실행한다. Telegram 결과가 불명확할 경우 기존 Outbox의 `uncertain` 처리와 자동 재시도 0회를 유지한다. 기존 PC 독립 실행과 Pilot 6/10 증거를 보존했다.
- 바인딩 설치에는 기존 지정 계정의 `R10C_READ` 및 `R10C_OBS` 읽기 자격, `ANALYTICS_SQL`, 버전 메타데이터, 실제 D1 인벤토리 개수와 운영자별 Service Binding이 필요하다. 역할과 인물은 호출 인자 대신 배포로 고정한 `ctx.props` 및 Staging 설정에서 일치시킨다. 공식 계측을 공급하는 바인딩은 조회 전용이다. [Cloudflare Analytics SQL](https://developers.cloudflare.com/analytics/sql-api/workers-binding/) · [RPC 바인딩 속성](https://developers.cloudflare.com/workers/runtime-apis/context/#props)

## 원격 실행 전 확인

원격 배포와 D1 작업은 각각 승인 후 진행한다. 배포 후보의 지정 계정·DB와 바인딩을 대조한 뒤 양쪽 외부 효과를 OFF로 유지하고 Health, 최근 활성 버전의 공식 CPU, 계정 구독 및 Observability, UTC 사용량, D1 저장량과 스키마를 읽는다. 제한 시험 Worker들에 활성 Cron이 있으면 사용량 확인을 중단한다. 운영과 겹치는 시험 예약·잔여 Queue 메시지가 없는지도 확인한다. 읽기 증거 누락, 불일치, 범위 초과는 차단한다. 구현은 조회 당시의 공식 개별 호출 CPU 표본에 10ms 상한을 적용하며, 이후 실제 수집·발송 호출의 CPU는 승인된 실행에서 별도 확인한다. 아직 실제 후보의 관리형 CPU, 개별 호출들의 합산 subrequest 및 D1 사용량은 검증되지 않았다. Workers 67회, D1 읽기 94,400행·쓰기 4,482행은 최초 전체 예약 모델이다. [Cloudflare Workers Free 한도](https://developers.cloudflare.com/workers/platform/limits/)

기존 DPAPI의 지정 계정 `Billing Read` 자격으로 구독 API HTTP 200을 확인했다. 응답에 Workers·D1 과금 항목은 없었다. 기존 Observability 읽기 자격으로 HTTP 200 및 `free`, `normal`, 500,000,000바이트/일 응답을 별도로 확인했다. 이 조회들은 런타임 바인딩 설치 및 배포된 워커에서의 CPU 증거와 별개다. [Cloudflare Billing API 읽기 권한](https://developers.cloudflare.com/billing/understand/billing-permissions/#api-access-for-billing)

DDL은 기존 [승인 명세](limited-operation-integration.md#staging-읽기와-ddl)의 과학 50문장과 원장 1문장이다. 생성 SHA-256 `406c5229e215e3e930811523235cfc11780f3439ee9040c5f23c4dce7cf74726`, 원장 SHA-256 `44587e559da2be045b41b42b71c84324cdbfd265337fa232391118c0f7559701`을 확인했다. 배포 후보는 원장 및 권한 행을 자동으로 생성하지 않는다. 적용 직전에 D1 무결성·데이터, 사용량 여유 및 새 Time Travel 북마크를 확인한다. 실패하면 외부 효과를 정지하고 이전 Staging 배포로 복구한다. D1 복구는 승인된 북마크에서만 진행하며 발송 기록을 먼저 대조한다. [Cloudflare D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)

실사용 승인 범위는 NASA Profile B의 실제 피어 결속 미입증 수용, `www.nasa.gov:443`의 `/robots.txt`와 `/news-release/feed/` GET 최대 2회, 검토된 기사 한 건의 본인 Telegram `sendMessage` 최대 1회다. 같은 UTC 날짜 안의 승인된 시간창에서만 운영한다. 실제 출처 승인·편집 정책·수신 동의·서명 키를 정해진 권한으로 연결하고 테스트용 데이터를 복사하지 않는다. PR 병합과 Production 활성화 승인은 이 범위에 포함되지 않는다.
