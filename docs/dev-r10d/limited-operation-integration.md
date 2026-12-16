# 개인용 제한 운영 일괄 검토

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
