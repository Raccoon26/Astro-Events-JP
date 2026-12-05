# DEV-R00 기준 감사 · 2026-12-05 JST

이번 PR의 변경 단위는 설계 문서다. 공급 엔진은 Astro-Events-JP, 일본어 사용자 앱은 星空ひろば, 선택형 공통 코드 공급원은 Flutter-App-Foundation이다. Project-Soramaru는 Foundation 출처 명세에서만 참조한다.

| 대상 | 고정 기준과 검사 | 해석 |
|---|---|---|
| Astro | 원격 main `f0d057c6c455d69c8263d18296364fd086c09fa6`. 요청의 d386f44 이후 ws 패치 #38, 디자인 #37. 작업 전 clean, 당시 원격 브랜치 35개 | ws 8.23.0 override 보존. PR CI quality 뒤 main push의 기존 staging 배포가 가능하여 본 PR은 검토 대기 |
| Foundation | 원격 main `be503cc281eb6c5ab781f1881f3af9c780f2548f`, 원격 브랜치 3개. FOUNDATION-02까지 고정 | Node 24 / Flutter 3.50.1. API·Android·iOS unsigned·Windows 생성기 CI를 소비 앱 재검증의 출발점으로 사용 |
| 디자인 | main design tree `3d7da330c0ba27723aada451963f0f1a9734366d`. 원본 66개와 저장소용 biome.jsonc 1개 | 최초 확정본은 읽기 전용. 디자인 메모·프롬프트는 자료. 변경 승인은 v2로 분리 |
| 데이터 | data/sources.json 및 SOURCE_COVERAGE.md의 114개, 공식성 95개, 47현, 시설 107곳, VTuber 4인, active 0 | 이전 96개는 DEV-02 시점. 등록·공식성·수집 승인·실제 성공을 다른 수치로 관리 |
| DB/실행 | 로컬 migrations 0001–0012, 읽기 전용 원격 조회로 두 환경 모두 0004_collection.sql, Cron staging 1·production 0 확인 | 새 기능은 스키마와 배포 identity를 확인한 후 호출. `src/index.ts`는 Health/진단 Cron. 격리된 `src/release/worker.ts`를 production 경로로 간주하지 않는다 |
| 보안 | DEV-10R-A ALTERNATIVE_READY. Windows Node가 승인과 DNS 결과 전부를 확인하고 허용된 IPv4, 원래 SNI·인증서·실제 peer를 검증 | Workers 일반 fetch는 계속 차단. ALTERNATIVE_READY는 PC 종료 중의 수집이나 원격 D1 인수 성공을 보장하지 않는다 |
| 운영 점검 | 이번 조회에서 staging 및 production /health 각각 HTTP 200, DB ok, collectionEnabled=false. Health에는 알림 필드가 없다. 두 환경의 실제 Worker 설정 조회로 COLLECTION_ENABLED와 NOTIFICATIONS_ENABLED 모두 false 확인, 최신 main CI와 staging 배포 성공 | 실사용 성능은 미측정. DEV-06R의 본인 확인 합성 Telegram A/B, private Issue·이메일만 수신 근거. 실제 공식 행사 전달 및 버튼 실증과 구별 |
| 성능 | DEV-05R CPU 140/170 관측, 관측 P99 6.364ms, 최대 8.770ms. emoji P99 8.770ms. 최종 경계 수정 후 재실측 보류 | 전 경로 및 cold CPU 미보장. 기존 8ms 목표와 10ms Free 한도 유지 |
| 개발 저장소 | 기존 E 체크아웃에서 전용 브랜치. Foundation 참조 사본·검사 결과·npm 캐시를 E 프로젝트의 research/dev-r00에 보관 | 사용자 정정에 따라 E에서만 진행. R24/R25의 기존 Astro 경로 검사는 그대로 둔다. E 자료·DPAPI·백업을 이동하는 별도 과제 없음 |

검토한 계약은 REQUIREMENTS, DEV_ROADMAP, PROJECT_STATUS, ARCHITECTURE, DATA_MODEL, SSRF_SECURITY_AUDIT, FREE_TIER_POLICY, DEV10R_A_RELEASE_GATE, PR 및 배포 워크플로, design/NAVIGATION을 포함한다. Foundation은 README, MODULE_CATALOG, MODULE_DEPENDENCIES, PROJECT_STATUS, TEST_REPORT, REUSE_COVERAGE_MATRIX, SECURITY_GUIDE, SOURCE_PROVENANCE, THIRD_PARTY_NOTICES, 생성기와 잠금 파일, 서버·모바일 소스와 워크플로를 대조했다. 실제 검증 결과는 [최종 보고](DEV_R00_FINAL_REPORT.md)에 모았다.

[Astro 기준 코드](https://github.com/Raccoon26/Astro-Events-JP/tree/f0d057c6c455d69c8263d18296364fd086c09fa6) · [main CI](https://github.com/Raccoon26/Astro-Events-JP/actions/runs/47499677495) · [staging 배포 기록](https://github.com/Raccoon26/Astro-Events-JP/actions/runs/47500025262) · [Foundation 기준 코드](https://github.com/Raccoon26/Flutter-App-Foundation/tree/be503cc281eb6c5ab781f1881f3af9c780f2548f) · [Foundation main CI](https://github.com/Raccoon26/Flutter-App-Foundation/actions/runs/47488574629)
