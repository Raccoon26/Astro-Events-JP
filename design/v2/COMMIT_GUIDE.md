# Git 등록 절차 (Codex 수행)
1. E:\Astro-Events-JP\repo에서 현재 main/remote, 작업 트리, AGENTS.md, R00 설계, CI/보호 규칙 검증. 기준 main d2609aae140974bbf9b34dc482efe02bfaa8f304 이후 변경이 있으면 충돌·범위 감사 후 진행. 다른 작업을 덮지 않는다.
2. ZIP은 프로젝트 E 드라이브 내부 별도 임시 경로에 보관/안전하게 해제(절대 경로·상위 traversal·symlink 차단). ZIP 내부 root가 design/v2/인지 확인. SHA256SUMS.txt 전수 확인.
3. git switch -c design/hoshizora-hiroba-v2 (기존 브랜치 충돌 시 이름 변경). design/v2/만 복사. 기존 design/ 원본·설정, 코드, 마이그레이션 변경 금지. SHA 검증. 포맷 규칙 충돌 시 기존 v1 전례와 보호 기준을 검토하고 최소한의 v2 범위 포맷 예외만 별도 설명; 원본 바이트 변경 금지.
4. 기존 quality (npm run check, 테스트 850개 이상, 의존성 감사, secret 검사) 실행. 디자인 JSON/HTML 경로·이미지·hash 확인. 이전 v1 파일 전수 및 migration hash 동일 검증.
5. git add -- design/v2; git diff --cached --stat / --name-only / --check; 디자인 이외 변경이 있으면 중단. git commit -m "docs(design): add Hoshizora Hiroba v2.0 reference package"; git push -u origin design/hoshizora-hiroba-v2.
6. main 대상 PR 생성, 변경 규모/검증/의존성/제한 사항 기록. 필수 CI와 branch protection을 준수. 실수집·알림·운영 변경은 금지. 보호 조건 및 사용자 병합 승인 확인 후에만 squash merge. 사전 승인된 staging 자동 배포만 허용, production 불변 확인.
7. 병합 후 main sync 및 CI, health, 수집/알림 OFF와 production 배포 불변 검증. R01 구현은 별도 승인.
