# Flutter-App-Foundation 재사용 계약

2026-12-06 JST 기준 원격 `main`과 E 읽기 사본은 모두 `be503cc281eb6c5ab781f1881f3af9c780f2548f`다. 대상 앱의 적용 후보를 이 SHA로 고정한다. Foundation-02의 Flutter 3.50.1, Node 24.19 계열과 저장소 잠금 파일을 증거 단위로 사용한다. API/저장소, Flutter/Android, iOS unsigned, Windows 생성기 CI 네 작업의 성공을 확인했다. 이전 E 검증의 Node 서버·도구 16건과 합성 Firebase/기기 시험은 Foundation 근거다. [고정 트리](https://github.com/Raccoon26/Flutter-App-Foundation/tree/be503cc281eb6c5ab781f1881f3af9c780f2548f) · [해당 커밋 CI](https://github.com/Raccoon26/Flutter-App-Foundation/actions/runs/47488574629)

| 모듈                         | 결정                  | 적용 대상 / 검증 및 프로젝트별 작업                                                                                                                                                        |
| ---------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Flutter Core·선택 생성기     | 그대로 재사용 후보    | `tools/create-app.py`, `mobile/core/lib/main.dart`. 생성 조합·권한·잠금 재시험. 데모 테마 대신 v1/v2 사용                                                                                  |
| Navigation·상태              | 수정 후               | `mobile/core/lib/app.dart`의 GoRouter/Riverpod 및 restorationScope, `core_test.dart`. 5탭/역스택·검색·권한 복원                                                                            |
| Network·API                  | 그대로 재사용 후보    | `mobile/features/network/lib/features/network.dart` 및 `network_test.dart`. 공개 API와 계정 API audience 및 응답 크기 테스트                                                               |
| 로컬 DB·보안 저장            | 그대로 재사용 후보    | `mobile/core/lib/store.dart`, `mobile/secure/lib/features/vault.dart` 및 `vault_test.dart`. Drift·AES-GCM의 앱/계정 분리, 폐기 표식                                                        |
| Authentication               | 수정 후               | `mobile/features/auth`, `server/firebase.ts`, `identity.ts`, Emulator·`firebase.test.mjs`. 소유권 있는 별도 Firebase·자격, 새 개인정보·약관·탈퇴                                           |
| Community·댓글·답글          | 수정 후               | `mobile/features/community`, `server/community.ts`와 `community.test.mjs`. 게시판/사진 ID 구분, 댓글 소유권·parent/숨김·동시 충돌                                                          |
| 사진 업로드·HEIC/HEIF        | 수정 후               | `mobile/features/photos`, `native/ios/AppDelegate.swift`, `native/android/MainActivity.kt`, 서버 `photo-format.ts` 및 native 합성 시험. 실제 기기 권한 거절·EXIF/GPS·썸네일·격리·예산 검증 |
| Gallery                      | 수정 후               | `mobile/features/gallery/lib/features/local_gallery.dart`와 `gallery_test.dart`. 개인 앨범과 서버 UGC, 공식 천체사진은 다른 저장소·검색 유형                                               |
| Notification                 | 수정 후 / 공급자 보류 | `mobile/features/push`, `server/push.ts`와 `operations.test.mjs`. 기존 Astro Telegram와 독립. 실제 FCM/APNs는 앱 자격과 단말 필요                                                          |
| Moderation·Admin             | 수정 후               | `server/moderation.ts`, `admin-actions.ts`, `staff.ts`, `admin/src/operations.tsx`. 별도 RP/직원, 신고 배정·공개 승인·권리 심사 및 감사                                                    |
| Workers·D1·R2                | 수정 후 / 원격 보류   | `server/worker.ts`, `core.sql`, `media.sql`, `tools/runtime.mjs`. Miniflare 격리와 달리 별도 앱 스키마·바인딩과 Free 실증 필요                                                             |
| 공통 테스트·CI/CD            | 수정 후               | `.github/workflows/ci.yml`, `tools/test-compose.py`, `tools/check-repo.py`. 기존 Astro CI 유지, 향후 Flutter job과 앱별 서명 분리                                                          |
| 과학 DTO·판본/권리·X 편집    | 신규 개발             | DEV-R01의 Astro 계약과 추후 앱 API/UI. Foundation Community 콘텐츠 새 브랜치로 대체하지 않음                                                                                               |
| 보호 오디오·녹음·장시간 저장 | 보류                  | 앱 초기 프리셋에서 권한과 라이브러리를 생략                                                                                                                                                |

## 권리와 의존성 확인

공개 Foundation 저장소의 README와 THIRD_PARTY_NOTICES에 자체 코드의 별도 오픈소스 라이선스가 없다고 명시돼 있다. SOURCE_PROVENANCE는 Soramaru에서 Foundation으로 선별·일반화하여 공개한 이력을 설명한다. 星空ひろば로의 복제·수정·배포에 재사용할 권리는 이번 승인 범위에서 확인할 수 없어 **코드 이식 보류**다. 모듈 분류와 SHA는 기술 적용 계약이며 실제 코드나 자산은 복제하지 않았다. 권리자가 대상·파일 범위·변경과 배포 권한을 확인한 뒤에만 생성기를 소비한다. Soramaru의 전용 콘텐츠·디자인·계정·사용자 데이터·인증·운영 설정은 사용하지 않는다. [출처 명세](https://github.com/Raccoon26/Flutter-App-Foundation/blob/be503cc281eb6c5ab781f1881f3af9c780f2548f/SOURCE_PROVENANCE.md) · [제3자 고지](https://github.com/Raccoon26/Flutter-App-Foundation/blob/be503cc281eb6c5ab781f1881f3af9c780f2548f/THIRD_PARTY_NOTICES.md)

공식 Flutter/go_router·image_picker·flutter_secure_storage의 BSD 계열, Riverpod/Drift/image/React 등 MIT, cryptography·TypeScript·Android Media3 등의 Apache-2.0을 upstream 고지에서 대조했다. 플랫폼별 SPM/Gradle 및 도구 전이 그래프에는 LGPL/MIT/BSD/MPL/ISC 등 개별 조건이 있어 소비 앱 생성 이후 정확한 lock과 설치된 LICENSE/NOTICE를 다시 확정한다. 독립 권리 확인 이전에 이식 또는 실제 앱 서명을 시작하지 않는다. 생성 후 원본 SHA, 선택한 모듈, lock과 고지, 패치·실기기·API 시험을 기록하고 upstream 변경을 별도 PR로 검토한다.
