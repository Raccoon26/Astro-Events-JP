# DEV-R00 판정 · 2026-12-05 JST

**DESIGN_READY_FOR_REVIEW / OPERATIONS_PENDING**. 기존 이벤트 공급 엔진을 독립적으로 유지하면서 과학 콘텐츠, 일본어 편집, 커뮤니티 앱을 확장하는 설계안이다. 기능 구현과 운영 승인은 별도 단계다.

### 검토 결과

| 결정                  | 근거와 남은 조건                                                                                                                                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 기존 행사 서비스 보존 | 47현·소규모 시설·VTuber 독립 조사, Verified→13종 일본어→Outbox, Telegram A/B, private Reports, 변경·주말·복구·보관을 R01–R32에 매핑했다. 최신 Astro main f0d057c와 Foundation main be503cc 기준                                     |
| 신규 개발             | 12분야의 출처별 작업, claim/판본/철회, 천체 식별자, 권리·채널 심사, 공개 읽기 API와 지식 검색. 관리자 수동 X/Telegram·광고·커뮤니티 운영을 별도 권한으로 분리                                                                       |
| 재사용                | Foundation의 생성기·네트워크·보안 저장·사진 처리는 직접 활용 후보. 인증·게시판·대댓글·갤러리·푸시·관리자·비용은 새 앱 정책과 UI로 조정. 공통 소스 배포 권리·앱별 자격·실기기 검증 필요                                              |
| 기간                  | R01–R10 총 73–125인일, 한 명 전담 약 15–25근무주. 재사용 가정 절감 20–38인일. 권리 회신·스토어·사용자 승인 대기는 별도                                                                                                              |
| 비용                  | 계정 실사용량과 사진 누적량으로 제한하는 월 추가 0엔 목표. 모델상 5천 MAU의 사진 6.48GB, 1만 12.96GB. 5만 MAU는 커뮤니티 Worker만 12만요청/일. 제한 없이 전체 기능을 무료 제공한다는 보장은 없다. Apple 연회비와 Google 등록비 별도 |
| 운영 차단             | 승인 source 0, Workers peer/TLS 미입증, 관리형 Node 수집의 약관·안전·예산·가용성 미실증. 실제 계정 신규 quota, 과학 편집자·권리 근거, 사진 신고·삭제 운영 및 플랫폼 승인 필요                                                       |
| 품질 개선 제안        | 출시 전 철회가 앱 캐시와 관리자 X 정정 목록까지 전파되는 시간, 한 출처 장애 시 기존 행사 lane 지연, 사진 보관 개월별 예상 비용을 측정해 중지 기준을 보정                                                                            |

### 이번에 직접 확인한 증거

- Astro E 체크아웃에서 npm run check 통과. 테스트 **850/850, 62파일**, 타입·Biome·양 환경 및 관리 모듈 빌드·Secret 검사·npm audit 취약점 0·R01–R32 감사·로컬 D1 무결성 통과. migrations 0001–0012와 design tree는 기준 main에 고정했다.
- Foundation 고정 SHA 분석 사본에서 Node 24 잠금 설치·typecheck·API 빌드·서버/도구 테스트 **16/16**·관리 웹 빌드를 통과했다. Flutter·Android, iOS unsigned 및 Windows 생성은 같은 SHA의 upstream CI 결과를 확인했다. 이 앱으로의 실제 이식·기기 시험은 후속이다. [Foundation CI](https://github.com/Raccoon26/Flutter-App-Foundation/actions/runs/47488574629)
- 기존 개인 인증을 이용한 읽기 점검에서 staging/production Health 200, DB ok, 실제 두 Worker의 수집·알림 플래그 false, Cron 1/0, 양 D1의 마지막 ledger 항목 0004_collection.sql을 확인했다. 2026-12-05 20:38 JST 당시 UTC 당일 계정 GraphQL 집계는 Worker 요청 8, D1 읽기 14·쓰기 0이었다. 집계는 지연될 수 있다. 구독 조회는 403이므로 과거 Free 배포 근거와 현재 계정 과금 여유는 구별한다. 신규 경로 CPU·Observability·R2 사용량은 미측정이다.
- 제공기관 안내·권리·robots 문서를 검토했다. 신규 수집 후보의 실제 API·피드 시험, 신규 승인, 외부 발송, D1/R2 원격 변경, staging/production 배포는 수행 범위 밖이다. PR은 main 검토용으로 열어 둔다.

### 문서 색인

1. [저장소·운영 기준 감사](DEV_R00_PROJECT_AUDIT.md)
2. [R01–R32 보존표](DEV_R00_REQUIREMENTS_TRACEABILITY.md)
3. [Foundation 파일별 재사용과 공수](DEV_R00_FOUNDATION_REUSE_MATRIX.md)
4. [분야별 시스템·무인 실행 대안](DEV_R00_SYSTEM_ARCHITECTURE.md)
5. [논리 모델·인덱스·수명](DEV_R00_DATABASE_DESIGN.md)
6. [공식 정보원 심사 원장](DEV_R00_SOURCE_REGISTRY_PLAN.md)
7. [권리·과학적 정확성과 철회](DEV_R00_COPYRIGHT_AND_SCIENTIFIC_ACCURACY.md)
8. [Free 한도와 MAU 시나리오](DEV_R00_FREE_OPERATION_AND_COST.md)
9. [Flutter·커뮤니티·운영자 통합](DEV_R00_FLUTTER_INTEGRATION_PLAN.md)
10. [디자인 v1 보존과 v2 승인점](DEV_R00_DESIGN_GAP_ANALYSIS.md)
11. [후속 개발 순서와 기간](DEV_R00_MASTER_ROADMAP.md)

### 사용자 승인 순서

먼저 로드맵·v2 디자인 범위와 Foundation 대상 앱 재사용 권한을 검토한다. 문서 PR main 병합은 기존 staging workflow의 효과를 확인한 뒤 별도 승인한다. 이후 단계마다 실제 원천·요청 예산, 통제된 무인 전송 시험, 원격 스키마·롤백, 앱 자격·스토어 등록, 제한 수신, production 및 광고를 각각 승인한다. 이번 단계에서 회사 서버·계정·데이터, 개인 촬영 자동화 및 유료 AI/X API를 사용하는 경로는 설계에 포함하지 않았다.
