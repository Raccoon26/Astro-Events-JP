# DEV-R10BR2 제한 원격 실증 준비

**READY_WITH_LIMITATIONS**. 실제 PC OFF 원격 실증은 보안 정책과 원격 실행의 별도 승인, IPv4 전용 통제 endpoint 및 계정 Free 확인을 기다린다. DEV-R02 `READY_FOR_CONTROLLED_TEST`와 엄격한 Worker Profile A의 차단을 유지한다. [실행 승인서](approval.md) · [수집 주기와 사용량](cadence.md)

기존 R10BR Profile B의 Source·DNS·redirect·권리 검사를 그대로 유지했다. 별도 진단 Worker 후보에는 운영 바인딩·Cron·HTTP 공개 경로를 추가하지 않았다. 기본 collector 엔트리에는 실제 네트워크 어댑터가 없으며 HTTP 요청에는 404를 반환한다. endpoint 후보는 hostname을 명시적으로 구성한 경우에만 합성 RSS와 robots를 응답한다. 현재 두 구성 모두 route, Preview URL, `workers.dev` 및 Cron이 비활성이다. 기존 자동 배포 로직에는 포함하지 않았다. 실제 시험 대상이 승인된 뒤에만 그 호스트에 한정된 관리형 DNS/HTTPS 어댑터와 구성 파일을 확정한다. IANA 예시 도메인은 합성 시험에만 사용한다.

시험 전용 D1의 preseed 슬롯은 최대 3개이며 각 슬롯은 트랜잭션에서 한 번만 claim한다. 요청 전 최대 4회의 permit를 원자적으로 소비한다. 중복 Cron, 실패, 무효 슬롯 및 지속 정지는 요청 용량을 다시 부여하지 않는다. 기한을 넘기는 일을 방지하는 기존 R02 시간·크기·승인·lease도 보존한다. 로컬에서 같은 날짜·격리 DB로 기존 Profile B, Ed25519 인수와 R03 검역을 연결했다. Worker 시험 스키마는 운영 migration이 아니다.

| 감사 범위                         | 근거                                                                                                                                                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R01–R32와 기존 확장 상태          | [요구사항](../../REQUIREMENTS.md) · [R10BR 추적](../dev-r10br/audit.md). 운영 Worker, 수집·발송, Source Registry, 광고 정책, 기존 migration·디자인 불변                                              |
| 시험 권한, 외부 범위, 중단과 재개 | [진단 코드](../../src/unattended/trial-worker.ts) · [endpoint](../../src/unattended/trial-endpoint.ts) · [격리 테스트](../../tests/r10br2-trial.test.mjs) · [Profile B 통제](../dev-r10br/README.md) |
| 실제 Free 및 가용량, 최적화       | [계정/승인](approval.md) · [주기·예산](cadence.md). 로컬 또는 집계 CPU를 Profile B 실측으로 인정하지 않음                                                                                            |
| GitHub 및 출시                    | `dev/dev-r10b` [Draft PR #52](https://github.com/Raccoon26/Astro-Events-JP/pull/52). 두 승인과 원격 증거를 확인하기 전 Draft, DEV-R10C 별도 승인                                                     |
