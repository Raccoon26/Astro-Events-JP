# DEV-R10 단계별 제한 실증 승인서

R10B의 현행 대상은 [Cloudflare Free 단독 제한 실증](../dev-r10b/controlled-test.md)이다. 아래 Google Cloud 비용과 승인서는 R10A 당시의 비교 이력이다.

R09의 INTEGRATION_READY_FOR_CONTROLLED_OPERATION / OPERATIONS_PENDING과 R02의 READY_FOR_CONTROLLED_TEST를 유지한다. 단계별로 실행 개인 계정, 승인자, 대상, 실행 창, 최대 청구액, 중단과 복귀 수단을 제출해야 한다. 계획 자체는 실행 승인이 아니다.

| 단계                      | 전제 및 계정                                                            | 성공·중단 조건                                                           |
| ------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| R10A 비용·운영 감사       | 기존 E 체크아웃과 읽기 권한                                             | 격리 최적화·회귀·공식 자료, Draft PR. 모든 운영 변경·결제 보류           |
| R10B 관리형 수집기        | 개인 Google Cloud, 실제 무료 여유, 통제 HTTPS 1개                       | 아래 승인서와 PC OFF. 연결·한도·비용 미확인 즉시 정지                    |
| R10C staging DB·API·CPU   | R10B 결과와 개인 Cloudflare, staging namespace 및 별도 additive PR 승인 | 공식 CPU·개인정보·원격 복구 증거. fail-closed 위반 또는 경계 미확인 정지 |
| R10D 실제 정보원·Telegram | 승인된 자료 권리·robots·TLS, 지정 수신자                                | 소수 출처·수신을 정확히 제한. 429·권리 변화·uncertain·중복이면 중단      |
| R10E 인증·사진·기기       | 개인 Firebase·Apple·Google·AdMob 각 필요 범위 승인                      | 기기·접근성·보안·삭제·동의. 실증이 없는 기능 비활성 유지                 |
| R10F 출시 심사            | 실비 계획·권리·독립 운영자·스토어 심사와 Production 승인                | 안전한 단계 공개·비상 정지·복귀. 비용 및 운영 자격 미확인 시 보류        |

## R10B 승인서

- 본인 계정, project·리전, 담당자, 통제 HTTPS endpoint, JST/UTC 실행 창, 확인된 최대 비용 및 책임자를 지정한다. 실제 값은 미제공이다. 이를 확인하기 전 계정에 자원을 만들지 않는다.
- 우선 후보는 Cloud Run Jobs + Cloud Scheduler다. 기존 Node pinned HTTPS를 사용한다. 1 vCPU·512MiB·task 1·parallelism 1·retry 0, 최대 3회, 실행당 HTTPS 최대 4회, 총 12회, 응답 256KiB·수집 30초 wall, 청구 60초/회 가정이다. /robots.txt와 합성 자료만 쓴다. Scheduler 한 번을 총 횟수에 포함하며 끝나면 비활성화한다. 누락 슬롯은 일괄 실행하지 않는다.
- us-central1 공시 단가로 CPU 180vCPU-s와 RAM 90GiB-s를 완전 과금하면 $0.00342다. Scheduler 1작업 31일 $0.10, Artifact Registry 0.25GB 월 $0.025를 합쳐 $0.12842(약 ¥20.63)다. 이는 예상 단가 시나리오이며 리전·초과 실행·로그·컨테이너 빌드·네트워크·KMS·키·세금·다른 프로젝트를 더한 확정 최대치는 없다. 무료 할당 잔량을 확인하면 이 비용이 0일 수 있다. 예산 알림은 과금을 차단하지 않으므로 최대비용을 합의할 수 없다면 시험하지 않는다.
- 정상 DNS 전체 응답, 숫자 public pin, remoteAddress, 원 SNI·TLS, redirect·robots·응답 한도와 PC 종료 시각을 기록한다. Ed25519 hash/audience/lane·만료·회전·폐기·replay와 승인 철회, 외부 효과 멱등성과 손실 후 재개를 검증한다. Cloudflare Worker 직접 fetch는 차단하고 실제 원격 D1 인수는 R10C로 분리한다.
- 맡은 Job만 호출하는 IAM, 키 읽기 최소권한, 명확한 TTL을 둔다. 운영자 승인 철회, 소켓·권한·견적 불일치, 시간/요청 초과에서는 실행을 정지한다. 스케줄과 시험 권한을 비활성화하고 receipt와 checkout 무결성을 E에 기록한다. 실제 원격 자료나 기존 자원에는 적용하지 않는다.
- AWS Lambda + EventBridge는 월 100만/400,000GB-s와 예약 1,400만 무료 가정, 실제 계정 자격 및 지연·NAT·로그 요금 확인 후 대안이다. OCI A1은 Always Free 문서의 현재 1,500 OCPU-h·9,000 GB-h와 가용성·회수·보안 관리 비용을 확인한다. Windows Node는 수동 대안이며 PC OFF 지속 운영의 후보가 아니다. Dots는 보조, Actions는 CI용이다. 회사와 상시 전원 장치를 요구하지 않는다.

