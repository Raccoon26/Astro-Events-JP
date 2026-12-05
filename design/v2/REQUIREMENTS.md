# DEV-R01 implementation guardrails
## Preserve
- 기존 DEV-00~10R-A, 850 테스트 기준, 마이그레이션 0001–0012, 47도도부현·VTuber·기존 출처·알림·중복/변경 감지·성능 목표 유지.
- 수집·알림 OFF, production 미변경, Workers 외부 수집 fail-closed, 승인된 Node 전송 경로 보존. 신규 수집 엔진은 독립 lane/lease/checkpoint/예산. 실수집·원격 D1·운영 배포·알림은 개별 승인.
- E:\Astro-Events-JP\repo 에서만 작업; 프로젝트 작업/임시 자료는 E:\Astro-Events-JP 내부. 새 C/D 프로젝트 경로 금지, 기존 이전 사본 삭제 금지. 회사 XServer Business/계정/스토리지/인프라 금지.
- Dots 선택 보조, PC OFF 핵심 수집 독립 목표. 검증 전 운영 가능하다고 단정 금지. 월 추가 운영비 0엔 목표. 자동 유료 전환·유료 API 필수·유료 AI·유료 X API 금지.
- Foundation 실제 최신 main·문서·라이선스·테스트·모듈 확인 후 버전 핀. Soramaru 콘텐츠/디자인/사용자/앱 ID/인증/환경/키 공유 금지.
## Coverage matrix
| 요구 | 시안 번호 |
|---|---|
| 천문 뉴스 | M02–03 |
| 연구 및 논문 | M04–05 |
| 공식 천체사진과 해설 | M06–07, M20 |
| 천체 도감 | M08–09 |
| 천문학 상식·역사 | M14 + v1 27 article |
| 천문 현상 | M10 |
| 우주개발·발사·탐사 | M11–12 |
| 태양 활동·우주 기상 | M13, M23 |
| 일반 관측·촬영 가이드 | M15 |
| 계절별 천체 | M16 |
| 관측 장비 | M17 |
| 홈 정보 허브·검색 | M01, M19 |
| 분야별 알림 | M18, A05 |
| 권리·검증·정정·철회 | M03/M05/M07/M09/M20–23, A01–04 |
| 수집 예산·무료 한도 | M24, A08 |
| X 수동 투고 지원 | A06–07, A03 |
| 기존 이벤트/커뮤니티/갤러리/인증/광고 | v1 기존 모바일 32 + admin 4 모두 보존 |
## Conceptual data contract (not an approved DTO)
공개 콘텐츠: id, kind, locale, source reference, publication/update/verification time, version, state, title, plain JP summary, claim references, media references. 출처·원문 링크·근거 등급·조회 허용 정책 포함.
Claim: source location, factual/hypothesis distinction, value/unit/uncertainty nullable, verification state and review evidence; 연구 논문은 DOI/arXiv, peer review state, revision, correction/withdrawal.
Celestial object: identifiers/aliases, class, constellation, observations with units & references, related content. Media: owner/credit/original URI, permitted channel by commercial/republication/modification/expiry/evidence, placeholder or link-only state. Mission/event: timezone/JST representation, schedule uncertainty and change history. Weather: observed vs forecast, valid-window, nullable metrics and units.
Notification: preferences per category, priority/frequency/digest, global gate, channel state, idempotency, post/withdrawal history. X draft: text/count/hashtags/media rights, approval, publication fingerprint, manual URL/time. Admin: stage/prod separation, audit, role/approval, budget counters. Source approval/revocation separate from publication.
정확한 이름·타입·API·DB 계약은 R01에서 실제 DEV_R00 문서, 기존 DB/API 및 Foundation 계약을 확인한 뒤 확정. 이 시안만으로 신규 필드나 마이그레이션을 자동 적용하지 않는다.
## Source policy
NASA, NASA APOD, NASA Image & Video Library, ESA/Hubble/Webb, ESO, JAXA/ISAS, 国立天文台, 国立極地研究所, NOAA SWPC, arXiv, 국내외 대학/연구기관 후보. 공식 API/RSS/허용 홈페이지 우선. 각 출처별 이용조건·권리·호스트·경로·요청 상한·지원 여부 검토 후 별도 승인. 이 목록은 활성 출처가 아니다.
모든 새 콘텐츠는 원문 기반 기록, 과학적 정확성, 저작권·광고 포함 채널별 허가, 검증 및 인용 조건 충족 시에만 게시/배포. 정정/철회는 읽기, 캐시, 검색, 알림, X 초안까지 전파. 원문 저장/이미지 원본 저장 불필요 시 금지. 데이터 보존/삭제 정책과 UGC 분리. 개인 촬영 장비 제어/개인 위치/베란다 방향/촬영 계획은 개발 범위 제외. 천체명 검색과 과학 정보·X 초안 지원만 포함.
## Validation
- v1 66개 SHA-256 + 기존 biome 설정 보존. 신규 v2 파일 전수 hash.
- 화면 경로/PNG/HTML 샘플 일치, 5탭 유지, 커뮤니티 내부 게시판/사진 갤러리 유지.
- 실제 Flutter 구현 시 기존 850개 검사 유지 및 신규 회귀, state restoration, 접근성/큰 글꼴/다양한 기기, 권리·정정·철회·stale·quota·레이스·채널 권한 테스트.
- 디자인 등록은 코드 개발, 외부 수집·전송 실증, R01 완료 또는 배포 승인이 아님.
