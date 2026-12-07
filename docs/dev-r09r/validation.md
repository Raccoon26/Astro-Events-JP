# DEV-R09R 검증 및 재개 절차

## 실행 경계

기존 E:/Astro-Events-JP/repo에서 프로젝트 환경을 먼저 로드한다. PowerShell 세션의 TEMP/TMP, npm·Flutter 캐시, 분석 산출물과 합성 백업은 E:/Astro-Events-JP 아래를 사용한다. 원래 설계 원본 139개, 보존 메타데이터 2개, 마이그레이션 12개의 SHA-256을 독립적인 기존 기록과 대조했다. C:/Astro-Events-JP 및 D:/Astro-Events-JP 후보는 Dry Run에서 발견되지 않았다. 이전 자료는 삭제하지 않았다.

## 실제 실행 명령

| 검증                        | 명령 또는 경계                                                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 전체 백엔드                 | `npm run check`                                                                                                               |
| 채널과 복구 집중 시험       | `node_modules/.bin/vitest.cmd run tests/dev-r09-integration.test.mjs tests/dev-r09r-integration.test.mjs --maxWorkers=1`      |
| 쿼리 같은 조건 비교         | `node app/r09-local/benchmark.mjs --r09-baseline`                                                                             |
| 장시간 혼합 부하            | `node app/r09-local/soak.mjs`                                                                                                 |
| 러너 시작과 시나리오 점검   | `node app/r09-local/soak.mjs --smoke`                                                                                         |
| 예산 고갈 후 복구 집중 시험 | node app/r09-local/soak.mjs --recovery-probe                                                                                  |
| 앱                          | 기존 Flutter 버전과 잠금을 사용한 format, analyze, `flutter test --no-pub --flavor preview`, 별도 R08 루프백, Chrome WebAuthn |
| 빌드 및 합성 자산 격리      | PR #50의 Flutter/Android Windows 및 macOS unsigned iOS 워크플로                                                               |
| 외부 운영                   | R10의 통제 승인 계획으로 이월                                                                                                 |

장시간 러너는 같은 합성 fixture를 최대 60분 이상 정상 부하와 15분 이상 피크 부하로 사용하고, 이어서 uncertain 전송의 재시도 차단을 확인한다. 각 단계는 벽시계로 분리한다. 수락된 200·304와 예산 제한·경합·HTTP 오류를 별도 집계한다. stderr와 보고서는 프로젝트 보고서 디렉터리에 둔다. 프로세스 관측은 Node와 workerd의 실제 Windows CPU 누적, 메모리 및 핸들을 관측한다. 공식 Workers CPU의 증거는 얻지 않는다.

첫 장시간 실행에서는 60분 뒤 시험 회원의 세션이 만료됐고 피크 뒤 신규 작업이 제한되어 마지막 장애 주입에 도달하지 못했다. 현재 실행기는 세션을 45분에 갱신하고 피크 전에 uncertain 기록을 만든다. 복구 집중 시험은 일반 조회 503→200, 보호 예약 성공, 원래 전송 ID의 같은 날짜 중복과 다음 날짜 충돌을 확인했다. 합성 UTC 날짜를 넘겨 재개했으며 제공자 계정의 실제 초기화는 별도다.

## 누적 검증 경계

Windows E 체크아웃에서 백엔드 75파일·1,078개, 타입과 린트, staging/production Workers dry-run 빌드, Secret 검사, npm 의존성 감사, R01–R32 및 로컬 D1 검사를 통과했다. 이전 실패 기록은 E 보고서에 보존했다. 필수 CI의 최신 PR HEAD 상태를 별도로 확인한다.

같은 서명된 합성 콘텐츠에서 과학 근거 대조, 독립 편집 승인과 공개 DTO, Telegram A/B 모의 수신, X 수동 투고 기록을 확인했다. 실제 Flutter 미리보기에서 같은 콘텐츠를 표시했으며 200 응답 749바이트 → 동일 ETag의 304 빈 응답 → 저장된 Source 승인 철회 후 410으로 이어졌다. 304 뒤에는 제목을 유지했고 410 뒤에는 이전 상세를 화면에서 제거했다. Flutter의 기존 저장소 정책도 유지했다.

댓글·검색 집중 시험에서 작업 완료 뒤 이미 사용된 스트림으로 인한 오류를 881회 중 3회 재현했다. 격리 회원 어댑터가 Miniflare 응답을 보유한 동안 바이트를 확보하도록 변경한 후 같은 시나리오 876회에서 오류 0회를 확인했다. 원래 응답 크기·미디어 권한·공통 예산은 유지했다. 이 오류와 기존 R08R2의 JPEG ECONNRESET 기록은 각각 보존한다.

장시간 실행과 각 영역의 정확한 보안 판정은 별도로 확인한다. 특정 인증 세션, 디코더 또는 키가 무효인 경우를 의도적으로 주입하고 실제 장애로 분류하지 않는다. 모의 전송에서 확인한 성공은 R09R의 합성 증거이며 회원 또는 운영자의 외부 계정을 사용하지 않는다. 기존 R08R2에서 관측한 초과 JPEG 루프백 ECONNRESET의 단일 원인은 확정되지 않았다. 로컬 D1 5초, 실제 CPU 목표 및 전송 제한은 유지했다.
