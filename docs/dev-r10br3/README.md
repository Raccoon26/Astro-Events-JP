# DEV-R10BR3 Cloudflare Free 무인 실증

**READY_WITH_LIMITATIONS**. 지정된 합성 호스트의 `/robots.txt`와 `/r10br2/rss.xml`에 대한 Profile B 보안 승인과 조건부 원격 실행 승인을 확인했다. 보안 승인은 Cloudflare의 관리형 HTTPS와 TLS를 신뢰하는 범위다. 사전 DNS 검사의 결과와 실제 연결은 결속되지 않으며 실제 TCP 피어는 독립 관측할 수 없다. Profile A, 운영 Source 및 수집·발송 플래그는 기존 상태를 유지한다. [시험 범위](../dev-r10br2/approval.md)

## HTTPS 경로

- 기본 Worker Route는 같은 zone의 기본 `fetch()` 대상이 되지 않는다. Cloudflare의 `global_fetch_strictly_public` 옵션은 공개 진입 경로를 사용한다. Route 후보의 호출 Worker에만 옵션을 설정했다. 같은 zone의 규칙과 루프를 고려해 시험에는 전용 route와 고정 URL만 사용한다. Cloudflare 문서에 따라 로컬 workerd는 이 플래그의 원격 라우팅 동작을 모의하지 않는다. [Routes](https://developers.cloudflare.com/workers/configuration/routing/routes/) · [Fetch](https://developers.cloudflare.com/workers/runtime-apis/fetch/) · [호환성 옵션](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#global-fetch-strictly-public)
- 새 전용 proxied A 레코드의 `settings.ipv4_only`가 후보 설정이다. originless placeholder는 공개 RRset에 포함될 주소가 아니다. 공개 DNS에서 공인 A만 확인되며 AAAA가 0개인 경우에만 연결을 검토한다. 새 레코드의 설정을 실제 Free zone에서 읽어 검증할 수 있어야 한다. zone 전체 IPv6, 기존 레코드 또는 운영 서비스의 설정은 그대로 둔다. [DNS 레코드](https://developers.cloudflare.com/api/resources/dns/subresources/records/methods/create/) · [Originless 설정](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/#originless-setups) · [IPv6 지원](https://developers.cloudflare.com/network/ipv6-compatibility/)
- Custom Domain은 같은 zone에서 호출할 수 있다. 이 방식의 자동 생성 proxied 레코드는 읽기 전용이며 `ipv4_only`를 지정하는 지원 근거가 없다. 현재 연결에서 확인되는 기존 개인 active zone은 한 곳이다. 다른 zone, `workers.dev`, Service Binding을 지정된 공개 HTTPS 시험의 증거로 사용하지 않는다. [Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/#worker-to-worker-communication) · [관리형 DNS 레코드](https://developers.cloudflare.com/dns/proxy-status/enforce-dns-only/)

## 실행 직전 게이트

| 확인 항목        | 근거와 중단 조건                                                                                                                                                                                                                                                 |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 계정과 0엔       | 해당 개인 계정의 현재 Workers Free 요금제와 당일 계정 전체 Observability·Workers·D1 사용량 및 잔여량을 읽는다. `default_usage_model=standard`와 zone의 Free Website 표시는 Workers 구독 증거에 포함하지 않는다. 관측 이벤트 카운터와 0.5GB/일 수집량을 구별한다. |
| 이름과 DNS       | Worker·Cron·D1 저장량 및 시험 이름을 점검하고, 별도 DNS·Route 읽기 권한으로 기존 레코드와 wildcard 충돌, 전용 Route 및 권한을 확인한다. 지정 이름의 공개 DNS `ENOTFOUND`는 zone 구성과 권한의 증거 범위에서 제외한다.                                            |
| 사용량           | Workers 24회 계획, 시험 슬롯 3개, 슬롯당 HTTPS 4회·전체 12회, DNS 24개, D1 60,000 읽기·2,400 쓰기 및 원장 최대 18행·6MB 예약이다. 사전 조회 및 종료 확인의 비용도 실제 작업 예산에 반영한다. 무료 초과와 신규 결제는 허용하지 않는다.                            |
| 비활성 기본 구성 | 시험 collector와 endpoint에는 route, Cron, Preview, `workers.dev` 및 운영 바인딩이 없다. 예약 collector의 네트워크 어댑터는 Free/DNS 검증과 현재 시험 범위를 고정한 뒤 별도 시험 구성에만 연결한다. 운영 Worker에는 플래그를 추가하지 않았다.                    |
| 시간과 증거      | 사용자 PC 종료 가능 시간을 기준으로 미래 슬롯을 확정한다. 사전 검사와 첫 연결 시험에 성공한 뒤 PC OFF 슬롯을 안내한다. 로컬 시간과 공급자 공식 CPU를 구분하며 최대 3개 표본에 장기 P99를 적용하지 않는다.                                                        |
| 종료             | 시험 원장 지속 정지 → 시험 Cron 비활성화 → 전용 Route·DNS 비활성화 → 시험 전용 인증 폐기 → 읽기 전용 확인 순서다. 이미 미실행인 슬롯을 소급하지 않는다.                                                                                                          |

[Workers 계정 한도](https://developers.cloudflare.com/workers/platform/limits/) · [D1 사용량](https://developers.cloudflare.com/d1/platform/pricing/) · [Observability 공유 수집량](https://developers.cloudflare.com/observability/pricing/) · [기존 수집 주기](../dev-r10br2/cadence.md)

## 현재 관측

계정 소유자는 2026-12-08 JST에 대시보드의 Workers Free 상태가 Active임을 확인했다. 계정 읽기에서 Worker 3개, 기존 Cron 1개, D1 두 개와 총 778,240 B를 확인했다. 같은 UTC 날짜의 집계는 Workers 14요청과 D1 22읽기·0쓰기였다. 사용자 화면은 요청 14/100,000 및 Observability 이벤트 56/200,000을 표시했다. 바이트 단위 공유 수집량은 조회 권한 부족으로 미확인이다. 기존 로그인과 Cloudflare 연결 모두 해당 zone의 DNS 레코드 및 Worker Routes 조회에 HTTP 403을 반환했다. 시험 전용 공개 A와 AAAA는 조회 시점에 모두 `ENOTFOUND`였다. 시험 자원과 일정은 생성하지 않았다.

DEV-R02는 `READY_FOR_CONTROLLED_TEST`를 유지한다. PC OFF, 공식 CPU, DNS·TLS·서명·격리 검역의 원격 증거와 종료 확인 전 [PR #52](https://github.com/Raccoon26/Astro-Events-JP/pull/52)는 Draft다. DEV-R10C는 별도 작업이다.