[R02 승인안](../dev-r02/controlled-test.md) · [Jobs](https://cloud.google.com/run/pricing) · [Scheduler](https://cloud.google.com/scheduler/pricing) · [Registry](https://cloud.google.com/artifact-registry/pricing) · [Google 예산 경고](https://cloud.google.com/billing/docs/how-to/budgets) · [Lambda](https://aws.amazon.com/lambda/pricing/) · [EventBridge](https://aws.amazon.com/eventbridge/pricing/) · [OCI](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)

## R10C 승인서와 원격 복구

원격 0004와 로컬 0001–0012를 먼저 대조한다. 0005 이후 적용은 기존 이벤트와 시설을 대상으로 승인받고, R02 인수·lease, R03 검역, R04 과학·권리, R06 회원·커뮤니티·사진, R07 Telegram과 X, R08 WebAuthn·광고·공지, R09 공통 예산·보호 원장·복구는 운영 migration과 별도인 격리 스키마다. 신규 additive PR과 개별 작업 승인을 요청한다. 스키마 변경 대상, 백업과 시험 namespace, 각 바인딩·audience·키, 최대 비용·구성 롤백 및 보존 기간을 승인서에 넣는다. 공개·회원·관리자·서명 인수·Outbox 기본 OFF다.

사용자 승인 후 행사 제어, 서명 인수, 과학 읽기·검색, 회원·커뮤니티·사진, 관리자 인증·권리 철회·예산, 광고·공지, Telegram Outbox, 비상 정지·복구를 합성 staging 경로로 각각 계측한다. 공식 CPU와 로컬 CPU/벽시계 분리, P50/P95/P99/최대와 표본·누락, cold 및 emoji, DB rows, R2 A/B, subrequests·메모리·오류를 기록한다. P99 8ms와 Free 10ms를 구분하고 기준을 넘으면 해당 경로를 닫는다. 같은 invocation 안의 단계 분리를 새 CPU 한도로 계산하지 않는다.

R09R2의 단일 저장소 권위는 분산 D1/R2의 원자성을 증명하지 않는다. 각 저장 효과 전 권한·세대 재검증, 쓰기 drain, 버전 일치, 암호화와 Ed25519 상위 manifest, 워터마크만으로 확인된 partition을 봉인한다. 단위당 15,000행·32MiB·256객체를 유지하고 큰 저장소에서 서로 겹치지 않는 ID 범위와 상위 manifest의 전체 집합을 검증한다. 인증 취소·권리 철회·회원 삭제·정정·uncertain Outbox 보호 원장을 적용한 뒤 독립 승인자와 되돌릴 기존 버전을 확보한다. 원격 일치·암호화 키·복구 시점/분할은 별도 승인 시험을 기다린다. [R09 기존 계획](../dev-r09/controlled-operation.md)

## R10D 승인서

| 후보                           | 적합한 이유                  | 남은 권한                                                              |
| ------------------------------ | ---------------------------- | ---------------------------------------------------------------------- |
| 국립천문대 NAOJ 공식 행사/고지 | 일본어 원문과 변경·정정 확인 | 공식 feed·path·robots, 출처·번역·채널별 권리, 개별 이미지 크레디트     |
| JAXA 츠쿠바 우주센터 행사 고지 | 기존 등록 기관 행사          | 허용 경로·이용 정책, 실제 접근 빈도, 소재 소유자와 상업 이용 사전 허가 |
| NOAA SWPC 공식 예보·공지       | 시간·판본이 중요한 과학 후보 | 공식 API 한도·권리, 유효기간·현시성 및 제3자 소재 확인                 |

선정은 등록 후보일 뿐이다. 첫 단계는 승인된 후보 1개, 하루 1회·robots/redirect 포함 최대 4호출로 제한하고 오류 시 다른 사이트로 확대하지 않는다. 출처·이미지·번역과 채널별 광고 표시 권리는 독립 검토한다. [NAOJ 저작권](https://www.nao.ac.jp/terms/copyright.html) · [JAXA 이용정책](https://global.jaxa.jp/policy.html) · [NOAA 데이터](https://www.swpc.noaa.gov/content/data-access)

사용자가 지정한 수신자 별칭과 private Reports, 기간, 삭제·발송 권한을 열람으로 확인한다. 합성 [試験] 星空ひろば 受信確認 A/B 각각 한 건과 승인된 합성 Issue 한 건으로 구성한다. 이메일은 private 알림의 별도 도착 증거로 확인한다. 중복, 권리 불일치, 429·취소·uncertain이면 자동 재발송을 차단한다. X는 수동 초안이며 게시를 발송 범위로 잡지 않는다. 실제 공급자와 주소는 아직 승인되지 않았다.

## R10E와 R10F 출시 체크리스트

- 星空ひろば, Android/iOS dev.raccoon26.hoshizorahiroba, Android preview 접미사 .preview를 확인했다. 아이콘, 표시명, 패키지, iOS 15, Android APK/AAB와 iOS unsigned를 구분한다. 합성 카탈로그·개발 전용 로그인·인증 소스 제외와 실제 배포 서명은 별도 검토한다.
- 개인 Firebase에 issuer·audience, WebAuthn RP와 HTTPS origin을 격리하고 회원·직원 분리, 삭제 및 토큰 폐기를 확인한다. 이메일 검증/재설정, Apple/Google, APNs/FCM은 승인된 개인 시험자와 낮은 횟수로 별도 실행한다.
- 실제 Android·iPhone에서 HEIF, 제한 사진 접근, Keychain/Keystore, 업로드 중단·EXIF 및 GPS 제거, 큰 일본어·VoiceOver/TalkBack, 프레임/메모리, 30분 유지와 단절 복귀, 광고 OFF/거부/권리 실패를 시험한다. 시뮬레이터·unsigned CI와 실제 기기는 별도 증거다.
- 약관·개인정보, 사용자 콘텐츠 신고·차단·삭제, 제3자 라이선스와 광고 동의, App Privacy/Data Safety, 스토어 심사·개인 계정의 Google 12명/14일 조건을 각각 확인한다. 스토어 비용은 별도 결제 승인 대상이다.
- 1인 운영자는 조사·초안·신고·광고 종료·긴급 정지와 권리 보호를 담당할 수 있다. 편집·권리/과학 검증 후 공개, 표시/복구 승인 및 재개는 작품·단계별 독립 검토자를 확보한다. 단독 담당자는 보류와 보호만 수행하고 여러 계정으로 독립성을 대체하지 않는다.
- 마지막 승인에는 실제 청구·예비비, 모니터 담당자, 사용자/스키마 데이터 권리, rollback 및 비상 정지, 동의·광고·Production 활성화 각각의 결정이 필요하다. 앞선 단계 미통과 기능은 공개하지 않는다.

[Apple 심사](https://developer.apple.com/app-store/review/guidelines/) · [Play 개인 계정 시험](https://support.google.com/googleplay/android-developer/answer/14151465) · [기존 출시 체크리스트](../../RELEASE_CHECKLIST.md)
