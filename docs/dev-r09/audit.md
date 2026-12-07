# DEV-R09 요구사항 추적

기존 요구사항 번호와 계약, 검증 링크는 `requirements-coverage.json` 및 이전 DEV 보고서에서 유지한다. 다음은 R09 작업 범위의 영향, 기존 증거와 추가 게이트다. 구조 감사와 동작 시험의 증거를 구별한다.

| 단계 | 기존 증거 및 R09 영향 | 남은 검증 |
| --- | --- | --- |
| DEV-00–04, 01R | 레지스트리·47현·VTuber, 검증, 출처 승인, TTL, 증거·권리, 기존 D1 및 SSRF 경계 유지. | 승인 출처 실제 연결 이후의 공식 CPU와 실제 발견. |
| DEV-05, 05R | X 가중 제한, 렌더러, 13종 서식 및 10 ms 한도 그대로 유지. | cold/emoji P99 8 ms와 원격 파이프라인 재실측. |
| DEV-06, 06R | Telegram A/B, 콜백, 이메일, Private Reports, 기존 사용자 실제 수신 이력과 uncertain 보존. | 실제 버튼, 네트워크 장애 재현 및 원격 end-to-end. |
| DEV-07–10R-A | 행사 식별·변경·예약, 공정성·주말, 복구·보관·예산, 승인된 Node 피어/TLS 검사 유지. | Worker 직접 수집 fail-closed, 운영 입구 및 운영 스키마 승인 대기. |
| R00 / R01 | 12개 콘텐츠 계약, 초기 플랫폼 및 비용·저작권·Foundation 고정 기준 유지. | 권리·채널 승인과 실제 스토어 환경. |
| R02 / R03 | Ed25519 인수, lane, 승인, 정규화 검역, 재전송 및 취소를 R09 통합 시험에서 사용. | PC 종료 상태의 관리형 실증과 실제 정보원 승인. |
| R04 | 권리와 최신 판본 검증을 수행한 후 공개 ETag. 복구 시 판본 잠금 적용, 오래된 ETag 차단. | 원격 API·읽기 부하 및 권리 원장의 복원. |
| R05 | 5탭·디자인·공개 목록·검색과 오프라인 계약. 배포 빌드의 합성 자료 격리. | 실제 Android/iOS 기기·접근성, HTTP 재검증의 Flutter 연결 및 계정 프로파일. |
| R06 | 회원·게시판·갤러리의 기존 접근 검사 유지. 일반 목록 D1 최적화, 과다한 차단 후보 및 인기 동점 시험, 합성 사진 품질 시험 추가. | HEIF 기기, 실제 검역 CPU 및 장기 저장, 최신 삭제 원장. |
| R07 | 검증된 합성 콘텐츠에서 판본별 X 초안을 생성하고 멱등성 확인. Telegram은 기존 모의 계약을 보존. | 동일 캡처에서의 실제 A/B 실증, X 실제 공급자 없음. |
| R08 | 기존 관리자 패스키·역할·독립 승인·광고 두 슬롯·신고와 회귀를 보존. | 광고 소재 검역, 사용자 접수 이의 제기와 독립 복구 승인. |
| R09 | 계정 예산 CAS, 승인 철회에 따른 ETag 무효, 합성 스냅샷·D1/R2 복구, D1 목록 실측 변경 및 7 MAU 모델. | 계정 예산 전 경로 적용, DB/객체 복구 원장, 장시간/피크 부하, 실제 기기 프로파일과 출시 승인. |

## R01–R32

