# Windows Git commit guide
아래는 PowerShell 예시. 개인 Astro-Events-JP clone에만 적용. 실제 clone 경로는 직접 확인하며 기존 E:/D: 모두 가능.
ZIP은 압축 풀면 최상위에 design/ 폴더가 나타난다. 루트에 또 다른 프로젝트 폴더를 만들지 않는다. 기존 design/ 폴더가 있으면 내용 비교 후 덮어쓰기 승인 전 중단.

## 1. Inspect and branch
```powershell
Set-Location "D:\Astro-Events-JP\repo"  # 실제 clone 경로로 바꾸기
git remote -v
git status --short
git fetch origin
git switch main
git pull --ff-only
git switch -c design/hoshizora-hiroba-v1
```
원격이 Raccoon26/Astro-Events-JP인지 확인. worktree가 더럽거나 명령 실패 시 중단. 기존 변경을 stash/reset하지 않는다.

## 2. Extract outside repository
```powershell
$zip = "$env:USERPROFILE\Downloads\Hoshizora-Hiroba-Design-v1.0.zip"
$unpack = Join-Path $env:TEMP ("hoshizora-design-" + [guid]::NewGuid().ToString())
Expand-Archive -LiteralPath $zip -DestinationPath $unpack
if (Test-Path .\design) { throw "Existing design folder: compare before copying." }
Copy-Item -LiteralPath (Join-Path $unpack "design") -Destination .\design -Recurse
```
파일을 확인한 후 디자인만 stage한다. ZIP 파일 자체, 이미지 원본 외 다른 임시 파일, .env, node_modules 등 커밋 금지.

## 3. Commit and review
```powershell
git add -- design/
git diff --cached --stat
git diff --cached --name-only
git diff --cached --check
git status --short
git commit -m "docs(design): add Hoshizora Hiroba UI design v1"
git push -u origin design/hoshizora-hiroba-v1
```
stage 목록이 design/ 밖까지 포함하면 커밋하지 않는다.
GitHub에서 design/hoshizora-hiroba-v1 → main PR 생성. 기존 필수 CI/보호 정책을 적용하고 리뷰 후 승인된 방식으로 병합. repo의 main CI가 자동 배포를 포함할 수 있으므로 워크플로와 기존 운영 플래그 확인 전 병합하지 말 것. 이번 작업으로 실수집/알림/광고/외부 발송/DB 변경이 활성화되지 않아야 한다.

## 4. Codex
병합 완료 또는 검토할 branch를 지정하여 design/CODEX_PROMPT.md 내용을 붙여넣는다. 현재 main과 디자인 커밋 해시를 Codex가 확인하도록 한다.
