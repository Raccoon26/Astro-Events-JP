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
