# DEV-R10D 로컬 편집 및 알림 검증

`dev/dev-r10d`는 DEV-R10C 계측 변경과 분리되어 있다. 공통 Cloudflare 계정은 `1514f5aa90cda572796a699965567bee`로 고정한다. 기존 47개 도도부현 행사·VTuber 등 정보원 114개와 과학 콘텐츠 후보 15개의 ID, 등록 상태, 수집 범위, 승인 경계를 그대로 사용한다.

합성 APOD fixture에서 공식 기사·이미지 페이지, 대표 이미지 직접 URL과 고해상도 원본 URL을 수집 후보에 각각 기록한다. NASA 이미지 라이브러리 응답에서 원본 해상도 URL을 확인할 수 없는 경우 원본 URL은 비워 둔다. 수집 어댑터 단계에서 이미지 이용 권리를 부여하지 않는다. 편집 단계는 현재 판본의 채널별 권리와 크레디트를 확인하고 허용된 URL만 표시한다. Telegram에서 링크만 허용된 이미지는 공식 페이지를 안내할 수 있다.

기존 일본어 편집과 최대 280 가중 문자 검증을 사용한다. Telegram 단일 항목에 같은 판본·용도의 별도 승인된 X 초안이 있으면 수동 게시 문장과 복사 버튼을 제공한다. 버튼 한도를 넘는 문장은 길이가 허용되는 범위에서 본문에 표시한다. 요약과 X 문장 사이에 승인 변경이 생기는 경우 기존 Outbox의 본문 지문과 발송 전 검증으로 오래된 문장을 막는다. 행사 변경·취소 및 정정·철회는 기존 행사와 과학 콘텐츠 Outbox 회귀 시험으로 확인한다.

Outbox의 `recoverExpired()`는 기존 상태·만료 인덱스에서 최대 두 개의 만료된 임대를 찾아 복구한다. 발송 개시 기록이 없는 건은 대기 상태로 돌리고, 시작된 건은 `uncertain`에 남긴다. 복구 호출에서는 제공자 요청이 발생하지 않는다. 기존 발송 직전의 동의·출처·판본 검증은 다음 발송에도 적용한다.

```powershell
. .\scripts\environment.ps1
npm run seed:validate
npx --no-install vitest run tests/science-adapters.test.ts tests/dev-r07-editorial.test.ts
npm run check
```

실제 공식 출처의 Profile B 전송 보안 승인, 원격 수집, 이미지 이용 권리 조사, Telegram 발송, Production 활성화는 별도 범위다.

[첫 공식 출처의 최소 승인 범위와 브랜치 통합 계획](first-source-and-integration.md)
