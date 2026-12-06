# DEV-R06 격리 실행

Windows에서 E 저장소 루트에 들어가서 먼저 프로젝트 환경을 적용한다. 활성화는 이 PC의 loopback을 사용하는 opt-in Flutter debug 실행에 한정된다.

1. `. ./scripts/environment.ps1`을 실행한다. Firebase CLI 15.38.1은 E 프로젝트의 별도 도구 경로에 설치하고 Auth Emulator만 `--project demo-hoshizora-r06 --config app/r06-local/firebase.json`으로 시작한다. CLI 작업 디렉터리와 로그도 E에 둔다.
2. 저장소 루트에서 `node app/r06-local/serve.mjs`를 실행한다. 서비스는 `127.0.0.1:8788`에만 바인딩하고 격리 D1과 private R2의 임시 인스턴스를 만든다. 기존 Worker나 운영 바인딩을 읽지 않는다.
3. Flutter 앱 디렉터리에서 `flutter run --dart-define=HIROBA_LOCAL_COMMUNITY=127.0.0.1`로 실행한다. 로컬 Android Emulator에서는 `10.0.2.2`를 지정한다. 주소 제약과 debug 검사는 코드에서 강제한다. signed release에 동일한 define을 넘겨도 게스트 경로가 선택된다.
4. 합성 `example.invalid` 주소만 사용한다. 실제 이메일 대신 `http://127.0.0.1:9099/emulator/v1/projects/demo-hoshizora-r06/oobCodes`의 테스트 코드만 사용한다. 이 메일함은 앱 API 또는 웹 UI에 노출되지 않는다. 생성된 테스트 코드를 보고서나 Git에 기록하지 않는다.
5. `node app/r06-local/emulator-smoke.mjs`는 별도 D1로 Auth Emulator의 가입, 확인, reset, 재인증, 삭제까지 시험한다. 실행기의 D1/R2는 종료하면 폐기된다. 계정 복원과 사용자 캐시는 장기 보관이나 실제 기기 백업이 필요한 운영 데이터로 사용하지 않는다.

이 환경의 사진 검역은 제한된 Node 작업과 private R2를 사용한다. 이 작업을 실행 중인 production Worker에 추가하는 경로는 없다. Staff 테스트 자격은 시험에서만 주입하며 일반 회원과 분리된다. 신규 운영 DB 마이그레이션, 접근 도메인, 인증 공급자와 비밀, R2 버킷, 발송은 별도 승인에 따른다.