| 요구사항 | 관련 DEV | 기존 추적 위치 | R09 영향 |
| --- | --- | --- | --- |
| R01 | DEV-02, DEV-08, DEV-09 | `ARCHITECTURE.md`, `DEV_ROADMAP.md`, `SOURCE_COVERAGE.md`, `src/registry.ts` | 동일 기준·변경 범위 검토 |
| R02 | DEV-02, DEV-03, DEV-04, DEV-08 | `SOURCE_POLICY.md`, `DEV_ROADMAP.md`, `SOURCE_COVERAGE.md`, `src/registry.ts`, `src/collection/html.ts`, `src/verification/validator.ts`, `VERIFICATION_POLICY.md` | 동일 기준·변경 범위 검토 |
| R03 | DEV-02, DEV-03, DEV-04 | `SOURCE_POLICY.md`, `DEV_ROADMAP.md`, `SOURCE_COVERAGE.md`, `src/registry.ts`, `src/collection/xml.ts`, `src/verification/validator.ts`, `VERIFICATION_POLICY.md` | 동일 기준·변경 범위 검토 |
| R04 | DEV-02, DEV-03, DEV-04, DEV-08 | `SOURCE_POLICY.md`, `DEV_ROADMAP.md`, `SOURCE_COVERAGE.md`, `src/registry.ts`, `src/collection/html.ts`, `src/verification/validator.ts`, `VERIFICATION_POLICY.md` | 동일 기준·변경 범위 검토 |
| R05 | DEV-02, DEV-03, DEV-04, DEV-08 | `SOURCE_POLICY.md`, `DEV_ROADMAP.md`, `SOURCE_COVERAGE.md`, `src/registry.ts`, `src/collection/parse-common.ts`, `src/verification/validator.ts`, `VERIFICATION_POLICY.md` | 동일 기준·변경 범위 검토 |
| R06 | DEV-04, DEV-07 | `ARCHITECTURE.md`, `migrations/0001_foundation.sql`, `src/verification/validator.ts`, `VERIFICATION_POLICY.md` | 동일 기준·변경 범위 검토 |
| R07 | DEV-02 | `SOURCE_POLICY.md`, `src/domain.ts`, `SOURCE_COVERAGE.md`, `src/registry.ts` | 동일 기준·변경 범위 검토 |
| R08 | DEV-03, DEV-04, DEV-07, DEV-08 | `SOURCE_POLICY.md`, `DEV_ROADMAP.md`, `src/collection/parse-common.ts`, `src/verification/validator.ts`, `VERIFICATION_POLICY.md` | 동일 기준·변경 범위 검토 |
| R09 | DEV-01, DEV-03, DEV-08, DEV-09 | `wrangler.jsonc`, `ARCHITECTURE.md`, `src/collection/orchestrator.ts` | 동일 기준·변경 범위 검토 |
| R10 | DEV-02, DEV-03, DEV-09 | `SOURCE_POLICY.md`, `src/contracts.ts`, `SOURCE_COVERAGE.md`, `src/registry.ts`, `src/collection/discovery.ts`, `src/collection/http.ts` | 동일 기준·변경 범위 검토 |
| R11 | DEV-04, DEV-05, DEV-06 | `src/domain.ts`, `src/contracts.ts`, `src/verification/validator.ts`, `VERIFICATION_POLICY.md`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R12 | DEV-00, DEV-04 | `migrations/0001_foundation.sql`, `src/domain.ts`, `src/verification/validator.ts`, `VERIFICATION_POLICY.md`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R13 | DEV-00, DEV-03, DEV-04 | `DATA_MODEL.md`, `src/domain.ts`, `src/collection/types.ts`, `migrations/0004_collection.sql`, `src/verification/validator.ts`, `VERIFICATION_POLICY.md`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R14 | DEV-04, DEV-06 | `SOURCE_POLICY.md`, `src/contracts.ts`, `src/verification/validator.ts`, `VERIFICATION_POLICY.md`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R15 | DEV-05, DEV-10 | `DEV_ROADMAP.md`, `src/contracts.ts`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R16 | DEV-05, DEV-10 | `src/domain.ts`, `DEV_ROADMAP.md`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R17 | DEV-06, DEV-07 | `ARCHITECTURE.md`, `src/contracts.ts`, `src/notifications/store.ts`, `TELEGRAM_CALLBACK_SECURITY.md`, `tests/notification-callback.test.mjs` | 동일 기준·변경 범위 검토 |
| R18 | DEV-00, DEV-06 | `ARCHITECTURE.md`, `GITHUB_WORKFLOW.md`, `GITHUB_REPORTS_POLICY.md`, `GITHUB_EMAIL_NOTIFICATION.md`, `tests/notification-protocol.test.ts` | 동일 기준·변경 범위 검토 |
| R19 | DEV-00, DEV-06, DEV-07 | `migrations/0001_foundation.sql`, `ARCHITECTURE.md`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R20 | DEV-04, DEV-07 | `DATA_MODEL.md`, `DEV_ROADMAP.md`, `src/verification/validator.ts`, `VERIFICATION_POLICY.md`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R21 | DEV-00, DEV-09 | `src/retention.ts`, `DATA_MODEL.md`, `tests/foundation.test.ts` | 동일 기준·변경 범위 검토 |
| R22 | DEV-00, DEV-01, DEV-09 | `FREE_TIER_POLICY.md`, `src/budget.ts`, `COLLECTION_BENCHMARK.md`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R23 | DEV-00, DEV-03, DEV-06, DEV-10 | `SECURITY.md`, `scripts/audit.mjs`, `tests/foundation.test.ts`, `SSRF_SECURITY_AUDIT.md`, `tests/collection-http.test.ts`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R24 | DEV-00, DEV-01, DEV-02, DEV-03, DEV-04, DEV-05, DEV-06, DEV-07, DEV-08, DEV-09, DEV-10 | `scripts/path-policy.mjs`, `scripts/environment.ps1`, `tests/local-safety.test.mjs`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R25 | DEV-00, DEV-01, DEV-02, DEV-03, DEV-04, DEV-05, DEV-06, DEV-07, DEV-08, DEV-09, DEV-10 | `scripts/cleanup-policy.mjs`, `CLEANUP_POLICY.md`, `tests/local-safety.test.mjs`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R26 | DEV-00 | `PROJECT_STATUS.md`, `GITHUB_WORKFLOW.md` | 동일 기준·변경 범위 검토 |
| R27 | DEV-00, DEV-01, DEV-02, DEV-03, DEV-04, DEV-05, DEV-06, DEV-07, DEV-08, DEV-09, DEV-10 | `.github/workflows/ci.yml`, `GITHUB_WORKFLOW.md`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R28 | DEV-00, DEV-01, DEV-02, DEV-03, DEV-04, DEV-05, DEV-06, DEV-07, DEV-08, DEV-09, DEV-10 | `scripts/complete-dev.mjs`, `AGENTS.md`, `RELEASE_CHECKLIST.md`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R29 | DEV-00 | `src/contracts.ts`, `migrations/0001_foundation.sql`, `scripts/coverage.mjs` | 동일 기준·변경 범위 검토 |
| R30 | DEV-00, DEV-10 | `TEST_PLAN.md`, `.github/workflows/ci.yml`, `tests/collection-integration.test.mjs` | 동일 기준·변경 범위 검토 |
| R31 | DEV-00, DEV-01, DEV-06 | `PROJECT_STATUS.md`, `SECURITY.md`, `src/posts/store.ts`, `src/posts/render.ts`, `tests/posts-integration.test.mjs`, `DEV05_TEST_REPORT.md` | 동일 기준·변경 범위 검토 |
| R32 | DEV-08, DEV-09, DEV-10 | `DEV_ROADMAP.md`, `TEST_PLAN.md` | 동일 기준·변경 범위 검토 |

기존 `npm run audit:requirements`와 아래 수동 대조를 사용한다. [원 요구사항](../../REQUIREMENTS.md) · [DEV-R00 원본 매트릭스](../../DEV_R00_REQUIREMENTS_TRACEABILITY.md) · [R08 감사](../dev-r08/audit.md)
