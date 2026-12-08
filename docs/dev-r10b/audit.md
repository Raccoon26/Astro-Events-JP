# DEV-R10B 요구사항 추적

기존 [R01–R32](../../REQUIREMENTS.md)와 [R00 확장 추적](../../DEV_R00_REQUIREMENTS_TRACEABILITY.md), [R10A 통합검증](../dev-r10a/audit.md)을 계승한다. 이 변경의 범위는 격리 예약 판정, 로컬 런타임 판정, 정책과 원격 시험 계획이다.

| 범위 | 근거 | 운영 판정 |
| --- | --- | --- |
| 요청 1–4, 19–20 | 기존 E 체크아웃, PR #51의 HEAD/quality/strict 및 조건부 squash, 클라우드의 단독 범위. [개요](README.md) | R10B는 Draft. 별도 실증, 출처·발송·광고·운영 자원은 차단 |
| 5–7, 10–11, 17; R22, R30 | 공식 Free/공유 상한, UTC 경계, 지속 중지·관측 부재·제한된 재개·동시 native D1 검증. [Free](free.md) · [격리 runner 테스트](../../tests/unattended-runner.test.mjs) | 장부와 보호 여유 불변. 실제 계정 하드 한도 도달/Queue 전달은 미실증, Queue/Workflow 미채택 |
| 8–9, 13; R04–06, R23 | 기존 pinned Node와 Worker 네이티브 peer 메타데이터 비교. [전송](transport.md) · [정보원 목록](sources.md) | 피어·SNI·원격 CPU 미실증으로 actual transport 차단 |
| 12, 16; R13–20 | 기존 편집, 목적별 Outbox/부분 실패/uncertain, 앱 광고 계약을 회귀 검사 대상으로 유지. [알림 설계](../../NOTIFICATION_DESIGN.md) · [광고 정책](../dev-r10a/advertising.md) | 원격 발송·광고 OFF. 원격 source를 승인하거나 접근하지 않음 |
| 14–15, 21; R21–23 | 0엔, 승인 순서, 실행·요청·로그·정리 계획. [제한 실증 초안](controlled-test.md) | 승인 신청의 선행 조건이 충족되지 않음 |
| 18; 기존 요구사항 | 기존 검사 및 플랫폼 CI, 디자인·migration SHA와 개발 경로는 E 보고서에 기록 | DEV-R10C는 별도 승인 |
