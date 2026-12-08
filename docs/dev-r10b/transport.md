# Cloudflare 전송 보안 판정

## 런타임과 문서

| 후보 | 근거 | 판단 |
| --- | --- | --- |
| Workers `fetch`와 `resolveOverride` | 일반 HTTPS가 가능하지만 실제 피어를 공개하지 않는다. `resolveOverride`는 기존 zone 제약을 받는다. [Request API](https://developers.cloudflare.com/workers/runtime-apis/request/#requestinitcfproperties) | 일반 출처 전송 차단 |
| `nodejs_compat`와 `node:dns` | 현행 날짜에서 호환 라이브러리를 사용할 수 있다. Workers DNS는 DoH이며 호출에 subrequest가 든다. A/AAAA 확인 결과는 그 연결의 실제 피어를 뜻하지 않는다. [DNS](https://developers.cloudflare.com/workers/runtime-apis/nodejs/dns/) | 독립적으로 검증한 전체 응답만 주소 심사 증거 |
| `cloudflare:sockets`, `connect`, `Socket.opened` | 공개 타입에서 주소 필드는 선택적이다. 고정 workerd 소스의 outbound `remoteAddress`는 `connect` 입력을 보존한다. Cloudflare IP 대역의 outbound TCP도 차단된다. [TCP](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/#considerations) · [고정 workerd 소스](https://github.com/cloudflare/workerd/blob/v1.20261110.1/src/workerd/api/sockets.h) | 숫자 주소를 전달했을 때 같은 숫자를 받아도 피어 증거 부족 |
| `node:net` | 같은 저수준 소켓 구현을 사용하는 호환 계층이다. 로컬 런타임에서 `Socket.remoteAddress`가 요청에 넣은 `localhost`였다. 수신 소켓에는 `127.0.0.1`이 기록됐으며 양쪽 연결의 애플리케이션 바이트는 0이었다. [net](https://developers.cloudflare.com/workers/runtime-apis/nodejs/net/) | 실제 서버 IP를 독립 확인할 수 없음 |
| `node:tls`, `checkServerIdentity`, `startTls` | TLS와 호스트 검증 API는 존재한다. 공개 이슈에는 숫자 IP에 연결하는 `startTls`의 `expectedServerHostname` 사용 시 edge SNI가 누락된 사례가 있다. 이 이슈는 프로젝트의 원격 계측과 별개다. HTTP(S) 호환 모듈 역시 TLS 옵션에 제한이 있다. [TLS](https://developers.cloudflare.com/workers/runtime-apis/nodejs/tls/) · [HTTPS](https://developers.cloudflare.com/workers/runtime-apis/nodejs/https/) · [workerd #6903](https://github.com/cloudflare/workerd/issues/6903) | 피어·SNI·PKI를 같은 연결에 묶는 지원 근거 미확보 |
| Windows Node pinned HTTPS | 전체 DNS 결과 검사, 혼합/IPv6·비공인 거부, 숫자 IPv4 연결, 커널 피어 비교, 원 호스트 SNI 및 인증서 검증을 HTTP보다 앞에서 수행한다. HTTPS 443, 승인 경로와 robots, 리다이렉트별 심사, 한도와 최신 승인을 유지한다. [Node 전송기](../../scripts/pinned-transport.mjs) | 기존 격리 대안 보존, 사용자 요구의 PC 종료·Cloudflare 단독 구성에는 부적합 |

로컬 소켓 시험은 workerd `1.20261110.1` 및 프로젝트 호환성 날짜에서 운영 사이트에 접속하지 않고 주소 반환을 비교한다. `Socket.opened.remoteAddress` 값은 `localhost:<port>`, `node:net` 값은 `localhost`였다. 오픈소스 소스와 로컬 런타임에서 동작을 확인했으며 Cloudflare 관리형 edge의 독립 피어 노출을 입증하지 못했다. 외부 호스트의 DNS·피어·SNI·인증서·리다이렉트와 실제 수집 CPU는 미측정이다.

기존 Node 격리 회귀는 DNS 응답과 승인 상태 변경, 비공인 및 혼합 응답 거부, 실제 피어·TLS 불일치 시 요청 금지, 허용 경로와 리다이렉트, 요청·응답·압축·시간 제한을 계속 검사한다. Workers의 `unavailableTransport`와 기존 `SafeHttpCollector`를 보존한다. DNS와 TLS 결과가 충족되지 않으면 source 유형에 관계없이 실제 전송을 차단한다. 네트워크를 바꾸는 별도 공급자, fetch 폴백, 프록시, 인증서 예외 또는 보안 기준 변경은 필요 시 새 사용자 판단 대상이다. [기존 격리 보안 증거](../../DEV10R_A_SECURITY_REPORT.md) · [출시 게이트](../../DEV10R_A_RELEASE_GATE.md)
