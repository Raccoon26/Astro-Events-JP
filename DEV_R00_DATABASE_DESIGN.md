# 논리 데이터 모델과 수명

설계 명칭은 후보명이다. DDL은 이 PR에 포함되지 않는다. 기존 DB 0001–0012와 Foundation의 server/*.sql을 비교했다. 특히 sources, events, event_images, generated_posts, posted_fingerprints, notification_deliveries, publication_records, ops_jobs, ops_checkpoints 및 weekend_editions가 이미 있다. 동일 책임의 신규 테이블을 단순 복제하지 않는다. Foundation의 members/posts/comments와 서버 미디어 키는 소비 앱 전용 D1/R2에 둔다. 서로 다른 DB에 물리 FK를 가정하지 않는다.

| 영역             | 관계·제약 / 인덱스                                                                                                                 | 상태·보존                                                                                                           |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 원천·승인        | 기존 sources → source_policy_reviews/source_approvals. 새 분야는 source+lane+origin/path+목적+버전의 정책. due/owner 인덱스        | review→승인→만료/철회, 원천·시설 영구 보존. 실제 정책 판정 시각 보존                                                |
| 행사             | existing event_candidates→verification_decisions→events, event_tracking_revisions와 stable ID. 현재 revision만 읽기                | 47현 및 VTuber 계약 유지. 미래/미해결 보호, 종료 상세 최소 90일                                                     |
| 과학 콘텐츠      | (source, external_key) unique, 1:N immutable revision. (분야,status,published_at,id) 키셋. 원본 URL과 digest, 언어 보존            | discovered→review→verified→superseded/withdrawn. 임시 원문은 저장 권리와 최소 TTL에 따라 제거                       |
| 천체             | 내부 ID, catalog+identifier+catalog_version unique, alias→object 다대다, normalized_alias 인덱스                                   | 이명 교정 이력 보존. 모호하면 사람 선택. 카탈로그 설명·이미지 권리는 별도                                           |
| 논문             | arXiv vN·DOI·journal_ref와 논리 work 관계. (authority,external_id,version) unique. 동일 저자의 다른 논문 분리                      | preprint·accepted·published·corrected·withdrawn 및 출처, peer review 상태 별도                                      |
| 주장·증거        | content_revision↔claim↔evidence. 술어·값·원 단위·오차·기준계·측정 방법·근거 위치·checkedAt·ruleVersion. (claim,status)             | confirmed/unknown/ambiguous/conflicting. 출처가 다른 수치 병존, 검증 만료 시 전달 차단                              |
| 공식 미디어      | origin_asset_id+asset_revision, original URL·thumbnail·해상도·대상·촬영기관/장비/시각·종류·credit. revision↔asset M:N              | 링크 우선, null 허용. 재배포 거절/철회 시 파생본 회수, 최신 읽기에서 제외                                           |
| 권리             | asset 또는 텍스트 revision별 grant(행위, 채널, 광고맥락, 권리자, 근거 URL·버전·유효기간, attribution). 대상+채널+만료 인덱스       | unknown→permitted/prohibited→expired/revoked. 권리 증거와 경정 이력 보관                                            |
| 정정·철회        | 이전/새 revision 및 관계, 관련 claim/asset·발행물 인덱스. expected_revision CAS                                                    | 보류→검토→정정/철회, 과거 공개본에는 정정 링크. 반영 영수증 보존                                                    |
| Telegram         | 기존 계약 활용, 신규 콘텐츠용 envelope로 domain/key/revision/수신자/채널/목적/부분 unique, (status,next_attempt)                   | pending→sending→sent/uncertain/failed. uncertain·보류는 정리 금지. 수집 성공과 분리                                 |
| 수동 X           | 기존 generated_posts는 event FK 유지. content_draft + publication ref로 연결, (domain,id,revision,kind,templateVersion) unique     | draft→ready→manual_posted/held/recheck, 정정 별도 목적. 수동 게시 지문 최소 2년                                     |
| 회원             | 전용 D1의 members·session·동의·프로필. 민감 ID와 공개 별명 분리, 회원별 unique                                                     | 등록→활성→정지/탈퇴, 최근 재인증·세션 폐기. 삭제 영수증만 최소 보존                                                 |
| 게시물·사진·댓글 | 회원→post→photo/ref, comment.parent 동일 글 제약. (board,visibility,created,id), (post,parent,id). 사진 게시 시 검역 통과 1장 필수 | draft/quarantine→visible→hidden/deleted. 댓글·답글·차단·신고에 같은 접근 검사. 사용자 콘텐츠는 행사 TTL로 삭제 금지 |
| 신고·운영 조치   | reporter/target/version·reason·담당자·결정, 역할별 접근. (state,priority,created)                                                  | 접수→심사→조치/기각→이의. 운영자 열람 감사, 분쟁 자료 목적 제한                                                     |
| 광고·공지        | campaign·노출 위치·기간·지역/분야·priority, 일별 집계 unique. pinned announcement 별도                                             | 초안→승인→예약→노출→종료/철회, 기본 OFF. 개인 클릭 이력 대신 집계·짧은 중복 억제                                    |

공급→앱은 versioned DTO와 content_id/revision/digest를 전달한다. 인수 로그의 unique 키와 예상 이전 revision을 한 트랜잭션에서 대조한다. 타 DB 장애는 checkpoint로 재개하며 공개 직전 withdrawal watermark와 권리를 다시 읽는다. 판본이 역행하는 인수는 거절한다. 논문 철회 중 동시 읽기, 매체만 금지되는 경우, 회원 탈퇴 중 upload 완료, 만료된 작업자 쓰기, snapshot 복원 직후 삭제 표식 재적용을 격리 시험한다.

운영 로그 30일, 행사 지문 2년, 종료 상세 90일의 기존 최소 정책과 Source/Facility 영구 보존은 유지한다. 자동 수집 임시 본문은 허용 시에만 보관하고 예시 상한 7일, 과학 사실·citation·정정 이력은 출처 허용 범위에서 장기 유지한다. UGC는 이용자 삭제/탈퇴·신고 판정·고지된 정책에 따른다. 공개 철회 즉시 차단, 캐시 무효화, 원본/파생 삭제와 백업 만료를 별도 영수증으로 확인한다. 법적 보류·미해결 신고는 접근 제한 후 담당자가 심사한다. 실제 보존 기간은 약관·권리 승인 후 확정한다.

다음 구현은 먼저 0004→0012 차이와 기존 FK를 격리 DB에서 시험하고, 신규 DB/namespace와 additive schema를 별도 PR로 검토한다. 예상 행 수·인덱스 쓰기·복원 소요와 Time Travel 가능 기간을 확인한다. schema_version 미일치 시 새 기능만 중단한다. 원격 migration, 실제 사용자 삭제, 기존 E 백업 변경에는 개별 승인이 필요하다.
