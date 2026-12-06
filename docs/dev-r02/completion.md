# DEV-R02 요구사항과 인수 검증

기준 커밋 `9ea57e916119317dc6e70336b6e59c3d7c8cbcb2`. DEV-00–10R-A와 DEV-R00/R01의 코드·정책·디자인 및 R01–R32를 보존한다. 로컬 격리 검증의 판정은 **READY_FOR_CONTROLLED_TEST**다. [비교](provider-comparison.md) · [구조](isolated-design.md) · [실증 승인안](controlled-test.md)

| 범위           | 증거                                                                                                                                                                                                                    |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 보존과 환경    | E 드라이브, 기본 897개 테스트, 139개 v1/v2 원본 SHA-256, 0001–0012, 공개 패키지와 기존 Worker 빌드/배포 파일 차이 검사                                                                                                  |
| 승인과 전송    | DEV-10R-A pinned Node 모듈 및 기존 HTTPS·DNS 검증 동작 보존. 신규 예약과 인수는 합성 DB·transport만 받는다. [기존 감사](../../DEV10R_A_SECURITY_REPORT.md) · [Node HTTPS 회귀](../../tests/dev10r-a-transport.test.mjs) |
| 예약·경합·복구 | [격리 D1 시험](../../tests/unattended-runner.test.mjs)의 슬롯/lease CAS, 예산, Source 간격·Retry-After, source revocation, 별도 lane, ETag와 idempotency                                                                |
| 인증·replay    | [Ed25519 시험](../../tests/unattended-envelope.test.ts)의 audience, 본문 해시, expiry, scope와 rotation. 서로 독립된 두 D1에서 수신·중복·scope·동시 적용 확인                                                           |
| 요구사항·비용  | 기존 R09/R10/R22/R23/R31/R32의 일정/예산/보안/동의 유지. 나머지 R01–R32 및 [R00 추적](../../DEV_R00_REQUIREMENTS_TRACEABILITY.md)과 [R01 계약](../dev-r01/completion.md) 보존                                           |
| QA             | npm run check에서 기존 테스트 및 신규 회귀, 타입·린트·빌드·Secret·의존성·로컬 D1 검사. 원격 CPU·cold-start·PC OFF·관리형 권한은 승인 전 미실증                                                                          |

기존 production 플래그, Cloudflare 진단 및 staging workflow는 기존 승인 범위를 따른다. 실제 인증 교환과 관리형 네트워크 확인은 CI 합성 fixture와 구분한다.
