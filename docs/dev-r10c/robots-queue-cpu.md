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
