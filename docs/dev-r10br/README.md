# DEV-R10BR 공식 정보원 전용 HTTPS 모델

**ALTERNATIVE_TRANSPORT_READY_FOR_SECURITY_REVIEW**. 격리 구현과 합성 검증은 완료했다. 정책 변경 승인과 관리형 edge 실증은 별도 게이트다. 기존 DEV-R10B의 엄격한 전송 **BLOCKED** 및 TCP 관측은 역사적 사실로 보존한다. DEV-R02 `READY_FOR_CONTROLLED_TEST`를 유지한다. [R10B 전송 증거](../dev-r10b/transport.md)

## 보안 모델

| 항목      | Profile A                                                              | Profile B 제한 후보                                                                                           |
| --------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 전송      | Node HTTPS, DNS 전체 검사, 숫자 주소 pin, 커널 피어, 원 호스트 SNI·PKI | Cloudflare 관리형 HTTPS와 origin 인증을 신뢰하는 별도 모델. 실제 피어와 연결 DNS 결속은 검증할 수 없음        |
| 접근 범위 | 기존 승인 Source Registry 및 안전한 동일 origin 리다이렉트 절차        | 고정된 읽기 전용 출처 ID, 정확한 HTTPS origin·경로, 쿼리 없음. 동일 호스트라도 리다이렉트 거부                |
| DNS       | 기존 공인 IPv4 정책 유지                                               | 모든 A·AAAA 결과를 요구하며 IPv4 전용. AAAA 존재, 잘못된 A, 오류, 정보 누락, 같은 작업 중 A 집합 변경 시 차단 |
| 사용 상태 | 기존 Node 경로 보존, Worker는 기존 fail-closed                         | 코드에는 IANA 예시 도메인의 합성 RSS 출처 1개. 운영 Source, 환경 플래그, 실 DNS/HTTP 어댑터 바인딩은 없음     |
| 권한      | 기존 source 승인 및 로컬 실행 제어                                     | 합성 IO 주입을 명시해야 함. 별도 경로에서 source 및 승인·lease 확인, 서명된 정확한 scope 검역                 |

동일한 공인 A 집합을 두 번 보더라도 검사와 Cloudflare HTTPS 연결 사이에 다른 DNS 해석, 캐시 또는 프록시 경로가 개입할 수 있다. origin 이름 및 TLS 검증은 호스트 인증을 위한 보완 통제다. 운영체제 피어 증거, DNS pin 또는 사설 주소 접근 불가를 증명하는 수단으로 간주하지 않는다. 고정된 공식 출처도 탈취·DNS 변경·잘못된 운영·공급자 오류의 가능성이 있다. 이 차이를 수용하려면 사용자가 Profile B의 **지정 범위에 한정된 정책 변경**을 명시적으로 승인해야 한다. Profile A의 요건은 그대로다.

## 전송 및 검역 경계

1. 코드에 고정된 ID와 독립 승인 저장소를 모두 통과해야 한다. 정확한 feed와 같은 호스트의 고정 `/robots.txt`만 허용한다. 새 GET과 한정된 `Accept`, `User-Agent`, `Accept-Encoding`, 검증된 조건부 헤더를 생성한다. 입력 헤더의 Cookie, Authorization, Host 등은 전달하지 않는다. 등록, 발견된 링크, 사진, 페이지네이션을 요청 대상으로 승격하는 진입점은 없다.
2. 고정 hostname의 A/AAAA 전체와 같은 작업 중 집합의 변화를 검사한 뒤 현재 승인·lease를 다시 확인한다. 검토한 결과는 DNS 관측이며 실제 피어 정보로 기록하지 않는다. 허용된 송신이 시작된 뒤의 철회는 이미 보낸 바이트를 회수할 수 없다. 기존 R02 fence는 새 요청과 취소 이후의 캡처 저장·인수를 차단한다.
3. `redirect: manual`에서 모든 3xx를 거부한다. 조건부 `304`는 같은 URL에 대한 검증자가 존재하는 기존 R02 규칙으로 검증한다. 응답의 최종 URL이 다르거나 `redirected`가 보이면 폐기한다. 운영 권한이 없는 네이티브 workerd 격리 시험에서 합성 302 한 건을 받았고 목적지 호출은 0건이었다. Cloudflare의 `fetch_redirect_error` 플래그는 2026-12-22 이전 날짜에서 명시적으로 필요하다. 현재 프로젝트의 2026-11-11 날짜와 운영 설정을 유지했다. [Cloudflare 변경 이력](https://developers.cloudflare.com/changelog/post/2026-11-28-fetch-redirect-error/) · [Fetch](https://developers.cloudflare.com/workers/runtime-apis/fetch/)
4. identity 인코딩을 요청하고 관측 가능한 비identity 응답을 거부한다. Content-Length와 실제로 읽은 스트림에 256 KiB 상한을 적용한다. 기존 5초 단일 요청·30초 작업·4회 요청, robots digest·시간 간격·Retry-After를 재사용한다. Cloudflare가 응답을 변환하는 환경에서는 origin wire의 크기와 압축 처리 비용을 로컬로 입증할 수 없다. 실증에서 별도로 확인한다. [Cloudflare 압축 동작](https://developers.cloudflare.com/workers/runtime-apis/fetch/#how-the-accept-encoding-header-is-handled)
5. 소비자 D1을 별도로 두고 R02 Ed25519, per-lane 키, 유효기간, 현재 승인, 정확한 Source·lane·kind·원본 URL과 replay 제어를 거친다. R03에서 파싱, 격리 및 검역을 수행한다. 위조/범위 이탈 승인은 적재하지 않는다. RSS의 항목 링크는 데이터로 남고 자동 탐색하지 않는다. 앱 공개·권리 확인·과학 판정·Telegram 발송은 이후 별도의 기존 경계다.

## 권한과 관리형 런타임 제약

현재 `src/index.ts`, Worker 설정·기본 전송기·Node pinned 모듈은 변경하지 않았다. 합성 네이티브 D1과 테스트의 mock outbound만 사용했다. 후보 운영 모델은 별도 수집 Worker에 운영 D1/R2, 회원 DB·패스키, VPC/사설망, 운영자 API 키, Telegram·광고 자격증명을 연결하지 않는다. 필요 시 전용 최소 D1 체크포인트와 고정 검역 바인딩만 두고, 검역에는 공개키와 격리 D1을 사용한다. 향후 서명 키는 전용 수집 identity와 승인된 목적에만 할당하며 webhook이나 범용 URL 프록시를 제공하지 않는다. 실제 Worker 바인딩은 구성하지 않았고, Free에서의 전체 권한 격리와 데이터 접근은 원격 실증 때 확인할 조건이다.

고정 workerd `Socket.opened.remoteAddress`는 outbound 연결 입력을 반환하며 `node:net`도 같은 하부 소켓 계층을 사용한다. 현재 공식 문서는 주소가 제공되지 않을 수 있음을 명시하며 Cloudflare IP 범위에 대한 직접 TCP를 제한한다. 공개된 숫자 IP/startTls SNI 관련 edge 이슈도 남아 있다. Profile B는 입력 IP, HTTP 헤더 또는 서버 로그를 커널의 피어 증거로 사용하지 않는다. [TCP](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/) · [workerd 공개 구현](https://github.com/cloudflare/workerd/blob/main/src/workerd/api/sockets.h) · [SNI 보고](https://github.com/cloudflare/workerd/issues/6903) · [Workers DNS](https://developers.cloudflare.com/workers/runtime-apis/nodejs/dns/)

[출처별 검토](sources.md) · [Free·실증 계획](free-and-trial.md) · [요구사항 감사](audit.md)
