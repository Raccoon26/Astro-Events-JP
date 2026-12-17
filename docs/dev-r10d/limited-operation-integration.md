# 개인용 제한 운영 일괄 검토

## 최초 실사용 승인 명세

기준은 Draft [PR #55](https://github.com/Raccoon26/Astro-Events-JP/pull/55)의 `27582e8307bdaaf0010c3007c71083bd8737aa7c`이다. 기존 #53·#54 및 합성 시험 증거를 보존한다. 아래 항목은 각각 독립적인 승인으로 처리한다. 이번 후보의 원격 Worker 진입점, Cron, 알림 설정은 진단 모드를 유지한다. 로컬 연결 코드가 있어도 최초 실사용 전 staging의 과학 수신·편집·Outbox 운영 DB 식별과 계정 계측 바인딩을 확인해야 한다. 격리 fixture의 허가 및 증거값은 staging 권한 근거로 쓰지 않는다.

### Staging 읽기와 DDL

2026-12-17 JST에 지정 DB를 조회한 기존 Wrangler 인증은 오류 `10000`을 반환했고 앞선 REST 읽기도 HTTP 401이었다. 지정 계정의 별도 Cloudflare 읽기 연결로 staging DB `14a756a0-4721-482a-9021-47d237be6f02`의 최신 마이그레이션 `0004`, 저장량 `389,120 B`, 과학 테이블 부재를 확인했다. D1 백엔드는 Time Travel을 지원하며 확인 당시 북마크는 `00000183-00000000-00005143-b438d06b62657bb8b866586b2988ee77`다. 사전 점검 북마크를 보존하고 실제 적용 직전에 재확보한다. CLI 재현용 `scripts/first-operation-inspect.mjs`는 지정 계정의 **D1 Read** 권한으로 같은 대상만 읽는다. [D1 조회 권한](https://developers.cloudflare.com/api/d1/methods/query/) · [D1 북마크 읽기](https://developers.cloudflare.com/api/d1/time-travel/methods/get-bookmark/)

최초 운영용 DDL은 과학 수신·검역·편집·Outbox 테이블 및 인덱스 50문장과 [staging 최초 실행 원장](../../staging/first-operation.sql)의 1문장이다. 그 순서로 적용한다. 기존 정의에서 `INSERT`를 제외한 과학 DDL은 [DDL 생성 도구](../../scripts/first-operation-ddl.mjs)로 재현한다. 생성본 SHA-256은 `406c5229e215e3e930811523235cfc11780f3439ee9040c5f23c4dce7cf74726`, 실행 원장 SHA-256은 `44587e559da2be045b41b42b71c84324cdbfd265337fa232391118c0f7559701`이다. 로컬 `0004` 위에서 두 파일을 적용하고 정확한 외래 키·기존 스키마 보존·초기 승인 0건을 검증했다. 신규 테이블은 기존 마이그레이션의 자료 테이블을 참조하지 않아 `0005–0012` 일괄 적용을 이 승인안에서 제외한다. 과학 런타임의 staging 전용 DB 식별과 실계측 바인딩은 별도로 검증한다. 장애 시 staging 트리거와 외부 전송을 닫고 적용 직전 북마크 및 당시 배포 ID의 복구 승인을 받는다. 복구 뒤 Outbox와 외부 발송을 대조하고 결과 불명 메시지는 재전송하지 않는다. [D1 복구 조건](https://developers.cloudflare.com/d1/reference/time-travel/)

### 승인 및 중단 조건

| 항목                   | 승인 요청의 정확한 범위                                                                                                                                                      | 중단과 복구                                                                                                                                                   |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NASA Profile B         | staging 승인 행에 별도 만료를 넣어 `https://www.nasa.gov:443`의 `/robots.txt` 및 `/news-release/feed/` 두 경로의 실제 TCP 피어 미입증 위험만 수용                            | 지정 DNS 전후 응답이나 호스트, TLS·robots 검사가 불일치하거나 지원하지 않는 CNAME·IPv6 응답이면 닫는다. 실제 CNAME, TLS, CPU는 원격 미확인이다.               |
| NASA 첫 수집           | 지정 staging 후보와 시간창에서 한 사이클, `GET` 최대 2회, 리다이렉트 0회, 응답당 256 KiB, 기존 R03 파서 항목 12개, 격리 저장                                                 | 승인·비용·DNS·크기·검역·시간 위반 시 영속 원장을 정지한다. 시작·요청 기록은 되돌리지 않는다. 후속 사이클이나 추가 기사·이미지 요청으로 보상하지 않는다.       |
| Telegram 첫 발송       | 기존 보안 저장소에서 확인할 본인 개인 채팅 및 봇 한 개, 승인된 복사용 기사·본문 지문 한 건, `getMe`·`getChat` 각 1회, `sendMessage` 최대 1회, 자동 재시도 및 파일 업로드 0회 | 동의·판본·권리·소유자·비용·만료를 발송 전 검사한다. 빈 응답·타임아웃·무효 영수증은 `uncertain`으로 남겨 재발송하지 않는다.                                    |
| Staging D1             | ID `14a756a0-4721-482a-9021-47d237be6f02`, 기준 `0004`, 과학 DDL 50문장과 원장 1문장, 위 SHA-256 및 적용 직전 북마크                                                         | 권한·현재 스키마·예상과 실제 D1 사용량·백업 근거가 다르면 적용하지 않는다. 적용 후 무결성 또는 진단 실패 시 외부 효과를 닫고 승인된 버전·북마크에서 복구한다. |
| PR 병합                | #55의 승인 시점 정확한 HEAD와 `main`의 `quality` 보호 조건. 기존 #53·#54는 원본 증거로 유지                                                                                  | 필수 검사가 부족하거나 HEAD·대상 범위가 바뀌면 Draft 상태를 유지한다. 병합이 유발할 수 있는 기존 staging 진단 배포도 검토한다.                                |
| Production 제한 활성화 | `astro-events-jp-production`의 대상 배포 SHA와 공식 사용량, staging 실증 후 별도 승인된 한 사이클·본인 메시지 1건                                                            | staging 전용 원장은 Production에서 열리지 않는다. Production용 대상·허가·중단과 복구 시점을 새로 확정한 뒤 승인한다.                                          |

Profile A의 기존 Node HTTPS 전송은 실제 소켓 피어와 TLS 이름을 함께 검사한다. Workers의 `node:https` 구현은 관리형 `fetch()`를 사용하고 소켓 접근·SNI 옵션을 제공하지 않는다. 기존 전송기를 그대로 재사용해 결속을 입증할 수 없다고 판단했다. Profile B 후보는 기존 DoH 응답 상한·공개 주소 검사·HTTPS 스트림 상한을 재사용한다. `robots.txt`는 승인된 첫 요청의 규칙을 검사한 뒤 해시를 원자적으로 봉인하며, 기존 승인 해시가 있으면 정확히 일치해야 한다. 두 번째 요청을 허용하기 전에 첫 결과와 DNS를 다시 대조한다. 이 조건으로 실제 TCP 피어 결속이 생기지는 않는다. [Workers Node HTTPS 제약](https://developers.cloudflare.com/workers/runtime-apis/nodejs/https/) · [Workers TCP 소켓](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/)

기존 Windows 보안 저장소는 자격 형식과 동일한 본인 대화 ID 설정을 로컬에서 확인했다. 봇과 대화의 실제 서버 신원은 승인된 창의 위 두 확인 요청으로 대조한다. 후보 코드는 기존 과학 Outbox의 동의 및 권리 가드, 쓰기 전 `started` 기록, 영수증 기록을 사용한다. 영속 1회 한도는 승인한 대화 바인딩 지문과 기사 본문 지문 및 활성 Outbox 복사 임대를 동시에 검사한다. 해당 코드로 NASA 또는 Telegram 엔드포인트에 실요청하지 않았다.

### 비용 장부와 CI

`60 Workers / D1 읽기 88,300행 / 쓰기 4,062행`은 수집·편집·전송 한 묶음의 **보수적 예약 환산**이다. R10C 합성 시험 상한 `20,000읽기 / 5,000쓰기`는 합성 시험 세대에만 적용하며 운영 승인으로 전용하지 않는다. 최초 운영 후보는 기본 예약과 staging DDL·감독·정리를 별도 필드로 받아 합산하고, 호출당 subrequest는 각 단계의 합계 대신 최댓값을 평가한다. 운영 계측이 없거나 15분 내 같은 UTC 날짜의 유효한 값이 없으면 실행을 막는다.

| 예약 항목                                      | Workers 환산 | D1 읽기 | D1 쓰기 |
| ---------------------------------------------- | -----------: | ------: | ------: |
| 수집·검역·편집·Telegram 1건                    |           60 |  88,300 |   4,062 |
| 과학 DDL 50문장·원장 1문장 및 확인의 제안 여유 |            1 |     600 |     160 |
| 감독·계측의 제안 여유                          |            4 |   4,000 |     200 |
| 정지·정리의 제안 여유                          |            2 |   1,500 |      60 |
| staging 초기화와 운영을 포함한 조건부 합계     |           67 |  94,400 |   4,482 |

조건부 합계는 승인안용 여유값이며 원격 초기화와 운영 호출의 청구 실측값은 아니다. 계정 GraphQL의 12월 17일 00:27 JST 보고값은 Workers 6건, D1 7읽기, 0쓰기다. 같은 UTC일 Observability는 Free·정상 및 36,917바이트를 보고했다. staging DB 저장량은 확인했고 계정 전체 D1 저장량과 실제 운영 CPU는 미확인이다. 실제 사용은 지정 계정 Free·잔량·공식 CPU 10ms와 최종 합산 예약이 확인될 때만 월 추가 비용 0엔을 전제로 검토한다. [Workers 한도](https://developers.cloudflare.com/workers/platform/limits/) · [D1 가격](https://developers.cloudflare.com/d1/platform/pricing/)

기준 HEAD의 필수 `quality`는 push와 PR에서 각각 통과했다. Windows Flutter·Android, R04 계약, R06 인증도 통과했다. 앱 워크플로가 실패로 표시된 이유는 선택 `iOS unsigned` 작업이 macOS arm64 호스팅 실행기를 배정받지 못해 취소됐기 때문이다. iOS 컴파일은 시작되지 않았다. 현재 통합 브랜치를 사용하고 기준 HEAD 이력을 보존한다.

---

## 기존 통합 검토의 이력

대상은 Cloudflare 계정 `1514f5aa90cda572796a699965567bee`, Astro-Events-JP의 지정 staging과 `dev/dev-r10cd-limited` 통합 후보다. R10C [PR #53](https://github.com/Raccoon26/Astro-Events-JP/pull/53) `951467b`를 기반으로 R10D [PR #54](https://github.com/Raccoon26/Astro-Events-JP/pull/54) `b2dc59f`의 고유 변경 여섯 개를 원래 순서로 옮겼다. 양쪽에서 동일 패치로 확인된 계정 고정 회귀 기준 변경 한 개는 R10C 이력을 사용한다. 기존 Draft, 회차 복구, 원자적 예약, 고정 D1 원장, PC 독립 실증과 Pilot 6/10회 및 기존 성공 1회를 유지한다. 연속 성공과 안정성 시험은 승인된 제한 운영과 병행한다.

## 통합 검증 범위

합성 NASA RSS를 기존 수집기에서 robots 정책과 함께 읽고 Ed25519로 서명한다. 격리 D1의 서명 수신, 재생 거부, 과학 검역, URL·게시 날짜 보존과 일본어 편집을 연결했다. 검토자와 승인자를 구분한다. 별도 출처·판본·텍스트 권리·수신 동의가 확인된 1건에서 X 초안의 가중 문자 수와 모의 텔레그램 복사 메시지를 검사한다. 같은 메시지의 두 번째 발송은 차단한다. RSS 리다이렉트는 추가 요청 전에 실패하며 12시간 간격과 2요청 상한은 테스트 고정 범위에서 검사한다. [합성 수집과 발송을 연결한 회귀 검사](../../tests/dev-r07-editorial.test.ts)

R02 수집과 R03 검역, R04 카탈로그, R07 과학 Outbox는 현재 격리 예산·DB 식별 또는 모의 전송을 요구한다. 실제 운영 후보에는 승인된 계정 계측과 원자적 예약, staging 전용 DB 식별과 허용된 전송 바인딩을 좁은 범위로 연결해야 한다. 기존 배포 진입점과 Cron은 진단 모드다. 첫 일본어 요약과 X 초안은 검역된 기사에 대한 운영자 편집과 독립 검토를 사용한다. 기사 전문, 이미지 파일, 외부 페이지는 가져오지 않으며 원본 URL·크레디트·이미지 직접 링크는 자산별 근거가 있는 항목에만 표시한다. [NASA RSS](https://www.nasa.gov/rss-feeds/) · [NASA 이미지 및 미디어 권리](https://www.nasa.gov/nasa-brand-center/images-and-media/)

## 전송과 텔레그램 준비

**Profile A 우선 검토.** 기존 Node 전송기는 공개 IPv4 검사 후 직접 연결 주소를 고정하고 TLS 호스트명과 실제 소켓 피어를 확인한다. 로컬 Node에서 재사용할 수 있다. 지정 Cloudflare Free Worker에서 동일한 피어·TLS 속성이 입증된 구현은 현재 없다. Worker TCP의 `remoteAddress`는 생략될 수 있고, 관리형 `fetch()`는 피어 결속 정보를 내주지 않는다. `resolveOverride`의 같은 존 제약도 NASA 도메인에 적용할 수 없다. NASA 실시간 DNS나 TLS 프로브는 실행 승인 범위에 포함한다. [기존 Profile A 전송](../../scripts/pinned-transport.mjs) · [Workers TCP 소켓](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/) · [Workers Request](https://developers.cloudflare.com/workers/runtime-apis/request/#requestinitcfproperties)

**Profile B 한정 제안.** `www.nasa.gov:443`의 `GET /robots.txt` 및 `GET /news-release/feed/`만 허용한다. 정확한 경로, TLS 인증서 검증, 요청 전·후 A/AAAA 검사와 집합 대조, 내부·사설·차단 IP 배제, 리다이렉트와 쿼리 차단을 적용한다. 각 응답은 256 KiB, 요청은 최대 2건, 한 사이클과 최대 12개 항목으로 제한한다. 지연·초과·변경 시 해당 회차를 닫고 최소 12시간 간격을 유지한다. 이 검사로 실제 TCP 피어와 DNS 결과의 결속은 입증되지 않는다. 승인 후 staging 후보에서 보안·CPU를 확인하고, 승인 범위를 벗어난 네트워크 호출은 차단한다.

**텔레그램.** 기존 로컬 자격 저장소와 전용 실전 시험의 비공개 채팅 확인 로직을 확인했다. 해당 시험 전송기는 `TEST` 문구와 별도 Reports 자격을 요구한다. 과학 Outbox에는 실제 전송 경계와 이 최초 묶음의 영속적인 1건 한도를 연결해야 한다. 별도 승인에 앞서 챗 ID나 봇 토큰을 보고서로 옮기지 않는다. 승인 시 기존 봇의 `getMe`와 `getChat`으로 본인 개인 채팅 한 개를 확인하고, 현재 수신자 동의·허용 챗 ID·편집 판본·권리·만료를 발송 직전 대조한다. 제안 상한은 복사용 텍스트 `sendMessage` 1건과 자동 재시도 0회다. 확인 메시지나 사진 업로드는 제외한다. 429와 확정 거절에서도 같은 시험을 멈추고, 결과 불명은 원장에 남겨 자동 재발송하지 않는다. [Telegram sendMessage](https://core.telegram.org/bots/api#sendmessage) · [복사 버튼](https://core.telegram.org/bots/api#copytextbutton)

## Staging 확인과 마이그레이션 절차

2026-12-16 JST 읽기 확인에서 `astro-events-jp-staging`의 배포 `4c2128ee-8b92-4555-872f-61180841c7e3`, Cron `0 */3 * * *`, Health HTTP 200 및 수집·알림 `false`를 확인했다. 대상 DB는 리소스 매니페스트의 `14a756a0-4721-482a-9021-47d237be6f02`다. 기존 계정 인증과 계정 읽기 토큰의 DB 상세 조회는 HTTP 401이었다. 최신 직접 확인은 12월 10일의 `0004`이며 이번 시험 창에 다시 확인해야 한다. [Staging 리소스](../../cloudflare-resources.json) · [기존 0004 및 로컬 복구 증거](../dev-r10c/README.md#staging-스키마)

실제 처리에는 현재 승인된 staging 마이그레이션 또는 재사용 가능한 동일 계정의 승인된 격리 바인딩이 필요하다. `0004`라면 기존 `0005–0012` 중 적용 대상과 선행 의존성을 대조한다. `0012`는 격리 원장만 추가한다. 과학 수신·카탈로그·Outbox의 `r02_`·`r03_`·`r04_`·`r07_` 운영용 DDL과 식별자, 예산 및 별도 활성화 규칙은 staging 전용 변경으로 준비해서 승인에 포함한다. 합성 fixture의 마이그레이션을 원격 DB에 직접 적용하면 안 된다.

1. 읽기 권한으로 staging DB ID, 마이그레이션 원장, 보류된 Outbox와 기존 조회의 기준값, 현재 Worker 배포 ID를 확인한다. 실제 적용 전에 동일한 시작 스키마에서 전진 및 실패 복구를 검증한다.
2. 수집과 알림을 멈춘 상태에서 정해진 staging 시간창을 확보한다. D1 Time Travel 지원 여부와 복구 북마크를 확인한다. 계정 Free의 지원 DB는 7일 내 복구 가능하다. 기존과 추가 스키마 체크섬, 행 수, 인덱스와 참조 무결성, 거부·보류 및 중복 방지 상태를 기록한다. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
3. 승인된 대상에만 추가형 DDL을 적용하고 Health와 원장의 정지 상태를 먼저 재검사한다. 실패 시 배포를 원래 버전으로 돌리고, 승인된 범위 안에서만 DB 북마크로 복구한다. 저장 원장을 복구해도 이미 발생한 외부 발송은 되돌릴 수 없으므로 검증 중 실발송은 유지·복구 작업에서 분리한다.

## 예상 사용량과 일괄 승인

1회 수집과 편집 승인 기사 1건, 본인 채팅 복사 1건을 전제로 기존 R02·R03 계수와 R04 쓰기 8회·읽기 24회, R07 작업 23회까지 잡은 작업량 모델이다. Workers 예약 환산 60회, D1 읽기 88,300행·쓰기 4,062행, 저장 여유 4,738,688바이트, 관측 약 0.5 MB다. 실제 호출·SQL 청구 계측치와 구분하며, 초기화·감독·정리 및 공유 계정 사용량은 실행 시 별도로 더한다. NASA HTTPS 2건, 전후 A/AAAA DNS 최대 8건, `sendMessage` 1건이다. 별도 Queue를 전제로 하지 않는다. 기존 Queue가 반드시 필요한 배포안은 해당 승인에 기존 큐 ID 및 읽기·쓰기·삭제 예상량을 포함한다. [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) · [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/) · [Queues Free](https://developers.cloudflare.com/queues/platform/pricing/) · [관측 한도](https://developers.cloudflare.com/observability/pricing/)

월 추가 서버비 0엔은 Free 구독과 현재 계정 잔량이 확인되고 기존 보호 상한 및 호출당 CPU 10ms가 적용될 때의 목표다. 실제 제한 운영 시작 전에 staging을 포함한 계정 잔량, 현재 D1 저장량, 신규 사용량과 공식 호출 CPU를 확인한다. 과거 Pilot 상한을 이 모델로 대체하지 않는다.

12월 16일 23:57 JST 계정 관측 API는 Free·정상, 수집 상한 500,000,000바이트/일을 반환했다. 같은 UTC 날짜의 관측값은 24이벤트·32,171바이트다. 관측 API의 플랜과 사용량을 확인했으며 Workers 구독·D1 청구 및 잔량은 실제 실행 창에서 별도로 대조한다.

| 별도 승인 항목    | 승인에 포함할 정확한 대상과 상한                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------- |
| NASA 전송 위험    | 검증된 Profile A 재사용 또는 Profile B의 실제 피어 미입증을 위 NASA 호스트·두 경로에만 수용                 |
| NASA 실수집       | 지정 staging 후보의 SHA와 실행 시간창, 1회·2요청·256 KiB·12항목, 격리 저장 및 추가 페이지 요청 차단         |
| Telegram 실발송   | 보호 저장소에서 대조한 본인 개인 채팅 1개, 승인한 기사 복사 1건, `sendMessage` 1회, 재시도 0회, 발송 시간창 |
| Staging 원격 D1   | 해당 DB ID, 재확인한 원격 기준, 추가 DDL의 SHA, 백업 북마크와 적용·복구 시간창                              |
| PR 병합           | 통합 PR 및 정확한 HEAD, 필수 CI, 기존 Draft 처리 계획, main 병합이 유발할 수 있는 기존 staging 배포         |
| Production 활성화 | staging 증거 확인 후 실제 배포 대상·버전·종료 계획을 정하는 별도 결정                                       |

수집, 발송, 마이그레이션, 배포는 각각 위 승인 범위 내에서만 활성화한다. 위험 수용 여부나 필수 계측·증거를 확인할 수 없으면 현재 진단 모드를 유지한다.
