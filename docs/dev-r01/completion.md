# DEV-R01 계약과 인수 근거

기준 Astro main `9ab04e0bc5e83a70814faff445704e468e32e7f3`. 기존 main CI 850건과 승인된 staging 배포가 성공한 커밋이다. 진행 단계는 **계약·합성 검증**이다. [기준 CI](https://github.com/Raccoon26/Astro-Events-JP/actions/runs/47547334246) · [기준 staging 배포](https://github.com/Raccoon26/Astro-Events-JP/actions/runs/47547845778)

| 요구 절       | 근거 · 인수                                                                                                                                                                                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–2 작업·보존 | E 드라이브 환경 검사, 작업 트리/기준 커밋, 0001–0012·기존 src·테스트·워크플로 Git blob 대조, 139개 디자인 원본 SHA-256. DEV-00–10R-A 완료 이력, [기존 R01–R32](../../REQUIREMENTS.md), [DEV-R00 추적](../../DEV_R00_REQUIREMENTS_TRACEABILITY.md)은 보존 |
| 3 화면·브랜드 | [68개 화면 계약](screen-contract.md)에서 시안별 경로·데이터·상태·API 구분. [화면 감사 테스트](../../tests/astronomy-screen-contract.test.ts)가 시안 파일과 v2 경로를 대조                                                                                |
| 4 Foundation  | [재사용 및 권리](foundation-contract.md)의 SHA 고정과 CI 확인. 자체 코드 이식 및 플랫폼 출시 자격은 권리·승인 대기                                                                                                                                       |
| 5 데이터      | [DTO v1](data-contract.md), [검증 로직](../../src/astronomy/decode.ts), [합성 시험](../../tests/astronomy-contract.test.ts)에서 12개 상세 모델, 증거·지표·판본·검색·Telegram                                                                             |
| 6 과학·권리   | [출처와 권리](source-rights.md), [채널 판단](../../src/astronomy/disclosure.ts). 권리·출처 미확정 자료는 기본 보류. 실제 자산 권리 부여 0건                                                                                                              |
| 7 운영비      | [한도와 7개 MAU 모델](free-operation.md). 회사 인프라와 신규 유료 호출 없음. 무인 전송 검증은 DEV-R02의 별도 승인                                                                                                                                        |
| 8 검증        | 기존 850개 테스트의 파일·목적 유지, 새 DTO·시안 추적 회귀. npm run check로 타입·lint·build·Secret·npm audit·로컬 D1 확인                                                                                                                                 |
| 9 GitHub      | `dev/dev-r01`에서만 개발, 최신 HEAD quality 및 main 보호 적용. 병합·후속 배포 결과는 해당 GitHub 체크와 운영 조회를 근거로 판정                                                                                                                          |
| 10 인수       | [마스터 로드맵](../../DEV_R00_MASTER_ROADMAP.md)의 R02 진입 조건을 적용. 안전 전송/실제 공급자 시험에는 명시적 승인 필요                                                                                                                                 |

병합 전 운영 읽기 확인은 staging/production 각각 Health 200, 양쪽 원격 D1 최종 적용 0004, Collection/Notifications=false, staging cron 1/production 0, 기존 Worker 외부 수집 fail-closed다. DEV-05R의 공식 CPU P99 목표와 emoji·cold 미검증 제한은 그대로다. 이번 계약 로직은 기존 Worker 진입점·런타임 모듈 연결, DB migration 및 실제 외부 호출을 포함하지 않는다.

제품 운영 전에는 독립 승인된 소수 출처 후보, 원격 TLS peer 증거 및 연결 정책, 플랫폼별 권리 및 실제 Free 계정 사용량, 복구·권리 철회 전달 이력을 실증해야 한다. DEV-R02의 코드·실험 착수는 별도 요청에 따른다.
