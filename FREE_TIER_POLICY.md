# 무료 운영 정책

## DEV-R10A 이후 운영비 기준

초기 서버·클라우드는 가능한 한 월 0엔이며 모든 일반 사용자 기능은 무료다. 이후 실제 지급된 광고 순수익과 운영 여유가 확인되면 사용자가 별도 승인한 최소 비용의 인프라를 검토한다. 자동 유료 전환·결제·상한 변경은 금지한다. 기존 Free 및 프로젝트 보호 상한, 이벤트 예약, 공식 CPU 목표는 그대로다. 이전 DEV 수치는 측정 당시 기록이다. [현재 비용·손익 기준](docs/dev-r10a/cost.md) · [출시 승인안](docs/dev-r10a/rehearsals.md)

## DEV06 전달 예산

2026-11-18 [D1 공식 한도](https://developers.cloudflare.com/d1/platform/limits/)를 확인했다. Free invocation 쿼리 상한50에서 db.batch는 호출 하나로 계산하며 statement 수/rows read/write 비용은 따로 집계한다. 단계를 독립 invocation으로 실행하고 각 enqueue 페이지는 최대2부분, 목록50행, 요청 최대3/단계·총512/모의일·채널1초 간격/최대3회 retry를 보수적으로 예약한다. 계정 사용량을 모르면 기존 budget guard가 실행을 거부한다. 실제 제공자 quota가 늘어난다고 해석하지 않는다.

DEV06 로컬 native D1/workerd 비용과 경과시간을 측정하되 Cloudflare CPU/메모리는 미측정이다. DEV05R P99 6.364ms/140관측·30누락·emoji8.770ms/최종코드 재측정 미완료를 그대로 유지한다. 전체 gate/outbox/전송/callback의 CPU10ms 충족은 보장하지 않는다. 원격0004·실전발송OFF를 유지하고 새로운 Queues/KV/R2/유료 제품은 추가하지 않는다.

> DEV-01R 현재 결과(2026-11-13 JST): staging·production 원격 Worker/D1·마이그레이션·staging 복구/rollback·Health/Cron·실제 CPU·승인된 Actions 배포를 검증했다. [원격 검증 결과](DEV01R_REMOTE_REPORT.md)가 최신 근거이며 아래 DEV01~03 당시의 보류 기록은 이력이다. 수집·알림=false, active0, production Cron0. 최종 문서 PR/CI/병합/main SHA는 E 완료 보고서 기준이다.

DEV01 당시 기록(현재 실제 검증은 위 보고서): 아래 공식 한도는 유지된다. **사용자 계정의 실제 플랜/사용량은 인증 보류로 미확인**이며 Free라고 추정하지 않는다. 로컬 Health의 D1 identity SELECT는 rows_read=1, rows_written=0이었다. 실제 Cloudflare CPU·D1 비용/계정여유를 실측했다고 표시하지 않는다.

현재 staging 진단Cron1개/production0개다. 계정5개 제한과 기존스케줄을 함께 확인한다. 과거 환경별2개 계획은 현재 배포에 적용하지 않으며 미래 일일정리는 DEV09에서 검토한다. 배포/provision guard는 실제ID·Free/당일 계정usage·15분 이내 근거·추가Cron슬롯을 검사하고 불명/초과시 중단한다. CF_ACCOUNT_EVIDENCE는 인증된 Dashboard를 확인한 운영자 근거이며 자동증명으로 취급하지 않는다. 현재 Actions는 공식 API의 당일 구독·사용량·인벤토리 snapshot을 자동 생성한다. 프로젝트 자체지표와 계정전체예산을 혼동하지 않는다.

Cloudflare 제공 [CPU/Workers GraphQL](https://developers.cloudflare.com/analytics/graphql-api/tutorials/querying-workers-metrics/) 조회 도구를 준비했다. 수치가 없거나 API스키마/권한이 맞지 않으면 실패하고0으로 대체하지 않는다. raw cpuTimeP50/P99의 provider단위를 확인한 뒤에만 ms로 환산한다. Worker 로그 wallTimeMs 및 로컬 workerd 시간은 원격CPU 기준선이 아니다. 실제 CPU기준선·원격계정지표는 DEV01 재개시 필수이며 RSS/HTML 프로파일은 DEV03에 남긴다.

확인일: 2026-11-11 (JST). 공식 문서 기준이며 계정 전체 사용량을 공유한다. 배포 전/각 DEV09 재검증한다. 요금이나 할당량이 바뀌면 운영을 축소하고 사용자 검토 없이 유료플랜으로 전환하지 않는다.

| 항목            | Free 한도 / 설계 영향                                                                 |
| --------------- | ------------------------------------------------------------------------------------- |
| Workers 요청    | 100,000/일, UTC 자정 갱신                                                             |
| CPU             | HTTP 및 Cron 각10ms; 대기시간은 CPU와 별개                                            |
| 외부 subrequest | 호출당50, redirect도 포함; 내부서비스는 별도한도, D1 쿼리는50/호출 기준으로 보수 관리 |
| 메모리/연결     | isolate128MB / 동시 outgoing6                                                         |
| Cron            | 계정5개; staging1개·production0개, scheduled wall time15분과 CPU10ms를 혼동하지 않음  |
| D1              | 계정10DB, 단일DB500MB, 계정총5GB                                                      |
| D1 일일 처리    | 읽기500만행 / 쓰기10만행, 인덱스쓰기도 가산; UTC 자정 갱신                            |
| D1 쿼리/복구    | 호출당50쿼리, Time Travel7일                                                          |

근거: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/). Workers/Cron/D1 기능은 Free에서 제공된다. 플랫폼 한도와 프로젝트 자체 보수적 budget은 구분한다.

## 운영 판단

Cron8회/일 + 일일정리1회 자체 요청량은 작지만 CPU10ms가 핵심 제약이다. DEV01은 Health/DB 진단을, DEV03은 RSS 파싱·D1·검증·템플릿까지 포함해 프로파일링한다. 초기1소스/호출, 최대본문256KiB·동시1·외부요청총20·D1쿼리20·예상CPU5ms 목표(성능 보장이 아님). 전국47현의 완주속도는 등록량/변경빈도/실측CPU에 좌우된다. 이 구조에서 전국실시간 또는 전수조사 완료를 보장하지 않는다. 개선이 필요하면 작은 작업으로 분리하고 다음 Cron으로 이월하며 무료 범위에서만 재설계한다.

Workers 요청80,000/일·D1 read400만/write80,000·DB400MB를 프로젝트 수집 예산 상한으로 두고 계정 타작업 여유를 차감한다. 실측은 D1 응답 meta와 Cloudflare metrics를 대조한다. 알 수 없는 사용량은 fail closed한다. CPU는 Date.now로 정확히 측정할 수 없으므로 런타임CPU 지표를 활용한다. 80% 접근시 경고·중요도낮은수집유예, 중복조회중단, checkpoint, 관리자 private 보고. 정리와 경고용 예산을 예약한다. Free 한도 도달시 요청/쿼리가 실패하고 수집 일부 중단이 가능함을 운영 보고에 명시한다.

큰HTML·PDF/OCR·JS렌더링·브라우저자동화·AI추론은 기본 실행경로에 넣지 않는다. 검증안된 외부서비스/Queues/KV/R2 등을 무료라고 가정해 추가하지 않는다. 미지원 소스는 별도검토 상태로 남기며 핵심 수집범위를 삭제하지 않는다. GitHub Public Actions는 CI/배포만 사용하고 수집용 개인서버로 사용하지 않는다. Reports private Actions는 계획하지 않는다. Telegram Bot API 및 GitHub Issues 알림만 사용하며 유료 이메일·검색·AI 호출은 없다. DEV00에서 실제 Cloudflare 계정사용량·배포/CPU 성능은 미검증이다.

## DEV02 로컬 측정

2026-11-11 위공식Workers/D1 limits·pricing을재확인했다. 계정인증/전체사용량/실CPU는여전히미확인이다. reports/dev02-benchmark.json은로컬workerd/D1의응답meta(rows_read/rows_written/size_after)와경과시간을기록한다. cpuTimeMs=null이며경과시간을CPU라고표시하지않는다. 96개실제Seed/92시설/4인물과별도2000개합성fixture를검증했다. 반복Import와DryRun의rows_written=0,25행검색1쿼리/25읽기를확인했다. 이수치는원격할당량/과금실측이아니다.

Import는Node관리도구에서여러작은batch를순차실행하므로50쿼리/Worker호출제한내처리량을보장하지않는다. Seed전체를Cron1회에서Import/조사하지않는다. 커서페이지최대100/정보원별간격을제공하고후속실행기가더작은무료예산을적용한다. 전국동시/실시간수집속도·원격CPU/대규모운영가능성은미검증이다. 인덱스쓰기비용을포함한실제로컬값은최종보고를따르며무료플랜자동전환/외부유료서비스는없다.

## DEV03 재확인과 처리 단위

2026-11-12 JST에 Workers/D1 공식 limits를 다시 확인했다. Workers Free의 CPU10ms/128MB/외부요청50·계정Cron5, D1 Free의호출50/DB500MB/계정5GB 기준을 유지한다. D1 batch는 statement별 비용과 API query 횟수를 구분한다. 실제 계정 플랜/여유·원격CPU는 계속미확인이다.

요청8·본문256KiB·동시1·5초/요청·30초 HTTP 단계·후보10·발견20·sitemap depth1/자식3으로 줄인 작은 단위를 사용한다. 후보 저장을 다음 step으로 나누고 긴 목록은 offset으로 이월한다. 일반/VTuber 예산을 분리하고 계정usage불명은거부한다. 로컬 CLI의명시적 local-budget는 Cloudflare를사용하지않는개발시험용이며 계정여유증거가아니다. Workers 기본전송기는peer보장불명으로차단하므로유료서비스를추가해해결하지않았다. 로컬 wall time을CPU라고표시하지않으며 [벤치마크](COLLECTION_BENCHMARK.md)를기준으로향후원격프로파일링한다.

## DEV-01R 원격 기반

계정 Free는 사용자 화면뿐 아니라 로그인된 공식 대시보드를 직접 확인했다. 구독 API403을 Free 성공으로 해석하지 않았다. 현재 계획은 staging 읽기 전용 진단Cron1개(0 */3 * * *), production0개다. 미래 일일정리 Cron은 DEV09에 별도로 검토한다. 이번 실제 시험은 기존3시간 Cron의 성공 지표를 확인해 매분 임시 Trigger를 설치하지 않았다. 향후 진단 도구를 사용하면 같은1개 슬롯만 임시 변경하고20분 안에 복원한다. 다른 프로젝트의 Cron은 조회만 한다.

CPU GraphQL의 cpuTimeP50/P99 단위는 실제 schema introspection에서 microseconds임을 확인했다. cloudflare-metrics.mjs는 단위를 재확인해1000으로 나눈 ms와 raw값을 함께 기록한다. 메모리 지표는 provider가 제공할 때만 기록한다. 로컬 경과시간/합성시험을 원격 CPU로 바꾸지 않는다.

Workers Logs Free의 현재200,000 events/day·3일 보관과 Traces를 확인했다. 2026-12-01부터 [Observability 요금](https://developers.cloudflare.com/observability/pricing/)의 Free0.5GB/day·7일 보관/한도 후 수집중단으로 변경 예정이며 유료 업그레이드/외부 export는 하지 않는다. 계정전체 허용량을 공유하므로 운영 재개 전 재확인한다.

## DEV04 구현 경계

DEV04도 Workers Free CPU10ms/128MB·외부subrequest50·D1쿼리50과 계정 전체 한도를 전제로 한다. 2026-11-13 공식 Workers limits/D1 pricing 및 D1.batch transaction 문서를 재확인했다. 후보 커서≤50/검증1후보 단위/최대8이미지·공지 pagination·조회 인덱스·로컬 D1 meter를 사용한다. 수천건 검증은 Node관리 도구의 여러 작업이며1Worker 호출 처리량이 아니다. unknown 계정 예산은 commit 차단, --local-budget은 로컬에만 유효하다. DEV01R CPU는 DEV04 성능 보장이 아니다. [측정](DEV04_TEST_REPORT.md).

## DEV04 실제 소형 표본

2026-11-14 JST staging고정검증3회/Health1회의공식GraphQL CPU P50=3.392ms/P99=8.608ms, memoryP99=3908122B·errors/subrequests0. 각검증의Health SELECT rows_read=1/rows_written=0이다. 원격검증저장/큰근거/시설다중공지/전체수집CPU를측정한것은아니다. DEV01R 기존기준선은유지한다. [수치와한계](DEV04_COMPLETION.md).

## DEV05 현재 구현

2026-11-16 공식 Workers limits와 D1 pricing을 재확인했다. Workers Free10ms/128MB/외부요청50, D1일읽기500만/쓰기10만/계정5GB를 기준으로 한다. DEV05는 로컬33문장/저장1건 소표본과 순수생성2000건을 별도 계측하며 Cloudflare CPU로 바꾸지 않는다. remote profile-posts는 staging 고정3회/SELECT만, mainCI·Free/계정전체예산 확인 후 임시버전과 정확한rollback을 사용한다. 원격전체검증/저장10ms 보장은 없고 구스키마의 실제생성OFF다. [검사와 한계](DEV05_TEST_REPORT.md).

## DEV05 실제 첫 CPU 표본과 보완

main ff79092d6620adb5a630921b556fe60842b5fdcc / Actions43872693538에서 고정합성212가중자 생성3회·외부요청0·D1각읽기1/쓰기0·정확한원본버전복구가 성공했다. 임시버전1f04e554-ea31-4f67-8336-f7864150300f의 공식GraphQL은 Health등을포함한5요청, errors/subrequests0, CPU P50=3.041ms/P99=19.583ms, memoryP99=5462999B였다. 이는 10ms 기준 충족으로 계산하지 않는다. 보고된 계정사용량은 요청6/D1읽기5·쓰기0/저장778240B/Cron1이며 지연집계다.

종료일미정 장기휴관의 잘못된 만료차단을 보완하고 단일휴관일 만료와 구별했다. 이어서 동일본문의 가중길이 재계산을 없애고, 생성 전용 임시 Worker를 수집/검증 진단과 분리했다. Workers ES2022의 native built-in이 대신하는 twitter-text3.1.0의 정확한23개 ES5 polyfill import만 alias하며 알고리즘/규칙/검증을 생략하지 않는다. 기본기능이 없으면 안전하게 실패한다. 공식원본44가중/방향사례를 최적화된 실제workerd에서 그대로 대조한다. [공식alias설명](https://developers.cloudflare.com/workers/wrangler/configuration/#module-aliasing). 번들축소나 로컬elapsed를 원격CPU성공으로 바꾸지 않고 새main/필수CI/Free예산/원본버전복구로 재측정한다.

## 추가 CPU 관측과 읽기 비용 보강

main53dcd7a12bd8e54e60e5f271039614db13f713ce의 전용/minified/native 진단43875528015는 고정합성210가중자3회와 정확한rollback에 성공했다. 임시버전f11f9bd7-336e-4c5b-8b8a-99cc92c4453b의 공식집계4요청은 P50=2.614ms/P99=20.720ms, memoryP99=3236140B·오류/subrequests0이었다. 첫 표본과 입력변형/포함Health수가 달라 엄밀한 동일조건 성능비교가 아니며10ms충족으로 표시하지 않는다.

이에 emoji가 존재할 수 없는 ASCII/일본어의 제한된 범위만 공식 parseTweet의 동일가중·URL 경로에서 emoji탐색을 생략한다. emoji 가능문자/결합문자/VS/보충평면은 그대로 full공식경로다. 전체허용범위와 원본emoji-enabled 결과를 대조하고 공식v3 fixture/실제workerd에서도 동등성을 확인한다. 8192 UTF-16 code unit을 넘는 공식과대fixture는 원본알고리즘의 기대값을 계속 검사하면서 프로젝트wrapper의 안전한 거부도 별도로 검사한다. 입력상한이나길이규칙을낮추지않는다. 새main/CI후실제CPU를재측정한다.

검토대기행이 많아도 제한된목록조회가 전체테이블을읽지 않도록0007_post_read_indexes.sql에 Verified부분covering index와(event_id,post_id)이력인덱스를추가했다.0001~0006은변경하지않는다. INDEXED BY로필수인덱스가없으면전체스캔대신fail-closed다. 격리D1의5,000 Review행+1Verified힌트에서2행읽기/0쓰기, 저장33문장/95읽기/4쓰기·반복0쓰기를관측했다. 인덱스추가의쓰기비용도포함한다.0007은E로컬/격리에만적용하며원격은계속0004다.

## 세 번째 실제 표본과 초기화 예산 분리

main714d01bafca05166b67a65fad2268fe410a402ed / 진단43879903909에서 고정210가중자3회/외부요청0/각D1읽기1·쓰기0 및 정확한이전버전복구에성공했다. 임시버전a9cb8d74-17c8-4393-8a2b-bf7a204ee1ab의공식집계는Health등포함5요청/P50=5.293ms/P99=23.064ms·오류/subrequests0이다. 이역시10ms충족으로계산하지않는다. Cloudflare는드문초과에buffer를두지만반복초과는1102로중단할수있으므로성공응답만으로CPU보장을하지않는다.

공식Workers한도는전역초기화1초와요청CPU10ms를구분한다. 이를명시적으로활용해고정31가중자의합성문자열로순수공식파서를전역초기화한다. 네트워크/DB/행사근거/실제검증을초기화로옮기지않으며요청마다모든실제본문을별도검사한다. Wrangler의공식startup시간을안전하게숫자로추출해요청CPU와함께기록하고새main/CI/staging/rollback에서확인한다. 초기화/요청수치가실제로없으면성공으로표시하지않는다. [공식startup한도](https://developers.cloudflare.com/workers/platform/limits/#worker-startup-time).

## DEV05 최종 측정과 완료 범위

최신 구현 main d56ebbb676bdbc16c8a069f847ae288e3a46ec56/PR21은 전체539개/32파일 및 npm run check/필수 CI를 통과했다. staging 진단43882405606은 고정합성210가중자 생성3회·각D1읽기1/쓰기0·외부요청0·정확한 원래버전 복구에 성공했다. 공식 집계는 임시버전1d200e4d-842e-42e2-9b54-648ec687cf79의 Health 포함4요청, CPU P50 4.453ms/P99 16.958ms, memoryP99 3236140B·오류/subrequests0이다. Wrangler startup22ms는 별도 초기화 예산이며 요청 CPU와 합치거나 경과시간으로 대체하지 않는다. 10ms 충족/전체 파이프라인 성능은 미확인이다. [25항목 완료보고·전체파일](DEV05_COMPLETION.md)에 실제 결과·로컬 비용·운영 제한을 구분했다. 원격0001~0004·생성/수집/알림OFF·production불변·active0을 유지하며 DEV06은 자동 시작하지 않는다.

## DEV05R CPU 조사

[측정 설계](CPU_PROFILE_DESIGN.md)·[원격 결과/미검증](DEV05R_CPU_REPORT.md)·[독립 실행/checkpoint 경계](FREE_EXECUTION_PIPELINE.md)를 따른다. 기존539목적·0001~0007·R01~R32/DEV06~10을 보존하며 원격0004/production불변·수집/알림OFF·SSRF fail-closed다. main/CI/Free 예산 후 고정340요청 비교와 의미 있는 순수 준비 변경의170요청 후속 실험을 완료했다. 중간404 실패3건도 보존하고 준비 marker 회귀 후 재검증했다. 각 실험은 정확한 finally rollback을 확인했고 지연 지표는 읽기 전용 재조회했다. 최신597개/39파일·실측의 범위와 누락은 [최종 보고](DEV05R_COMPLETION.md)를 따른다. 원격 실제 검증/저장 및 전체 운영 성능을 성공으로 추정하지 않는다.

## DEV-08 로컬 예산 단위

지역 한 단계는 47개의 고정 지역 상태와 최대 8개의 Source 페이지를 다룬다. 정책·호스트·큐의 transaction CAS를 포함한다. 지역·유형·VTuber lane은 독립적으로 이월할 수 있다. 주말 미리보기는 날짜 인덱스로 제한한 후보를 최대 16건 확인하고 최대 3개 부분을 만든다. 전체 로컬 미리보기 및 검증의 CPU·D1 호출 합계를 하나의 Free Worker invocation에 허용한다고 해석하지 않는다.

DEV-09/10에서 독립 invocation마다 10ms CPU와 D1 쿼리·계정 총 행 비용을 재검증한다. 로컬 합성 측정은 원격 공식 CPU 보증이 아니다. 추가 유료 자원을 사용하지 않는다. [Workers 한도](https://developers.cloudflare.com/workers/platform/limits/) · [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/)

## DEV-09 예산과 Observability

계정과 프로젝트의 예약을 구분하고, 일반 작업에는 보수적 예산의 80% 경계를 적용한다. 2026-12-01 이후 Free 계정의 Observability 공용 할당량은 0.5GB/일, 보존 7일이다. 진단용 100% 샘플링에서 실제 사용량을 확인하고 누락 위험을 평가한 뒤 변경한다. 운영 장부는 D1에서 보존한다. [측정과 보류](DEV09_FREE_BUDGET_REPORT.md)

## DEV-10 계정 검증

계정 전체 인증 집계·현재 진단 Cron CPU는 [Free 비용 보고서](DEV10_CPU_REPORT.md)에 기록한다. CPU 경로별 실측·계정 Observability 사용량이 불명확하면 실제 단계 활성화를 보류한다. 유료 자동 전환은 없다.

## DEV-10R-A 로컬 수집 전송

DNS·TLS·압축 해제는 승인형 Windows 로컬 수집 시 PC에 귀속된다. 신규 서비스·Workers 유료 전환·원격 데이터 쓰기 없이 사용할 수 있다. 새로운 경로의 공식 Cloudflare CPU는 미측정이다. [비용 및 한도](DEV10R_A_TRANSPORT_COMPARISON.md)
