# 첫 공식 출처 검토 및 통합 계획

## 출처와 실행 승인

첫 공식 출처 후보는 기존 과학 디렉터리의 NASA News Releases RSS다. 공개 피드 안내가 있고 API 키가 필요하지 않으며, 로컬 RSS 리더가 공식 글 URL과 게시 날짜를 정규화할 수 있다. NASA 웹사이트의 일반 robots 정책은 검토 시점에 경로를 허용했다. 실제 런타임에서 정책을 다시 확인한다. NASA RSS 안내를 검토했으며 RSS 본문이나 글·이미지에 대한 프로젝트 수집은 실행하지 않았다. [NASA RSS 안내](https://www.nasa.gov/rss-feeds/) · [NASA robots.txt](https://www.nasa.gov/robots.txt)

| 승인 요청 항목 | 초기 1회 범위                                                                                                                                                         |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 호스트·포트    | HTTPS `www.nasa.gov:443`                                                                                                                                              |
| 정확한 경로    | `GET /robots.txt`와 `GET /news-release/feed/`. 쿼리, 사용자 정보, 비표준 포트 및 리다이렉트를 허용하지 않는다.                                                        |
| 빈도·크기      | 승인된 시험 창에서 최대 한 사이클, 두 HTTP 요청. 기존 후보 최소 간격 12시간 준수. 기존 256 KiB 파서 상한, 최대 12개 항목, DNS와 전송 검증 실패 시 그 회차 종료.       |
| 보관·전달      | URL, 확인할 수 있는 날짜와 검증 근거만 격리. 외부 글 및 이미지 URL은 메타데이터로만 보존하고 추가 요청이나 전송을 하지 않는다.                                        |
| 권리           | NASA를 출처로 표시하고 로고·개인·제3자 제공 콘텐츠는 개별 권리를 검토한다. 이용 권리를 확인하지 못한 사진은 해당 권리 정책이 링크를 허용할 때 공식 페이지를 안내한다. |
| 별도 승인      | Profile B의 잔존 위험 수용 혹은 피어 결속이 확인된 전송 방식, 정확한 대상과 횟수, 격리 기록 범위. Telegram 또는 그 외 전송은 별도 단계다.                             |

NASA의 대외 사용 지침은 크레디트와 비보증 원칙을 명시하며 제3자의 권리를 이전하지 않는다. robots 허용만으로 저작물의 이용을 승인하지 않는다. [NASA 이미지·미디어 이용 지침](https://www.nasa.gov/nasa-brand-center/images-and-media/)

Profile B는 전·후 DNS 응답과 HTTPS 인증서를 검사해도 관리형 `fetch()`가 연결한 실제 피어 주소를 노출하지 않는다. `resolveOverride`는 두 호스트가 사용자의 같은 존에 있어야 적용되므로 이 후보를 고정하는 수단으로 쓸 수 없다. 소켓 API도 Cloudflare IP 등 일부 주소의 접근을 제한한다. 적용하려면 피어 및 TLS 이름 검증이 기존 보안과 같은 수준인지 확인해야 한다. 향후 선택은 기존 IP 고정·피어 검증 전송 경로의 적용 가능성을 확인하거나, 별도 승인을 받은 단일 호스트·경로 Profile B에 한정한다. 범용 전송 시스템을 추가하지 않는다. [Workers Request](https://developers.cloudflare.com/workers/runtime-apis/request/#requestinitcfproperties) · [Workers TCP 제한](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/#troubleshooting)

## 로컬 자료 점검

행사 등록 114개 중 공식성 Verified 95개, 추가 검토 19개다. 상태는 review 103개, paused 2개, unsupported 9개이고 후보 이벤트 URL은 중복을 포함해 290개다. 과학 후보 15개는 모두 미활성이다. 공개 후보 3개, 키 후보 1개, 검토 중 11개로 구분한다. 날짜는 RSS·Atom의 게시 필드, 공식 API의 시간 필드와 HTML의 명시적인 게시·수정 필드만 각 정밀도로 기록한다. URL 및 날짜가 해당 형식에서 추출될 수 있다는 점은 합성 fixture로 확인하며 실제 운영 가용성과 분리한다.

## 브랜치 통합

두 Draft의 공통 기반과 패치 동등성을 확인해 R10C 위에 R10D 고유 변경만 옮긴 통합 후보를 준비했다. 기존 PR의 기록은 보존한다. 통합 후보와 필수 CI, staging 상태, 전송·비용 및 승인 경계는 [제한 운영 일괄 검토](limited-operation-integration.md)에 기록한다.
