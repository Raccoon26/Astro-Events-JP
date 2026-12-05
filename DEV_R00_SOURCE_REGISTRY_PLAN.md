# 정보원 조사와 승인 원장

2026-12-05 JST 문서 조사. 아래는 심사 후보이며 기존 sources 114개와 동일 호스트·운영자·경로를 먼저 대조한다. 등록 단위는 기관 전체가 아니라 origin + 허용 경로 + 데이터 종류 + 목적이다. API/RSS 본문·사진에는 시험 요청을 보내지 않았다. 공개 안내·정책·robots 문서만 읽었다. 주기는 승인 후의 **상한 제안**이다. 명시된 쿼터가 없으면 무료 무제한으로 계산하지 않는다.

| 공급자 / 자료 | 공식 인터페이스·인증·할당 확인 | 제안 간격 / 장애 시 조치 | 권리·근거 |
|---|---|---|---|
| NASA 뉴스·임무 | RSS 목록 공개. 목록 열람 키 없음, 피드별 수치 미확인 | 12시간, GUID/ETag. 피드 폐지 시 보류 | NASA 제작·제3자·로고·인물 분리. [RSS](https://www.nasa.gov/rss-feeds/) · [이용 지침](https://www.nasa.gov/nasa-brand-center/images-and-media/) |
| APOD 사진·해설 | NASA APOD API 설명에 키와 WordPress 기반 변경 이력이 공존. 사용할 호스트·버전·키별 잔량 재확인, DEMO_KEY 상시 운영 제외 | 24시간, 날짜 멱등. 영상이면 사진 필드 null. 형식 변경 시 중단 | 천체사진 작가 권리, 해설 번역권 별도. [공식 구현/전환 안내](https://github.com/nasa/apod-api) · [제공자 제한](https://api.data.gov/docs/rate-limits/) |
| NASA Image and Video Library | search·asset·metadata·captions REST, 문서 예제는 키 없이 조회. APOD 키 쿼터를 전용하지 않음 | 24시간, NASA ID와 결과 페이지 cursor, 자산 링크 소실 시 원본 페이지 유지 | 메타데이터·센터·작가·자산별 고지 검사. [API 명세](https://images.nasa.gov/docs/images.nasa.gov_api_docs.pdf) · [NASA 미디어 정책](https://www.nasa.gov/nasa-brand-center/images-and-media/) |
| ESA 뉴스·탐사 | 공개 RSS 안내, 키·수치 한도 개별 피드 미실증 | 12시간, 공식 리다이렉트 경로 재승인 | 일반 ESA와 별도 CC 표기 구분, 광고용 별도 허가 검토. [RSS](https://www.esa.int/Services/RSS_Feeds) · [ESA 이용조건](https://photolibrary.esa.int/terms-and-conditions/) |
| ESA/Hubble 이미지·연구 | 공개 자료 페이지 후보, 선정할 피드/API·쿼터 미확정 | 24시간, 정책 경로 정규화 실패 시 정지 | 기본 CC BY 4.0의 전체 크레디트·예외·외부 음악/논문/로고 검사. [정책](https://esahubble.org/copyright/) |
| ESA/Webb 이미지·해설 | 별도 사이트. 공개 안내에 접근 가능, API·피드별 인증·한도 미확정 | 24시간, Hubble 승인과 캐시 키 분리 | 원문 credit·개별 제3자 표기·변경 사항 표시. [정책](https://esawebb.org/copyright/) |
| ESO 관측·연구·이미지 | 공식 보도/구독 자료, 선택한 피드와 요청 한도는 심사 시 특정 | 24시간, 객체 ID와 판본 보존 | 개별 예외, 식별 인물·상업 사용 및 추천 암시 제한. [구독](https://www.eso.org/public/newsletters/) · [저작권](https://www.eso.org/public/outreach/copyright/) |
| JAXA 발사·임무 | 보도자료 목록·배포 안내, 전용 API/키/쿼터 미확정 | 6시간, 발사 예정과 실제 발사를 별도 revision으로 저장 | JAXA와 제3자 자산 구분. [발표 절차](https://www.jaxa.jp/press/about/index_j.html) · [약관](https://www.jaxa.jp/policy_j.html) |
| ISAS 과학 임무 | JAXA 산하의 별도 origin. 공식 안내 HTML, RSS/API 미확정 | 12시간, robots 정책 확인 전 정지 | 협력기관 기여분·사진 문의 별도. [ISAS 공식 FAQ](https://www.isas.jaxa.jp/outreach/faq/index.html) · [JAXA 정책](https://www.jaxa.jp/policy_j.html) |
| 国立天文台 천문 현상·관측·계절 | 공식 뉴스 안내와 발행처 확인, 메일 구독은 자동 수집 피드로 간주하지 않음. 키/쿼터 미확정 | 24시간, 현지 관측 범위·시각계·연도 명시 | 활용 목적·2차 사용 승인·크레디트 개별 심사. [안내](https://www.nao.ac.jp/mailnews/) · [저작물 정책](https://www.nao.ac.jp/terms/copyright.html) |
| 国立極地研究所 극광·연구 | 홍보·아카이브·연구데이터 정책 별개. API/피드/등록 조건 자료별 미확인 | 24시간, 아카이브·회원 자료 제외 | 매체 게재 문의 및 데이터셋 라이선스 보관. [홍보](https://www.nipr.ac.jp/pr/) · [오픈사이언스](https://www.nipr.ac.jp/research/open-science-policy/) · [게재 신청](https://www.nipr.ac.jp/contact/contact-press.html) |
| NOAA SWPC 우주기상 | 공개 데이터 서비스 JSON/텍스트. 공개형 제품과 구독형 분리, 수치 한도 미확인 | 3시간, 관측/예보·issue time/valid until 구분, 중단 시 마지막 발행시각 및 만료 표시 | NOAA/NWS 및 협력기관별 출처, 경보 재가공은 사람 확인. [데이터 접근](https://www.swpc.noaa.gov/content/data-access) · [NWS 정책](https://www.weather.gov/disclaimer) |
| arXiv astro-ph | Atom API/RSS. legacy API 단일 연결·3초당 최대 1요청. 로봇 정책 충돌 시 실제 접근 보류 | 24시간, arXiv ID+vN, DOI 연결/철회. PDF 다운로드 기본 제외 | 초록·그림·번역의 권리 개별 판단, preprint 표시. [API 약관](https://info.arxiv.org/help/api/tou.html) · [RSS](https://info.arxiv.org/help/rss.html) · [라이선스](https://info.arxiv.org/help/license/index.html) |
| 東京大学 天文学専攻 / Harvard & Smithsonian CfA | 학과 연구발표 HTML / 기관 뉴스. 표준 공개 API·키·무료 한도 미확인, 원 논문으로 연결 | 각 24시간, 논문과 기관 발표 별도 ID, 기관별 장애 격리 | 학과 페이지·연구자 사진의 권리 보류. CfA는 각 자산의 credit·사용정책 확인. [東大](https://www.astron.s.u-tokyo.ac.jp/) · [CfA 정책](https://www.cfa.harvard.edu/news/image-use-policy) |

### robots 정책 조회 기록

고정 URL https://각호스트/robots.txt 의 첫 응답을 확인했다. 이 기록은 경로별 허가가 아니다. www.nasa.gov의 일반 그룹은 Allow /, www.esa.int는 빈 Disallow였다. www.jaxa.jp는 /errors/, /shared/, /img/ 등, www.eso.org는 /libs, /apps 및 일부 redirect 등, www.nipr.ac.jp는 회원·문서 경로 등을 제한한다. 東京大学 학과는 /tenmon/wp-admin/ 제한이 있다. CfA는 일반 그룹과 자동화 종류별 그룹·content signal이 함께 있어 목적별 재심사한다.

api.nasa.gov, images-api.nasa.gov, www.nao.ac.jp, services.swpc.noaa.gov는 404. esahubble.org·esawebb.org는 /robots.txt/로 301, ISAS는 404 안내로 302였다. export.arxiv.org의 일반 그룹은 Disallow /였다. **arXiv API 문서의 속도 제한만으로 해당 호스트 접근을 승인할 수 없다.** 다른 host·대체 피드 역시 별도 심사한다. 404·이동·불명확은 정책 및 허용 증거 재확인 대상으로 둔다.

### 승인과 실패 처리

원장에는 원본/정규 URL, 기관 관계 증거, 허용 host/path/query 및 redirect, 포맷·파서 버전, robots UA·본문 digest·조회시각, 약관 버전, 용도·채널, 인증 secret 참조, quota 단위·기간·최소 간격, 최대 바이트, 승인자·만료를 저장한다. robots/약관/소유자 변경은 즉시 hold. API 키는 서버 전용이며 URL 로그에서 제거한다. 304는 성공 체크포인트만 갱신한다. 429/503은 Retry-After와 예산을 적용해 다음 슬롯으로 넘기고 연속 실패 3회면 해당 모듈만 보류한다. 401/403은 인증/권리 심사, 404는 자산 소실 검토, parse drift는 fixture 검토로 보낸다. 본 조사로 승인된 수집 대상은 0개다.
