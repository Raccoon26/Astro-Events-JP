# 광고 도입과 표시 권한

## 제품 정책

모든 일반 기능은 무료다. 광고 기본값은 OFF다. 상단은 스크롤되는 직접 의뢰 또는 자사 앱 소개(ポケット天文台, 星空観測) 최대 1개, 하단은 내비게이션·시스템 안전 영역을 가리지 않는 배너 최대 1개다. 광고 자격·소재가 없으면 공간을 숨긴다. 두 슬롯 이외의 전면, 앱 시작, 동영상, 보상형, 강제 전환이나 오인 클릭 UI를 사용하지 않는다. 공지·운영 장애 메시지는 광고 동의와 별도다.

현재 구현은 기존 격리 Placement API 및 Flutter preview provider를 유지한다. 하단 배너 provider 오류에서 지난 응답과 광고 공간을 렌더하지 않으며 정상 콘텐츠는 계속 이용할 수 있다. Flutter 상세·검색·커뮤니티는 광고를 표시하지 않는다. 서버의 콘텐츠와 함께 쓰이는 광고는 같은 현재 판본으로 'app' 및 'ad-app' 권리, 원본/썸네일/변형의 권리와 크레디트를 별도로 판정한다. 권리·공식 출처·유효기간·철회 증거가 부족하면 슬롯을 억제한다. 이 정책은 광고 요청 자체 전에 적용해야 한다.

## 별도 승인 후 SDK 시험

공식 빠른 시작의 본문 Flutter 요구 사항은 3.38.1 이상이며 저장소 CI Flutter 3.50.1은 이 조건을 충족한다. 네이티브 요구 사항은 고정할 패키지 버전 기준으로 승인된 별도 빌드에서 검증한다.

1. R10E에서 공식 `google_mobile_ads` Flutter 패키지 버전 및 라이선스, 네이티브 최소 SDK, Apple SKAdNetwork ID, Android Play 서비스 및 현재 앱의 Flutter SDK/최소 Android 및 iOS 15와 호환 여부를 빌드별 확인한다. 실제 SDK가 설치된 바이너리 호환은 여기서 미검증이다. 플랫폼 manifest/plist의 광고 앱 ID는 테스트 전용 앱에만 주입한다.
2. preview는 격리 테스트 ID로만 빌드하고 distribution에는 설정·테스트 계정·합성 catalogue가 들어가지 않도록 CI에서 바이너리를 확인한다. Android 배너 테스트 ID `ca-app-pub-3940256099942544/9214589741`, iOS `ca-app-pub-3940256099942544/2435281174`는 공식 공개 샘플이다. 샘플조차 외부 서비스에 요청하므로 명시적으로 승인받은 R10E의 별도 실행에서만 사용한다.
3. UMP 동의 정보 갱신과 필요한 개인정보 메뉴를 먼저 제공한다. UMP의 광고 요청 가능 상태와 적용 지역·법적 근거 및 권리를 확인한 다음 SDK 초기화·배너 요청으로 진행한다. ATT 허가는 iOS에서 앱 간 추적을 수행하는 경우에 별도 요청하며 거절 시 추적하지 않는다. 동의와 권리가 불명확하거나 초기화에 실패하면 광고를 숨긴다. 본 앱은 광고 추적 ID를 운영 서버·광고 비용 원장에 기록하지 않는다.
4. anchored adaptive 배너의 넓이와 높이를 실제 Android/iPhone에서 검증한다. 큰 글자, VoiceOver/TalkBack, 제스처 및 화면 이동을 가리지 않게 하고 슬롯 OFF 때 여백을 남기지 않는다. 갱신은 사용 중이며 실제 화면에 보이는 한 슬롯으로만 승인 설정한다. 자체 강제 갱신·중복 요청·더미 클릭·순위를 올리기 위한 실클릭을 금지한다. 무효 트래픽과 제한 계정 신호가 오면 신규 요청을 중단한다.
5. 공급자 SDK 데이터 처리·수신자·전송국가·정책 고지와 보존 기간을 검토한다. Android 광고 식별자 사용 여부와 Data Safety, iOS Privacy Nutrition Label 및 개인정보 manifest, 철회 메뉴를 심사 전 작성한다. UGC·미성년자·맞춤 광고 등 미확인 서비스 요건은 광고 시작 전에 승인받는다.

[Flutter SDK](https://developers.google.com/admob/flutter/quick-start) · [배너](https://developers.google.com/admob/flutter/banner) · [테스트 광고](https://developers.google.com/admob/flutter/test-ads) · [UMP](https://developers.google.com/admob/flutter/privacy) · [Apple ATT](https://developer.apple.com/documentation/apptrackingtransparency) · [Google Play 광고 ID](https://support.google.com/googleplay/android-developer/answer/6048248) · [Data Safety](https://support.google.com/googleplay/android-developer/answer/10787469) · [Apple 앱 개인정보](https://developer.apple.com/app-store/app-privacy-details/)

## 격리 관리자 재무 정보

기존 인증된 비용 화면의 한 응답에 합성/수동 자료 출처, 요금제, 예측 비용, 실제 청구, 예측·확정·지급 완료 광고 수익, 다음달 비용, 저장 성장, 실제 지급·청구 차액과 충당률을 제공한다. 미입력은 null이며 0과 구별한다. 집계 자체에 새 D1 쿼리가 없다. 입력은 로컬 fixture 생성자가 주입하며 사용자 API, 실제 광고 수익 API, 외부 공급자와 결제 버튼을 연결하지 않았다. 공유 자원과 사용량은 원래 신뢰성 표를 유지한다. 수익 모델과 유료 검토 조건은 [비용 모델](cost.md)에 있다.
