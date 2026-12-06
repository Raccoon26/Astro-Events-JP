# Foundation 재사용과 제3자 권리

Foundation 최신 원격 main과 DEV-R01 고정점은 모두 `be503cc281eb6c5ab781f1881f3af9c780f2548f`로 확인했다. 사용자가 승인한 범용 코드만 선별했다. 원본 저장소의 별도 공개 재사용 라이선스는 확인되지 않아 이번 星空ひろば에 대한 권리자 승인과 개별 소스 출처를 근거로 한다. [고정 트리](https://github.com/Raccoon26/Flutter-App-Foundation/tree/be503cc281eb6c5ab781f1881f3af9c780f2548f) · [출처](https://github.com/Raccoon26/Flutter-App-Foundation/blob/be503cc281eb6c5ab781f1881f3af9c780f2548f/SOURCE_PROVENANCE.md) · [제3자 고지](https://github.com/Raccoon26/Flutter-App-Foundation/blob/be503cc281eb6c5ab781f1881f3af9c780f2548f/THIRD_PARTY_NOTICES.md)

| 원본 모듈                                         | 실제 적용                                                                                                                                     |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| tools/create-app.py                               | 고정점의 생성기를 E 내부에서 실행. core와 network만 선택. ja, 앱 ID와 저장소 namespace, Android/iOS 및 네이티브 초기 구성을 지정              |
| mobile/core/lib/app.dart, main.dart               | Riverpod, GoRouter indexed stack 및 restoration 원형 유지. 선택 탭용 경로와 디버그 리본 설정만 공통 구성에 추가. 실제 테마와 5개 탭은 앱 코드 |
| mobile/core/lib/store.dart                        | Drift lazy SQLite, 문서 CRUD, namespace, 배경 I/O 코드 재사용. 신규 저장 정책과 DTO 검사는 앱의 data.dart에 구현                              |
| mobile/features/network/lib/features/network.dart | 응답 상한, 타임아웃, 중복 요청 병합, 유한 재시도, loopback 정책과 에러 구분 재사용. R04의 410 상태와 대상/판본 메타데이터를 검사하도록 확장   |
| mobile/core/test, mobile/features/network/test    | 7개 재사용 기준 시험. 소스 트리의 design.dart는 원본 core 시험이 비교하는 rail 샘플이며 앱 라우팅에서 사용하지 않는다                         |
| .github/workflows/ci.yml                          | 고정 Flutter, unsigned iOS, Android/Flutter 검사를 이 저장소에 맞춘 독립 workflow로 적용                                                      |
| Secure Storage 및 회원 모듈                       | 공개 읽기에 저장할 토큰·사용자 자료가 없어 미설치. DEV-R06 인증 범위에서 검토                                                                 |

네이티브 scaffold, SDK lock, 공통 DB·네트워크·라우터를 재사용했다. 생성 직후의 앱과 최종 `lib/` Dart를 비교한 결과, 공백을 제외한 3,666줄 중 같은 파일에 있는 동일 줄은 843줄(23.0%)이다. 나머지 2,823줄은 신규 또는 수정한 UI, DTO, 검증 상태, 게스트 정책 등을 포함한다. 이 계산에서 플랫폼 생성물, 테스트와 설계 문서는 제외했다. 고정된 Pub 패키지 65개의 OSV 조회 결과 알려진 보안 권고 일치는 0건이었다.

SDK는 Flutter 3.50.1 `ae9b586f34a8443573f82ef57c3bf914a908cbf7`, Dart 3.14.0이다. 설치된 직접 의존성의 LICENSE를 확인했다. Material UI·GoRouter·path_provider·Flutter는 BSD 계열, Riverpod·Drift·sqlite3 Dart 패키지는 MIT 계열이다. SQLite 엔진 배포 고지는 upstream을 따른다. Pub 의존성 버전과 무결성은 앱의 lock에 고정한다. Noto Sans JP OFL과 Flutter Material Icons는 검토용 E 스크린샷의 글리프 렌더링에 사용한다. Noto 글꼴은 앱에 번들하지 않는다. 네이티브 공급자와 스토어 배포의 최종 라이선스 검증은 실제 배포 승인에 이어 진행한다.

Project-Soramaru의 디자인, 사용자 자료, 앱 ID, 배포 설정, 인증정보와 운영 인프라는 사용하지 않았다. 기기의 앱 식별자와 저장소 namespace는 독립 후보이며 스토어 등록 가능성은 미검증이다.
