# DEV-R10C 첫 robots·DNS Queue 호출 개선

04:26 JST Pilot은 시험 전송과 검역에 성공했고 첫 robots·DNS 호출의 공식 CPU 10.099ms로 정산을 거부했다. 별도 시작 CPU는 8.546ms였다. 직전 R10C 표본은 6.060ms, BR6 표본은 9.676ms였다. 이 수치들은 서로 다른 호출의 관측값이다. 원격 CPU의 세부 구간별 기여는 공급자 자료에 없다. [이전 실측](personal-operation-acceptance.md)

## 빌드와 실행 경로

실제 시험 배포 진입점과 같은 esbuild 옵션으로 정적 import를 재귀적으로 추적했다. 기존 protected D1 초기화가 스키마를 가져오던 모듈이 서명·검역을 정적으로 가져왔다. 이 경로로 인해 개별 단계의 동적 import가 있어도 XML 파서와 서명 코드가 첫 호출의 초기 모듈에 남았다. 기존 DDL을 런타임에서 분리해 이 연결을 끊었다. 이전 스키마 export와 격리 D1 DDL은 같은 기능을 유지한다.

| 측정                                  |   기준 | 변경 후보 |
| ------------------------------------- | -----: | --------: |
| 정적 시작 모듈의 바이트 합계          | 50,552 |    13,819 |
| 비동기 청크를 포함한 전체 번들 바이트 | 50,971 |    48,507 |
| phase 0 선점 쿼리가 반환하는 필드     |     10 |         3 |
| 정상 1단계의 D1 작업 수               |      5 |         5 |

첫 선점에는 deadline 및 오류 결과에 필요한 주소 개수만 반환한다. 고정된 DoH URL 문자열 및 점으로 끝나는 DNS 이름을 재사용한다. 조회마다 기존 URL 객체, 한 쌍의 bounded UTF-8 JSON 응답, A·AAAA 질문과 응답 소유자, 공개 주소 및 정규화 검사를 적용한다. RRset 정렬·중복 제거 및 RSS 단계 비교, HTTPS 제한, robots 평가, D1 승인 재확인과 Queue 전달 가드를 유지했다. 실제 Profile B의 TCP 피어 결속은 미해결이다.

D1 경로를 각각 계량했다. 정상 첫 단계는 선점, DNS 전 승인 읽기, HTTPS 예산 예약, 응답 저장과 단계 갱신, Queue 전달 전 승인 읽기를 수행한다. AbortSignal·시간 제한과 본문 읽기 한도는 같은 단위로 적용된다. 로컬 측정에는 합성 네트워크 응답과 메모리 SQLite를 사용했다. Cloudflare 계측의 invocation CPU·시작 CPU·wall-clock을 구분하며 시작 CPU를 호출 CPU에서 차감하지 않는다. [공식 CPU 한도](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) · [CPU와 wall time 계측](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/#cpu-time-per-execution)

## 합격 기준

변경 후보의 첫 검사는 지정 아키텍처와 동일한 격리 Queue, D1, 합성 HTTPS 경로의 실제 Pilot 한 회다. 초기 등록은 설정한 슬롯을 실행할 수 있게 하는 준비 증거다. 실제 수집을 선점하면 누적 10회 한도에 포함한다. 개별 필수 invocation CPU 10ms 이하, 동일 후보 연속 성공 3회, 그중 PC 완전 종료 최소 1회, 안정성 29/30회 이상 기준을 적용한다. 7ms는 목표다. P99 8ms와 환경별 300개 표본은 장기 연구로 유지한다. [개인용 운영 기준](personal-operation-acceptance.md)

## 2026-12-12 PC 종료 실증 결과

사용자가 확인한 PC 종료 구간은 09:49~10:14 JST다. Windows 로그의 종료는 09:49:14, 다음 부팅은 10:14:10이었다. 실제 Cron 수집은 09:54:20.364에 선점했고 합성 HTTPS, Ed25519 서명 및 격리 D1 검역을 09:54:31.898에 완료했다. DNS는 공인 A 2개·AAAA 2개를 검증했다. 정산은 CPU 초과로 보류했고, 09:57:19에 영속 정지했다. 공개 주소·Preview·키·Cron 자동 종료는 10:03:20에 확인했다. 이후 이미 전달된 두 Cron 호출은 정지 상태에서 수집 없이 끝났다.

| Cloudflare 호출        | 공식 invocation CPU |          시작 CPU |
| ---------------------- | ------------------: | ----------------: |
| 계정 계측              |             8.315ms |           4.257ms |
| 선점·Queue 전달        |             4.412ms |           4.279ms |
| 첫 robots·DNS Queue    |        **10.249ms** |           8.845ms |
| 합성 robots 응답       |             2.695ms |           7.026ms |
| RSS·DNS Queue          |             5.798ms |               0ms |
| 합성 RSS 응답          |             1.053ms |               0ms |
| Ed25519 서명           |             3.311ms |               0ms |
| 서명 확인·XML·D1 검역  |             6.178ms |               0ms |
| 정산 확인 및 영속 정지 |             6.627ms |           5.170ms |
| 주소·Preview·키 차단   |             9.300ms |           6.760ms |
| Cron 종료              |             6.233ms |           5.073ms |
| 종료 뒤 도착한 두 Cron |   3.111ms / 2.924ms | 6.086ms / 4.215ms |

13개 표본을 활성 버전과 승인 시각에 모두 대응했다. 첫 Queue 호출은 이전과 같은 LAX에서 10.099→10.249ms였고 wall-clock은 1,344.787→1,193.080ms였다. 두 호출의 GC CPU는 0이었다. 로컬에서 새 Node 프로세스를 번갈아 실행한 8쌍의 import wall P50은 6.958→3.376ms였고 전체 첫 호출 wall P50은 39.652→39.738ms였다. 정적 로딩 감소는 확인했지만 공식 호출 CPU 개선이나 개별 DNS·D1·Queue 단계에 대한 CPU 귀속은 입증되지 않았다. 첫 호출의 시작 CPU는 별도 기록했다.

격리 D1 조회 집계는 자동 종료 직후까지 38쿼리, 158행 읽기, 35행 쓰기였고 시험 Queue는 12 operations였다. 정리 후 Queue 일시정지·생산자 0·소비자 0·backlog 0, 세 시험 Worker의 Cron 없음·공개 주소 OFF·Preview OFF·시험 키 0과 후보 버전 제거를 확인했다. UTC 당일 계정 조회는 Workers 14회, D1 7,286행 읽기·1,070행 쓰기, Queue 12 operations였다. Free 플랜은 확인했으며 실제 청구 조회는 권한 부족으로 미검증이다.

**Pilot 4/10회 사용, 남은 6회.** PC 종료 상태에서 독립 구동은 확인했으나 10ms 상한 초과로 성공 정산 0회, 연속 성공 0/3회, 합격한 PC 종료 Pilot 0회, 안정성 0/30회다. 이 후보의 추가 시험은 보류한다. 다음 시험은 실제 첫 Queue 호출 비용을 낮추는 변경과 동일 후보의 원격 검증이 필요하다. PR #53은 Draft를 유지한다.
