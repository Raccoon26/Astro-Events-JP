# DEV-R10BR6 Queue 초기화와 Cloudflare Free 재검증

## 변경 및 측정 근거

BR5의 분리 구조와 시험 범위를 유지한다. BR5 코드와 보고서는 별도 보존 커밋 70bf12d544faf4d5ae7f8d15287eb276573a95cf에서 Draft PR #52와 해당 quality 검사에 반영했다. 이전 실측의 단일 Worker CPU 36.116ms, 분리 시 robots·DNS 5.133ms와 11.470ms, 마지막 별도 시작 9.416ms를 보존한다. [BR5 결과](../dev-r10br5/README.md) · [Draft PR #52](https://github.com/Raccoon26/Astro-Events-JP/pull/52)

기존 Queue 소비자 모듈을 네트워크와 서명·검역 모듈로 나누었다. 배포에서 고정 ESM을 분할하고 마지막 단계까지 XML 로딩을 연기한다. 암호화 모듈은 서명 단계에서만 최초로 필요하다. 동적 로딩은 해당 Queue invocation CPU에 속한다. 새로운 Queue나 Worker를 만들지 않으며, Cron 한 번과 기존 Queue 호출 네 번을 유지한다. [Worker 모듈 번들링](https://developers.cloudflare.com/workers/wrangler/bundling/)

| 빌드                             |     raw |    gzip |
| -------------------------------- | ------: | ------: |
| BR5 소비자 단일 모듈             | 48,738B | 15,892B |
| BR6 소비자 엔트리 및 정적 의존성 | 14,726B |  6,459B |
| BR6 소비자 전체 모듈             | 49,414B | 17,584B |
| 기존과 동일한 BR6 Cron           |  1,097B |    614B |

gzip은 모듈별 압축 크기의 합이다. BR6 초기 정적 그래프에는 서명 envelope와 XML 파서가 없고 원격에서 확인한 모듈 8개는 로컬 SHA-256과 일치한다. 동일 입력으로 두 버전을 로컬 Workerd에서 실행해 DNS 네 건·HTTPS 두 건, 캡처 ID·승인 지문 및 서명 검역을 대조했다. 로컬 벽시계와 소수 표본의 시작 프로파일은 Cloudflare 공식 CPU 조건에 사용하지 않는다. [CPU 프로파일링](https://developers.cloudflare.com/workers/observability/dev-tools/cpu-usage/) · [Workers 한도](https://developers.cloudflare.com/workers/platform/limits/)

DNS 전 승인 검사와 HTTPS 직전 승인과 요청 카운트 증가를 모두 보존한다. 후자는 원자적 D1 갱신이 승인·단계·세대·기한을 함께 검사한다. 갱신 거부 시 상태를 재조회해 실패 원인을 기록한다. 중복 전달이나 재시작으로 이미 승인된 요청을 다시 부여하지 않는다. 고정 합성 주소와 경로, DNS A/AAAA, 리다이렉트, 응답 상한, Ed25519 서명과 검증, 격리 저장 및 Profile A의 기존 전송 차단을 유지한다. Profile B의 DNS와 실제 TCP 피어 연결 결속은 입증되어 있지 않다.

## 원격 예산과 결과의 판정

기존 시험용 Queue와 Worker를 재사용하고 이전 DB와 폐기한 키를 보존했다. 별도 격리 DB 한 개에 새 실행 ID, 최대 3슬롯 및 일회성 시험 서명키를 적용한다. 수집 경로당 DNS 네 건·HTTPS 두 건·Queue 메시지 네 개, 전체 작업 기한 30초를 유지한다. Queue 배치 1, 동시성 1, 재시도 0이며 공급자 비용은 실제 read/write/delete를 따로 집계한다. 추가 유료 자원 및 운영 데이터 사용은 승인 범위에서 제외한다. [Queues 비용](https://developers.cloudflare.com/queues/platform/pricing/) · [Queues 제한](https://developers.cloudflare.com/queues/platform/limits/)

원격 조건은 필수 독립 호출 각각의 공식 invocation CPU 10ms 이하, 전 과정 검역 및 별도 PC 전원 증거다. 양수 startup 지표가 있는 호출과 startup 지표가 없는 호출을 구분하고 invocation 수치에서 시작 CPU를 감산하지 않는다. 제한된 재시험으로 P99 8ms나 실제 공식 정보원 운영을 판정하지 않는다.

## 첫 원격 서버 실행

2026년 12월 9일 23:43 JST 슬롯은 23:43:31.582에 시작하여 23:43:42.521에 완료됐다. Cloudflare에 배포된 기존 Worker 세 개를 대조했다. Cron · robots · RSS · 서명 · 검역의 공식 CPU는 각각 1.626ms, 9.700ms, 6.025ms, 3.112ms, 7.299ms였다. 두 합성 응답은 각각 0.418ms와 0.473ms였다. robots의 시작 지표 9.043ms는 invocation에서 빼지 않았다. A 2와 AAAA 2, HTTPS 2건, Ed25519 독립 검증과 격리 1건을 확인했다. 공급자 시험의 10ms 기준은 통과했고, PC OFF 확인은 별도의 슬롯에 해당한다.

## 두 번째 시험과 최종 후보

12월 10일 00:05 JST에 전체 HTTPS·Ed25519·격리가 완료됐다. robots·DNS 공식 CPU는 10.583ms이며 10ms 재현 조건을 충족하지 않았다. 별도 시작 CPU 8.923ms는 차감하지 않았다. 사용자 확인 종료 구간과 Windows 로그가 Cloudflare 실행을 포함했다. Windows BootType 1 및 전원 로그는 빠른 시작 동작을 나타내며 완전 종료 S5 실증은 보류했다. [Windows 전원 상태](https://learn.microsoft.com/windows/win32/power/system-power-states)

최종 후보는 정적 초기화에서 단일 Worker 스키마와 운영 예산 정책을 제거해 초기 그래프를 12,456B(gzip 5,710B)로 줄였다. 고정된 DNS 쿼리를 기존 URL 객체로 처리하고, 호스트 및 URL 일치·주소 검증 조건을 유지한다. 최종 로컬 Workerd 검역과 백엔드 1,159개가 통과했다. 세 번째이자 마지막 승인 슬롯에 이 빌드를 사용하며 독립 호출의 공식 CPU와 실제 PC 종료 상태를 따로 판정한다.

## 최종 원격 종료 실증

**CLOUDFLARE_FREE_CONTROLLED_TEST_PASSED**. 12월 10일 00:44 JST에 최종 소비자 버전 2a84cf77-c772-4c3a-9f4e-992163f3546c를 시험했다. 기존과 같은 Cron·합성 응답 버전에서 공개 robots 및 RSS, A 2개와 AAAA 2개, Ed25519 서명·독립 검증 및 격리 정산을 확인했다. 최종 소비자의 초기 정적 크기는 12,456B로, BR5 단일 소비자 48,738B 대비 74.4% 감소했다. 실제 원격 결과는 다음과 같다.

| 호출             | 23:43 첫 후보 | 00:05 첫 후보 재실행 | 00:44 최종 후보 |
| ---------------- | ------------: | -------------------: | --------------: |
| Cron             |       1.626ms |              6.584ms |         3.591ms |
| robots·DNS       |       9.700ms |         **10.583ms** |     **9.676ms** |
| RSS·DNS          |       6.025ms |              5.249ms |         4.543ms |
| 서명             |       3.112ms |              3.613ms |         3.135ms |
| 검증·XML·격리    |       7.299ms |              7.532ms |         8.299ms |
| 합성 robots 응답 |       0.418ms |              0.585ms |         0.910ms |
| 합성 RSS 응답    |       0.473ms |              0.475ms |         0.678ms |

robots 시작 CPU는 각각 9.043ms, 8.923ms, 7.377ms로 별도 관측했다. 최종 시료에서 나머지 Queue 단계의 startup은 0으로 집계됐다. 초기 후보의 초과 결과를 보존한다. 최종 CPU는 같은 환경의 통제 시험 한 슬롯 기준이며 장기 P99 8ms와 실제 운영은 후속 검증이 필요하다.

사용자는 같은 Windows 장비를 00:42~00:51 JST에 완전 종료했다고 확인했다. 종료·부팅 기록은 각각 00:42:04.313와 00:50:26.500, BootType은 0이다. Cloudflare의 전체 수집 시각 00:44:47.141~00:44:57.917이 그 사이에 있다. 00:05 슬롯의 빠른 시작 결과와 별도 근거로 분리했다.

세 슬롯 중 공개 HTTPS 6건, Worker DoH 12회 및 사전 DNS 6질의, 논리 Queue 메시지 12개를 사용했다. 해당 시험 구간 Queue의 공급자 합계는 36 operations다. 정리 전 계정 스냅샷은 Workers 52건, D1 읽기 612행·쓰기 133행, 저장 합계 925,696B이며 격리 DB는 읽기 290행·쓰기 70행이었다. Free 조건에서 수행했고 신규 유료 자원·요금제 변경이 없다. 실제 청구액은 독립 조회하지 못했다.

시험 DB의 지속 정지, Cron 0, 공개 routes 및 Preview 비활성, 한시 키의 폐기와 Queue 중지·생산자 0·소비자 0·백로그 0을 후속 조회로 확인했다. 기존 시험 DB와 증거를 보존했다. 백엔드 1,159개, Flutter 61개, 별도 루프백 1개, Chrome WebAuthn, R04 및 R06 로컬 계약이 통과했다. 디자인 139개 및 운영 migration 12개는 기준 SHA-256과 일치한다. DEV-R02의 기존 판정은 READY_FOR_CONTROLLED_TEST이며 실제 공식 정보원 운영의 보안 및 승인 조건은 남는다.
