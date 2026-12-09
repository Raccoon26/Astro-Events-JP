# DEV-R10BR4 Workers Free 제한 실증

전용 합성 endpoint는 astro-r10br2-fixture.33raccoon33.workers.dev다. 기존 개인 사이트를 배제하고 기존 계정의 workers.dev 서브도메인을 그대로 사용한다. 공개 Worker는 /robots.txt와 /r10br2/rss.xml 두 경로에서만 고정 합성 텍스트를 반환한다. D1·키·관측 로그 바인딩은 공개 endpoint에 없다. 수집 Worker의 공개 주소, Preview와 외부 쓰기 진입점은 비활성이다. [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)

## 전송 보안

- 이 시험에는 고정 source ID와 정확한 HTTPS 호스트·두 경로만 허용한다. Cloudflare 관리형 TLS를 사용한다. 사용자 승인과 현재 D1 슬롯을 각 연결 전에 확인하고 리다이렉트와 자격증명 전달을 차단한다.
- 한 연결마다 Cloudflare 관리형 DNS에서 A와 AAAA 전체를 확인한다. AAAA는 IANA ARIN·RIPE 할당에 속하는 Cloudflare의 공지 edge 두 범위(2606:4700::/32, 2a06:98c0::/29)로 좁힌다. 비공인·미할당·특수·변환·터널 IPv6와 RRset 변경 시 전체 요청을 보류한다. IPv4는 기존 공인 주소 검사를 재사용한다. [IANA 특수 주소](https://www.iana.org/assignments/iana-ipv6-special-registry) · [IANA 전역 할당](https://www.iana.org/assignments/ipv6-unicast-address-assignments) · [Cloudflare IP 범위](https://www.cloudflare.com/ips/)
- 수집 Worker의 global_fetch_strictly_public 설정으로 같은 계정의 공개 workers.dev URL을 호출한다. Service Binding을 사용하지 않는다. 공개 DNS 관측과 실제 TCP 연결의 결속 또는 피어 주소는 독립 검증되지 않는다. 운영 Profile A, 기존 합성 Profile B와 실제 정보원 정책을 보존한다. [Cloudflare Fetch](https://developers.cloudflare.com/workers/runtime-apis/fetch/) · [Cloudflare DNS](https://developers.cloudflare.com/workers/runtime-apis/nodejs/dns/)

## 실행·증거

첫 원격 Cron 호출은 공급자에서 성공으로 집계됐으나 수집 Worker는 D1 슬롯을 claim하기 전에 종료됐다. DNS·HTTPS·검역은 수행되지 않았다. 후속 Worker는 공급자 이벤트의 시각을 UTC 분으로 정규화하고, 공개되지 않는 예약 핸들러와 사전 승인한 정확한 D1 슬롯으로 실행 범위를 제한한다. 예약 문자열의 표현에 의존하지 않는다.

사용자는 Billing 화면의 Workers Free Active를 확인했다. 기존 R2 구독을 연결하지 않는다. 시험에서 두 Worker와 시험 Cron 최대 1개, 격리 D1 최대 1개를 사용한다. Cloudflare Observability 로그 수집은 시험 구성에서 비활성이다. 공급자 Workers·D1 집계로 사용량을, 격리 D1 슬롯과 결과로 실제 실행 시각을 대조한다. 해당 공급자 안전 한도 외 유료 플랜 전환이나 과금 작업은 없다. [Workers Free 한도](https://developers.cloudflare.com/workers/platform/limits/) · [Cron UTC와 전파](https://developers.cloudflare.com/workers/configuration/cron-triggers/)

실제 예약 한 건씩 설정하고 UTC의 월·일·시·분과 일치하는 슬롯만 받아들인다. 현재 UTC 일자에 30분 이내에 준비한 승인 레코드, 원자적 슬롯 claim, 지속 정지를 확인한다. 슬롯 최대 3개, 슬롯당 HTTPS 4건 상한과 총 12건, DNS 최대 24회, 단일 요청 5초, 작업 30초, 응답 256 KiB를 적용한다. 고정 합성 문서를 Ed25519로 서명·검증하고 실제 공급자의 최신 권리를 의미하지 않는 격리 검역 영수증만 저장한다. 게시, 알림, 운영 DB 연결과 실제 Source 접근은 하지 않는다.

PC 종료를 동반한 슬롯은 별도의 사용자 종료 구간과 공급자 기록이 있어야 성공이다. 네트워크 차단 시 외부 요청 없이 Cron과 격리 D1만 증명할 수 있다. 원격 HTTPS·공식 CPU·검역·PC OFF·정리를 독립적으로 기록하며 성공한 통제 시험도 공식 소스의 운영 승인은 아니다.

두 번째 예약은 공개 HTTPS 2건과 격리 검역 1건을 완료했다. 공급자 CPU는 35.570ms, 별도 시작 CPU는 28.649ms였다. 시험 경계는 그대로 유지하며 다음 후보는 고정 Cloudflare DoH JSON의 질의·전체 응답 검증과 기존 경량 XML 스캐너를 사용한다. 시험 번들의 범위를 합성 RSS로 제한하고 Node 호환성 초기화와 범용 과학 어댑터를 제외했다. 축소된 번들은 실제 CPU를 다시 측정하기 전까지 개선 증거에 포함하지 않는다.

종료 시 시험 DB를 지속 정지하고 시험 Cron과 endpoint를 비활성화하며 한시 서명 키를 폐기한다. 증거를 보관하며 기존 운영 Cron·Worker·DB·계정 서브도메인을 변경하지 않는다. [PR #52](https://github.com/Raccoon26/Astro-Events-JP/pull/52)는 전 증거 및 기존 보호 조건 충족까지 Draft로 유지한다.

## 실제 결과

**READY_WITH_LIMITATIONS**. 2026-12-09 JST에 원격 예약 3회를 사용했다. 00:40 예약은 공급자 호출만 성공했고 슬롯을 claim하지 않았다. 공식 CPU는 0.253ms였다. 01:02 예약은 01:02:32에 시작해 공개 HTTPS 2건, A 2개 및 AAAA 2개 검증, Ed25519 서명 및 격리 검역 1건을 완료했다. 공식 CPU 35.570ms는 Free 10ms 기준을 초과했다. 사용자 PC의 실제 종료 구간은 확인 대기다.

01:30 예약은 최적화된 실제 배포에서 5.506ms로 보고됐으나 DNS 검사에서 종료되어 HTTPS 요청과 검역은 없었다. 이 CPU 값은 전체 수집 경로의 측정값에 포함하지 않는다. 동일 패키지를 로컬 Workerd로 실행해 DNS 요청의 redirect=error가 네트워크 전 런타임 예외를 발생시키는 것을 재현했다. redirect=manual과 비-200·리다이렉트 응답 거부를 적용한 빌드는 격리 환경에서 모의 DNS 4건, 모의 HTTPS 2건 및 서명·검역을 성공했다. 수정한 빌드는 원격 시험 횟수 상한에 따라 배포하거나 재실행하지 않았다.

시험 DB에 지속 정지를 기록했다. 시험 Cron은 제거했고 두 Worker의 공개 주소와 Preview는 비활성이다. 서명 키를 삭제하고 활성 설정에서 폐기 여부를 확인했다. 운영 자원과 개인 사이트는 변경하지 않았다. DEV-R02는 READY_FOR_CONTROLLED_TEST를 유지하고 DEV-R10B의 실제 출처 활성화는 보류다.
