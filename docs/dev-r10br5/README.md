# DEV-R10BR5 온전한 HTTPS 수집의 Cloudflare Free CPU 및 PC 종료 실증

## 시험과 운영 경계

기준 main은 `f52642576c2d8efb7c037c3bc95bff991da81639`, 시험 시작 HEAD는 `ba5bf42d7a4632254457a2720c74800012c487fc`다. [DEV-R10BR4](../dev-r10br4/README.md)의 최종 경량 수집기를 전용 Cron Worker 하나로 우선 측정한다. 별도의 합성 응답 Worker가 고정 HTTPS 호스트의 `/robots.txt`와 `/r10br2/rss.xml`을 제공한다. 가입·발송·광고·실제 정보원·운영 DB 연결은 이 시험 범위에서 제외한다.

각 수집 연결 직전 고정 Cloudflare DoH에서 전체 A/AAAA 응답을 검사하고 두 RRset이 작업 중 동일한지 확인한다. 요청 및 응답 상한, 관리형 TLS, 수동 리다이렉트 검사, 현재 슬롯·승인·중지 검증, Ed25519 scope와 격리 원장의 replay 및 중복 방지를 유지한다. DNS 관측과 송신 연결의 결속 및 실제 피어는 독립 검증되지 않는다. Profile A·실제 출처 승인·운영 Worker fail-closed 정책은 기존 계약을 따른다.

## CPU 측정 방법

| 경로                  |               업로드 번들 | 공식 invocation CPU | 별도 공식 startup CPU |
| --------------------- | ------------------------: | ------------------: | --------------------: |
| BR4 구버전 전체 경로  |                304.17 KiB |            35.570ms |              28.649ms |
| BR4 경량판의 DNS 중단 |                 46.59 KiB |             5.506ms |               6.384ms |
| BR5 초기 실증 빌드    | 46.62 KiB, gzip 15.46 KiB | 원격 실증 기록 참조 |   원격 실증 기록 참조 |

