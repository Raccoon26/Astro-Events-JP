# 星空ひろば

Astro-Events-JP의 Flutter 읽기 전용 앱. Android 및 iOS 후보 식별자는 `dev.raccoon26.hoshizorahiroba`다. 홈에는 화면 확인용 합성 자료가 표시된다.

Flutter 3.50.1과 Dart 3.14.0을 사용한다. Windows에서 프로젝트 캐시와 도구는 E 드라이브의 프로젝트 경로에 둔다. Flutter 프로젝트 디렉터리에서 다음을 실행한다.

```sh
flutter pub get --enforce-lockfile
flutter analyze --no-pub
flutter test --no-pub
flutter run
```

저장소 루트에서 `node app/r05-fixtures/generate.mjs --check`로 번들 자료를 확인할 수 있다. 이 검사는 통제된 D1으로 DEV-R04 응답을 다시 생성한다.

[구현 및 검증](../../docs/dev-r05/completion.md) · [Foundation 출처와 권리](../../docs/dev-r05/foundation.md) · [읽기 API와 운영비](../../docs/dev-r05/reading-and-cost.md)
