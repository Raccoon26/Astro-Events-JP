# Foundation 선별 이식표

기준 main be503cc281eb6c5ab781f1881f3af9c780f2548f. A는 공용 구현을 그대로 가져올 기술 후보, B는 어댑터·정책·화면 수정 필요, C는 계약 참고, D는 신규 구현, E는 해당 출시 환경에서 미검증이다. A/B도 권리 확인 및 대상 앱 회귀를 거친다. 아래 경로는 모두 [고정 소스 트리](https://github.com/Raccoon26/Flutter-App-Foundation/tree/be503cc281eb6c5ab781f1881f3af9c780f2548f) 기준이다.

| 기능 | 등급·난이도 | 모듈 / 구현 파일 | 의존성·검증 증거 | 이식 경계 |
|---|---|---|---|---|
| 프로젝트·플랫폼·프리셋 | A 낮음 | tools/create-app.py, mobile/locks, native/ios/AppDelegate.swift, native/android/MainActivity.kt | Flutter 3.50.1, Python, tools/test-compose.py, CI unsigned iOS/Android AAB | 신규 식별자로 선택 기능만 생성, manifest·권한·16KB 확인 |
| 상태·탭·복원 | B 중 | mobile/core/lib/app.dart, design.dart | Riverpod/go_router, mobile/core/test/core_test.dart | restorationScopeId와 탭별 스택 재사용, 다섯 탭·딥링크·남색/금색 재구성 |
| 가입·로그인·세션 | B 높음 | mobile/features/auth/lib/features/firebase_auth.dart 및 member_session.dart, server/firebase.ts, identity.ts | Firebase REST/JWK, D1, server/firebase.test.mjs, auth/integration/auth_emulator_test.dart | 신규 issuer/audience, 최근 재인증·회전·폐기, 합성 로그인 release 차단 |
| 프로필·계정 삭제 | B 중 | server/identity.ts, member-services.ts, provider-deletion.ts | 회원 세션, server/operations.test.mjs | 닉네임·약관·삭제 큐 재사용, 아바타·소개·팔로우·공개 범위 확장 |
| 로컬 DB·보안 저장 | A 중 | mobile/core/lib/store.dart, mobile/secure/lib/features/vault.dart | Drift/SQLite, flutter_secure_storage, AES-GCM, core_test.dart/vault_test.dart | 새 앱·계정·레코드 AAD, 로그아웃 캐시 무효화 |
| HTTP | A 낮음 | mobile/features/network/lib/features/network.dart | Dart IO, mobile/features/network/test/network_test.dart | 취소·GET 병합·크기 제한. 앱은 자사 API로만 연결, 수집기 전송기로 전용 금지 |
| Workers/D1/R2 | B 높음 | server/worker.ts, core.sql, community.sql, media.sql, tools/runtime.mjs | Miniflare, server/community.test.mjs | 독립 바인딩·스키마, 현재 엔진의 마이그레이션/권한과 충돌 검사 |
| 게시판·CRUD | B 중 | mobile/features/community/lib/features/community_repository.dart, server/community.ts | 인증·D1, server/community.test.mjs | If-Match·키셋, 보드/사진 유형별 필수 입력·가시성 |
| 댓글·답글·좋아요·저장 | B 중 | server/community.sql 및 community.ts, mobile/features/community/lib/features/community.dart | comments.parent, 동일 post 검증, community.test.mjs | 신고·숨김 상속 및 접근 토큰, 답글 UI/포커스 |
| 사진 업로드·검역 | B 높음 | server/photo-format.ts, server/worker.ts, server/media.sql | private R2, community.test.mjs | 크기·실제 포맷·픽셀·수 제한, 예산 예약과 실패 정리 |
| HEIC/HEIF | B 높음 / E 실기기 | native/ios/AppDelegate.swift, native/android/MainActivity.kt, mobile/features/photos/lib/features/photo_bridge.dart | ImageIO/ImageDecoder, photos/integration_test/photo_native_test.dart | 네이티브 채널 재명명, 지원 OS·제한 접근·실기기 회전·메모리 시험 |
| 압축·썸네일 | A 중 | mobile/features/photos/lib/features/photo_processing.dart | image/Isolate, photos/test/photos_test.dart | 방향 반영·메타데이터 제거. 결과 해상도와 서버 재검증, 원본 업로드 기본 제외 |
| 포토갤러리 | B 중 | mobile/features/gallery/lib/features/local_gallery.dart, gallery.dart | Photo, gallery/test/gallery_test.dart | 로컬 앨범은 개인 저장소. 공개 피드·댓글·권리 철회는 서버와 연결 |
| 검색·태그 | B 중 | server/community.ts, mobile/features/community/lib/features/community_repository.dart | D1 보드·태그·일본어 검색, community.test.mjs | 천체 별칭/목록번호, 연구 논문 탐색은 D. 숨김 콘텐츠 제외 |
| 알림함·푸시 | B 높음 / E 공급자 | server/push.ts, mobile/features/push/lib/features/push_lifecycle.dart 및 firebase_push.dart | Community inbox, FlutterFire, push_lifecycle_test.dart, operations.test.mjs | 독립 FID/APNs/FCM, 동의·조용한 시간·로그아웃 취소. Telegram과 별도 |
| 신고·차단·조치 | B 중 | server/moderation.ts, community.ts, admin/src/operations.tsx | 회원/직원 서로 다른 권한, operations.test.mjs | 대상별 가시성·이의·신고 악용·사진 삭제 전파 |
| 운영자 웹 | B 높음 | server/staff.ts, admin-actions.ts, announcements.ts, admin/src/main.tsx | WebAuthn, React, tools/admin-smoke.mjs | 별도 RP ID·역할·감사. 천문 원천/권리/정정/X 작업 화면 D |
| 광고·집계 | D 중 | server/announcements.ts는 공지 예약에만 참고 | 운영 승인, operations.test.mjs의 공지 시나리오 | 별도 캠페인·빈도·종료·총계, 승인 전 OFF |
| 저장비·백업·복구 | B 높음 | server/cost.ts, cost-reconciliation.ts, tools/snapshot.mjs, backup-retention.mjs | operations.test.mjs, tools/snapshot.test.mjs 및 backup-retention.test.mjs | 앱별 계정 실사용량·차단, 독립 서명·복원 시 삭제/철회 재적용 |
| 접근성·오류 복구 | C 중 / E 소비 앱 | mobile/core/lib/app.dart 및 store.dart, mobile/features/network/lib/features/network.dart | core_test.dart, network_test.dart | 재시도·복원 참고. 소비 앱 Dynamic Type·TalkBack/VoiceOver·일본어 읽기 순서 신규 |
| 테스트·CI | B 중 | .github/workflows/ci.yml, tools/check-repo.py, android-smoke.py | Node 24.19, Flutter 3.50.1·잠금·Windows 생성기·iOS unsigned | Astro Node 22 CI 유지. 별도 job/패키지, 출시 서명·스토어 권한 E |
| 과학 검증·사전·편집 | D 높음 | 공통 구현 없음. server/community.ts 검색 계약 C | Astro 검증과 권리 규칙 재사용 | 사실·단위·판본·철회·광고 채널 권리 개발 |

### 권리·추적과 작업량

Foundation의 SOURCE_PROVENANCE는 Soramaru→Foundation 선별 이전 승인을 기록한다. Foundation 자체에는 별도 OSS 라이선스가 없다. 대상 앱에 대한 코드 복제·변형·배포 권한을 권리자와 파일별로 기록한 뒤 선별한다. 모든 행에 같은 권리 게이트가 적용된다. 패키지는 최종 Pub/npm/Gradle/SPM 잠금 의존성의 LICENSE/NOTICE를 재수집한다. 데모 자산·서명·Firebase 설정·개인 데이터·원본 디자인은 가져오지 않는다. [출처](https://github.com/Raccoon26/Flutter-App-Foundation/blob/be503cc281eb6c5ab781f1881f3af9c780f2548f/SOURCE_PROVENANCE.md) · [제3자 고지](https://github.com/Raccoon26/Flutter-App-Foundation/blob/be503cc281eb6c5ab781f1881f3af9c780f2548f/THIRD_PARTY_NOTICES.md)

절감 추정은 기능 수에 일정 비율을 곱하지 않고 중복되는 행을 묶었다. 1인 실작업일 기준 생성·탭·저장·HTTP 4–7일, 인증·프로필 3–6일, 게시판·댓글·검색·모더레이션 5–9일, 사진·HEIF·갤러리 4–8일, 운영자·푸시·백업·CI 4–8일이다. 각 묶음은 기존 계약과 시험을 처음 쓰는 공수에서 새 앱 어댑터·회귀에 들 공수를 뺀 계획 차이다. 합계 20–38일이며 C/D/E 단독 항목은 절감 0일로 둔다. 권리·SDK·실기기에서 전제가 깨지면 해당 묶음을 재산정한다.