경량 빌드는 Node 호환 계층과 범용 과학 어댑터를 제외하고 DNS 파싱과 XML 스캔 범위를 좁혔다. 업로드 크기는 구버전 대비 84.7% 작다. 공급자의 두 종류 CPU 지표는 원본 그대로 기록한다. 35.570ms의 개별 함수별 원인은 그 배포에서 공급자 프로파일을 얻지 못해 확정할 수 없다. 경량판의 DNS 실패 표본은 전체 실행 비교에서 제외한다. [Cloudflare Free 및 startup 한도](https://developers.cloudflare.com/workers/platform/limits/) · [공식 프로파일링 방법](https://developers.cloudflare.com/workers/observability/dev-tools/cpu-usage/)

Wrangler의 동일 드라이런 패키지를 Workerd에서 프로파일링하고, Cron에서 HTML이 아닌 고정 합성 RSS의 로컬 검역 완료까지 검증했다. 초기 startup 프로파일은 3개 표본이었고 실행 프로파일에는 기다리는 구간이 길게 나타났다. minify·샘플링·가상 I/O 조건을 감안해 함수별 생산 CPU 수치나 병목의 기여율로 사용하지 않는다. 네트워크 및 D1 대기 시간과 공식 invocation CPU를 구분한다. 검토 대상 함수는 전역 초기화, DoH JSON, URL·주소 검증, D1 예약·승인·정산, robots, 스트림·디코딩, SHA-256, Ed25519 키 인수·서명·검증, XML 및 검역 직렬화다.

현재 단일 수집 Worker의 시험 프로세스는 최대 3회 논리 실행, 실제 HTTPS 12건, DNS 24회, 응답당 256KiB, 단일 요청 5초, 작업 30초로 제한한다. Cloudflare 측 독립 단계가 필요한 경우 Free Queues를 검토할 수 있다. 소형 메시지 24개는 정상 전달 기준 72 operations이며 재전달은 읽기를 추가 소비한다. Free 적용 10,000 operations/day와 24시간 보존을 별도 확인한다. 같은 invocation 내 함수 분리나 Service Binding을 CPU 분리의 실증으로 취급하지 않는다. [Queues 가격](https://developers.cloudflare.com/queues/platform/pricing/) · [Queues 한도](https://developers.cloudflare.com/queues/platform/limits/)

## 검증 및 증거 보존

새 회귀 시험은 minify한 수집기 엔트리를 Workerd에서 실행한다. 합성 A/AAAA만 반환하고 공개 요청은 정확한 두 경로만 로컬 fixture에서 모의한다. D1의 `signed-quarantine` 결과와 DNS 4건 및 HTTPS 2건의 순서를 검증한다. 원격과 로컬 모듈의 SHA-256을 대조하고, 지정 슬롯의 D1 시작·완료 기록과 같은 버전의 Cloudflare Analytics를 비교한다. 실제 PC OFF는 사용자가 보고한 종료·재시작 구간을 공급자·D1 시각과 대조한다. 단일 또는 소수 공식 CPU 표본은 장기간 P99 8ms를 뒷받침하지 않는다.

전용 시험 DB는 종료 후 지속 정지한다. 시험 Cron, 공개 주소 및 Preview를 끄고 한시 서명 키의 폐기를 확인한다. 운영 Profile A, 114개 행사 정보원 및 15개 천문 후보, 일 최대 선택 16건 및 시도 32건, JST 09:00 이후 제한 복구 정책은 기존 승인 범위에 따른다. 실제 소스의 수집 주기는 계정 여유·공식 CPU·D1 실증 전까지 변경하지 않는다.

## 조건부 독립 실행 구성

최종 경량 단일 Worker의 첫 실제 전체 경로가 36.116ms로 10ms를 초과해 Queue 후보를 시험한다. 예약 Worker 1,097B는 D1의 현재 슬롯을 원자적으로 예약하고, 별도 48,738B Worker가 robots·RSS·Ed25519 서명·검증과 격리를 네 번 호출로 처리한다. Source와 호스트·경로는 정적으로 고정되며 Queue 메시지는 슬롯·세대·단계만 전달한다. 중간 콘텐츠가 저장되는 격리 D1 테이블은 운영 migration에 포함하지 않는다.

각 단계는 슬롯과 승인 스냅샷, 지속 정지 및 최초 시작으로부터 30초 이내를 확인한다. 원자적 phase claim으로 중복·역순 메시지를 차단한다. DNS·HTTPS는 동일 단계에 두고 robots와 RSS의 두 DNS 스냅샷을 비교한다. 두 번째 요청 전에 robots 검사 및 최소 1초 대기를 보존한다. Queue의 메시지 대기는 30초 기한에 포함한다. 확정되지 않은 enqueue는 이전 단계를 재실행하지 않으며 슬롯이 미완료로 확인된다. 승인·서명·격리 계약은 단일 수집기와 공유한다.

## 요구사항 영향

| 영역                            | DEV-R10BR5에서 확인한 범위                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| R09·R10·R23                     | 운영 Cron·Profile A·출처 승인 정책 유지. 합성 슬롯과 고정 DNS/HTTPS 경계에서만 독립 실행  |
| R19·R20·R21                     | 현재 승인과 지속 정지를 확인하고 중복 캡처를 격리 원장에서 제거. 기존 발송·보존 계약 유지 |
| R22·R24                         | Workers Free 계정 증거 및 유한한 Queue 정책. E 내부에 로컬 조사·실행·검사 결과를 보존     |
| R28·R29·R30                     | 기존 테스트, 보호된 PR, 운영 migration 보존. 추가 표는 격리 DB에만 생성                   |
| R01–R08·R11–R18·R25–R27·R31–R32 | 기존 기능·설정·운영 게이트 보존. 해당 모듈 구현에 변경 없음                               |

기존 요구사항 매핑과 보안 감사를 전제로, 이번 변경이 영향을 주는 시험 진입점·격리 스키마·암호 검증·비용·복구를 위와 같이 재대조했다. [기존 R01–R32 정의](../../REQUIREMENTS.md) · [앞선 DEV 감사](../dev-r10b/audit.md)

## 실제 결과와 릴리스 판정

**READY_WITH_LIMITATIONS.** 2026년 12월 9일 JST에 승인한 논리 슬롯 세 건에서 지정 합성 HTTPS·Ed25519 검증·격리 결과를 각각 얻었다. 분리 경로 두 건은 동일한 Cloudflare Worker 버전에서 실행했다. 표는 Cloudflare Analytics의 invocation CPU이며 독립 호출의 수치를 합산해 Free 한도와 비교하지 않는다.

| 경로               | 22:05 단일 Worker | 22:34 Queue |  22:58 Queue |
| ------------------ | ----------------: | ----------: | -----------: |
| 전체 단일 Cron     |          36.116ms |           — |            — |
| 예약 및 Queue 진입 |                 — |     4.347ms |      2.624ms |
| robots 및 DNS      |                 — |     5.133ms | **11.470ms** |
| RSS 및 DNS         |                 — |     2.674ms |      6.698ms |
| 서명               |                 — |     1.616ms |      3.621ms |
| 검증·XML·격리 정산 |                 — |     3.986ms |      8.057ms |
| 공개 robots 응답   |           1.016ms |     0.424ms |      0.613ms |
| 공개 RSS 응답      |           0.516ms |     0.335ms |      0.359ms |

최초 단일 Cron의 별도 시작 CPU는 12.278ms였다. 두 분리 실행에서 robots 처리의 별도 시작 CPU는 각각 4.449ms와 9.416ms였다. 초기화가 CPU 편차에 기여할 수 있지만 공식 시작 CPU를 invocation 값에서 차감하지 않았다. 두 번의 분리 표본으로 장기간 P99 8ms를 입증할 수 없다.

마지막 수집은 22:58:24.900에 시작해 22:58:35.062에 완료됐다. 사용자가 보고한 PC 종료 구간 22:50~23:05 JST에 포함된다. 작업 Windows 호스트에서는 해당 구간의 부팅·종료 이벤트를 찾지 못했고 22:52에 로컬 명령이 실행된 기록도 있으므로, 전원 상태를 사용자 확인과 분리해 보존한다.

시험 수집 총계는 공개 HTTPS 6건, Worker DoH 12회 및 사전 DNS 6질의다. 시험 Queue는 8건 쓰기·8건 읽기·8건 삭제에 24 operations를 사용했다. 서명 영수증은 세 건을 확인했고 동일 합성 항목은 검역 원장 한 건으로 중복 제거했다. 원격 종료 확인에서 시험 DB는 지속 정지이고 시험 Worker 세 개의 Cron·공개 주소·Preview와 임시 키는 비활성이다. Queue는 일시정지됐고 생산자·소비자·잔여 메시지는 0이다. Workers Free에서 시험했고 신규 과금 대상 제품은 연결하지 않았다.

최종 로컬 검사는 1,157개 백엔드 시험, Flutter 61개와 별도 루프백, Chrome WebAuthn, 타입·린트·빌드·보안·D1 무결성을 통과했다. 기존 R09 복구 시험의 일시적 시간 초과는 원본 제한에서 전체 재실행해 통과했다. 디자인 139개와 운영 migration 12개는 일치한다. 마지막 실제 CPU가 10ms를 초과해 PR #52를 Draft로 유지한다. DEV-R02는 READY_FOR_CONTROLLED_TEST이며 실제 정보원 운영과 장기 CPU 검증은 보류다.
