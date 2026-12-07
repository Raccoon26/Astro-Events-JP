# DEV-R08R2 재검증과 인수

## 기준과 보존

기준 main은 `1f3530669d64b6b60fae71dfa23fa6ecc4add17f`이다. 기존 Windows 외장 NTFS 체크아웃을 E에서 사용했다. 이전 복구 목록의 소스 42개와 산출물 6개 SHA-256이 모두 일치했고, 작업 시작 시 소스 42개의 Git blob도 진단 커밋 `565f31ea11ab8400a1a1e01238333b1e95a65ae8`과 일치했다. 디자인 v1 66개, v2 73개 및 마이그레이션 0001–0012를 대조했다. 기존 DPAPI 두 파일은 현재 사용자 컨텍스트에서 복호화할 수 있었으며 원본 해시는 유지했다.

[PR #48](https://github.com/Raccoon26/Astro-Events-JP/pull/48)은 보호되지 않은 진단 브랜치의 합성 CI를 보존한다. 정식 검증은 원래 개발 브랜치 `dev/dev-r08`와 새 HEAD에서 진행한다. [이전 백엔드 CI](https://github.com/Raccoon26/Astro-Events-JP/actions/runs/47762810700) · [이전 앱 CI](https://github.com/Raccoon26/Astro-Events-JP/actions/runs/47762810704)

## 검증 변경과 근거

Ryzen 7 4800H 8코어·16스레드, 가시 RAM 약 39.9 GiB, Windows 10 Pro 19045, USB NTFS에서 이전과 같은 Node 22.23.5, npm 10.9.9, 잠금 파일의 Miniflare·workerd·Wrangler를 사용했다. 네이티브 시험은 worker 1을 유지했다. 이전 Windows의 1,059개 시험 중 1,056개 통과·3개 실패와 기준 main의 worker 2 타임아웃은 기존 보고서의 독립 결과다. 당시 중단한 기준 main 직렬 실행은 완료 증거로 사용하지 않았다.

최초 개별 반복에서는 수집 커서의 5,000ms 초과가 한 번 재현됐고 JPEG는 한 번 30초 준비 훅에서 중단됐다. 이전 JPEG의 송신 중 연결 재설정과 이번 초기화 실패를 구별한다. 외장 볼륨의 I/O 대기가 관측됐으며 원인별 기여도와 타임아웃이 발생한 단일 요인은 확인하지 못했다. 알림과 수집 시험의 마이그레이션·합성 행 준비를 묶고 수집 레지스트리 번들을 스위트당 한 번 준비했다. 시험 본문과 assertion, 데이터·시간 제한은 유지했다. 변경 후 알림 영수증 대사, 수집 커서, JPEG의 HTTP 거부·정상 해독 사례는 각각 3회 통과했다. 개별 본문 시간 범위는 각각 2,779–3,651ms, 3,962–4,265ms, 922–2,972ms였다. JPEG 차단 응답 또는 운영 타임아웃을 수정할 근거는 확인되지 않았다.

기존 관리자 실행기와 Chrome 시험은 실제 검증된 외장하드 경로를 사용하며 Chrome 결과는 매번 새 디렉터리에 저장한다. Windows 전체 품질 실행의 고정 파일명 계측 결과는 `reports/dev-r08r2-20261207/measurements/`에 분리한다. 이전 산출물의 원본을 보존한다.

## Windows 재검증 결과

- `npm run check` 전체 통과. 백엔드 72개 스위트, 1,059개 전부 통과, 실패·건너뜀 0개. Vitest 557.70초, 전체 게이트 624.98초. 타입·린트·dry-run 빌드·Secret·npm 감사·요구사항·로컬 D1 무결성 통과.
- Flutter 3.50.1/Dart 3.14.0 고정 환경에서 lock, format, analyze, 위젯·Golden을 포함한 52개 전부 통과. 실제 루프백 통합 1개를 별도로 통과했다.
- Chrome for Testing 158은 합성 패스키 등록·로그인과 재인증, HttpOnly 세션, 보호된 화면, 로그아웃 뒤 API 거부를 검증했다. Android arm64의 기존 unsigned APK는 21,731,455바이트, 원래 SHA-256 일치, apksigner 서명 부재 및 필수 ZIP 항목 확인으로 재검증했다. 최신 코드의 Android 디버그 빌드와 macOS iOS unsigned 빌드는 정식 PR의 기존 CI에서 검증한다.
- npm CycloneDX 120개 구성요소와 진단 커밋 이후 잠금 파일 불변을 확인했다. npm 감사와 Pub 94개 패키지의 OSV 조회 결과 알려진 권고 0건이다.

## 승인 범위

[절별 요구사항 감사](audit.md)와 [관리자 및 Flutter 실행 안내](README.md)를 적용했다. 일본어 콘솔의 독립 WebAuthn, 역할과 독립 승인, 출처·검증·권리·정정, 커뮤니티 모더레이션·이의 기록, 모의 전달·수동 게시, 광고·공지, 비용·비상 제어·감사는 합성 환경으로 제한한다. 사진의 관리자 원본 열람, 회원 직접 이의 접수, 실제 광고 소재 업로드와 검역 경로는 현재 지원 범위 밖이며 기존 승인 게이트를 유지한다. 실제 로그인·운영 CPU·실기기·HEIF·보조 기술은 별도 검증 대상이다. DEV-R02는 READY_FOR_CONTROLLED_TEST다.
