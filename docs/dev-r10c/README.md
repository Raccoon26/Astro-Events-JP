# DEV-R10C 격리 성능과 staging 준비

기준 main은 `1d7276dd8896620200e740a3b5af67a0bbfa4597`이다. [BR6 실증](../dev-r10br6/README.md)의 PC 완전 종료 및 합성 HTTPS·서명·검역 결과를 보존한다. 표본 한 건에서 robots·DNS의 공식 CPU는 9.676ms, 별도 시작 CPU는 7.377ms였다. R10C 합성 시험의 범위는 승인됐고 공식 CPU와 장기 P99는 미측정이다. [실행 전 조건](campaign-runbook.md)

## 로컬 변경

- 지정 DoH JSON을 8KiB 이내의 UTF-8로 한 번 디코딩한다. 두 질의가 디코더를 공유하며 일반 문서의 charset·HTML·XML 추정을 거치지 않는다. HTTPS 본문에는 기존 문서 디코딩 정책이 적용된다. MIME, 인코딩, 응답 바이트, DNS 이름 및 질의 종류가 잘못되면 차단한다. [Cloudflare DoH JSON](https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/) · [RFC 8259 §8.1](https://www.rfc-editor.org/rfc/rfc8259#section-8.1)
- robots의 URL 정규화를 한 번으로 줄이고, 기존 에이전트 우선순위와 동률 시 Allow 규칙을 단일 순회로 계산한다. 정확한 fixture 본문 확인과 실제 robots 판정이 모두 필요하다.
- Queue 선점 UPDATE는 대상 PK를 두 번 조회하던 조건을 상관 승인 조건으로 통합한다. 모드, 승인 시각, 슬롯, generation, phase, 중단 여부, 기한이 맞는 경우에만 선점한다. DNS 전 승인 확인과 HTTPS 직전 D1 요청 예약은 별개로 유지한다. 발신이 불확실해진 같은 슬롯은 재생성하지 않으며 기존 다음 슬롯 복구 계약을 따른다.
- Profile A는 승인 IPv4·소켓 피어·호스트 인증서/SNI 검사를 유지한다. Profile B는 고정 합성 호스트의 robots 및 RSS 두 경로만 사용한다. DNS 사전 확인과 실제 TCP 연결 피어의 결속은 입증되지 않았다. `fetch()`에는 피어 입증 인터페이스가 없고 TCP `remoteAddress`는 없을 수 있다. `resolveOverride`는 적용 범위가 제한된다. 실제 공식 출처와 일반 Workers 수집은 기존 승인 및 fail-closed 상태를 유지한다. [TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/) · [Request API](https://developers.cloudflare.com/workers/runtime-apis/request/)

## Staging 스키마

2026-12-10 JST 읽기 전용 확인에서 양쪽 원격 D1은 0004, Health는 200, 수집 및 알림은 false였다. 로컬 R10C에서는 운영 DB와 별개인 Miniflare에 0001–0004를 적용한 뒤 합성 source·시설·행사·uncertain Outbox를 삽입했다. DDL과 실패하는 DML을 같은 D1 batch에 넣어 rollback을 검증하고 0005–0012를 순서대로 적용했다. 기존 조회와 공개·전송 미승인 상태를 다시 확인하고 quick check 및 외래 키 검사를 통과했다.

| 적용 구간 | 목적                                  | 검증 경계                                                              |
| --------- | ------------------------------------- | ---------------------------------------------------------------------- |
| 0005–0007 | 검증·포스트 증거 컬럼과 조회 인덱스   | 기존 행사 및 시설 조회 유지, 신규 검증 상태 기본값 및 참조 무결성 확인 |
| 0008–0009 | Outbox·lease 및 이벤트 판본·중복 대응 | 기존 uncertain 유지, 원격 발송 잠금, 근거와 멱등성 유지                |
| 0010–0011 | 전국·주말·자동화·감사/보호 원장       | 인덱스 비용을 별도 검증하고 기존 이벤트·알림 이력과 연계               |
| 0012      | 합성 실행용 격리 원장                 | DDL만 적용했을 때 격리 권한이 생기지 않음                              |

회원·커뮤니티·사진, 과학 콘텐츠, 광고·공지, 보호 원장 및 복구는 기존 `app/r06-local`, `app/r08-local`, `app/r09-local` 격리 테스트 또는 계약에서 검증한다. 운영 D1 0012에 자동으로 설치되는 서비스는 없다. 별도 마이그레이션 PR은 의존 순서, snapshot 시점, 기존/신규 조회 및 rollback 쿼리, 데이터 규모를 명시해야 한다. 원격 승인 전에는 스키마를 바꾸지 않는다. 승인 후에는 isolate 재현, 승인된 snapshot 또는 Time Travel 시점 확보, 수집·전달 차단, 단계별 migration·행수·FK·기존 읽기 비교, 실패 시 Worker 롤백과 승인된 DB 복구 순서로 진행한다. 코드 롤백과 D1 복구는 각각 확인한다. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)

운영 위험, 계정 사용량 및 실행 조건은 [측정·승인 계획](remote-test-plan.md)에 기록했다. 기존 [요구사항 추적](../../requirements-coverage.json), [통합·권한](../dev-r09r2/README.md), [Free 정책](../dev-r10b/free.md)과 기존 배포 규칙을 유지한다.

## 성능 비교

모듈과 고정 입력은 BR6 최종 빌드 및 R10C 후보를 사용했다. 같은 Windows Node 프로세스에서 실행 순서를 교대로 바꿔 각 7배치의 프로세스 CPU 중앙값을 비교했다. DNS는 네트워크 대신 동일 응답 fixture를 전달했다. 단순 robots는 지정 합성 경로 규칙, 복합 robots는 선택 그룹의 규칙 400개를 사용했다.

| 로컬 측정                             |     BR6 |    R10C |
| ------------------------------------- | ------: | ------: |
| DNS A/AAAA 1,000쌍 CPU                |    63ms |    62ms |
| robots 단순 입력 20,000건 CPU         |   141ms |    78ms |
| robots 규칙 400개, 500건 CPU          | 1,281ms |   188ms |
| 최초 정적 모듈 크기                   | 12,456B | 12,600B |
| 로컬 SQLite Queue 선점의 단계 PK 조회 |       2 |       1 |

DNS CPU의 1ms 차이는 프로세스 타이머 해상도와 변동을 고려하면 개선으로 확정하기 어렵다. 새 Workerd 런타임과 같은 런타임의 다음 호출로 BR6/R10C 각 3회씩 비교했다. 첫 슬롯 벽시계 중앙값은 3,243→3,270ms였고 다음 슬롯은 3,242→3,214ms였다. 각 실행은 고정된 DNS 네 건과 HTTPS 두 건을 거쳐 서명·격리를 완료했다. 슬롯별 승인 지문과 동일 입력의 캡처 ID 일치를 확인했다. 두 벽시계 비교에는 고정된 Queue 단계 지연이 포함된다. 실제 isolate cold/warm 분류 및 공급자 CPU는 [원격 시험 계획](remote-test-plan.md)에서 별도로 검증한다.

## API와 Flutter 검증

통합 시험은 합성 행사·천문 데이터, 커뮤니티·사진, 관리자·WebAuthn, 광고·공지, 일본어 편집·내부 Outbox, 재시작 및 보호 원장 검증을 재사용한다. R04 fixture, R06 Auth Emulator, R07 합성 전달과 수동 게시 기록, Flutter 61개·별도 루프백 1개·로컬 위젯 시계 시험, Chrome 관리자 흐름과 Android preview debug 빌드를 실행했다. iOS 및 실제 기기·공급자 인증은 이번 Windows 환경에서 재측정하지 않았다.

| 공개 읽기 합성 부하 | 요청 | 200/304 | 503 | 로컬 P99 |
| ------------------- | ---: | ------: | --: | -------: |
| 100 MAU 모델        |   96 |      96 |   0 |    224ms |
| 5,000 MAU 모델      |  384 |     157 | 227 |  1,230ms |
| 10,000 MAU 모델     |  768 |     157 | 611 |  1,735ms |

기존 격리 카탈로그의 160회 예산에서 각 시나리오의 준비 호출 3회가 소비됐다. 이후 503은 운영 수용량을 입증하는 결과로 사용하지 않는다. 로컬 6,000행 커뮤니티 SQL 계측에서는 기존 비교 기준에 비해 희소 saved 목록 읽기가 483→245행으로 유지됐다. R10C는 이 커뮤니티 쿼리를 수정하지 않았다. 전체 API별 Cloudflare CPU, isolate 메모리, 원격 D1·요청 원가와 실제 사용자의 성능은 미측정이다.
