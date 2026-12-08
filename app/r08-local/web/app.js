import {
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';

const menus = {
  dashboard: ['ダッシュボード', '運用状況と対応が必要な項目を確認'],
  sources: ['情報源管理', '出典候補、許可条件、収集チェックポイント'],
  content: ['コンテンツ管理', '12分野の資料、公開予定と有効な版'],
  'science-review': ['科学的検証', '主張、観測値、単位、不確かさと根拠資料'],
  rights: ['著作権管理', 'アプリ、広告付きアプリ、Telegram、X の利用条件'],
  corrections: ['訂正・撤回', '現行版と修正・撤回の履歴'],
  'object-lookup': ['天体検索', '天体名、別名、Messier・NGC・IC 番号'],
  community: ['コミュニティ管理', '会員名と利用状態'],
  moderation: ['通報・異議申し立て管理', '通報対象、対応、復旧と異議申し立て'],
  telegram: ['Telegram管理', '配信予定、A/B キュー、再試行と受信確認'],
  'x-drafts': ['X投稿管理', '日本語下書き、スレッドと手動投稿の記録'],
  ads: ['広告管理', '上部の直接広告と下部のバナーを最大1枠ずつ管理'],
  announcements: ['お知らせ管理', '運営のお知らせ、掲載期間と優先順位'],
  budget: ['コスト・使用量', '共有アカウントの予約済み使用量と保護上限'],
  staff: ['管理者権限', 'スタッフの役割、招待とアクセスの取り消し'],
  audit: ['監査ログ', 'スタッフの操作履歴'],
  emergency: ['緊急停止', '機能単位の停止理由、適用時刻と復旧条件'],
};
const labels = {
  id: 'ID',
  name: '名称',
  title: 'タイトル',
  status: '状態',
  state: '状態',
  count: '件数',
  lane: '対象',
  kind: '種類・分野',
  revision: '版',
  epoch: '公開世代',
  reason: '理由',
  target: '対象',
  role: '役割',
  active: '有効',
  actor: '担当者',
  requester: '申請者',
  at: '日時',
  created: '作成日時',
  starts: '開始',
  ends: '終了',
  expires: '有効期限',
  priority: '優先度',
  importance: '重要度',
  pinned: '固定',
  collection: '収集',
  url: 'URL',
  part: 'コピー',
  attempts: '試行',
  cadence: '頻度',
  period: '対象期間',
  next_attempt: '再試行日時',
  purpose: '用途',
  event: '操作',
  outcome: '審査結果',
  recovery: '復旧条件',
  stopped: '停止',
  source: '根拠区分',
  account: 'アカウント使用量',
  reserved: '予約量',
  remaining: '残り',
  limit: '上限',
  monthlyEstimate: '月間推定',
  impressions: '表示',
  clicks: 'クリック',
  ctr: 'CTR (%)',
  campaign: 'キャンペーン',
  valid_until: '有効期限',
  prefecture: '都道府県コード',
  primary_source: '主な情報源',
  published: '公開日',
  change: '変更内容',
  forecastCostYen: '今月の予測費用（円）',
  billedCostYen: '今月の請求額（円）',
  forecastAdYen: '広告収益の予測（円）',
  finalizedAdYen: '確定した広告収益（円）',
  paidAdYen: '入金済み広告収益（円）',
  cashNetYen: '今月の入金・請求差額（円）',
  coveragePercent: '費用充当率（%）',
  nextMonthCostYen: '翌月の予測費用（円）',
  storageGrowthBytes: '保存容量の増加（バイト）',
  plan: '料金プラン',
  provenance: '数値の出所',
  planChangeRequiresApproval: '料金プラン変更は承認が必要',
};
const values = {
  manual: '手入力',
  unavailable: '確認できません',
  free: '無料',
  paid: '有料',
  all: '全機能（共通停止）',
  system: 'システム管理者',
  source: '情報源審査',
  science: '科学検証',
  editor: 'コンテンツ編集',
  rights: '著作権審査',
  community: 'コミュニティ運営',
  promotion: '広告・お知らせ',
  synthetic: '合成',
  measured: '実測',
  estimated: '推定',
  unknown: '確認不可',
  ok: '余裕あり',
  warning: '上限接近',
  blocked: '上限到達',
  draft: '下書き',
  scheduled: '掲載予定',
  paused: '一時停止',
  ended: '終了',
  pending: '保留',
  visible: '公開中',
  withdrawn: '撤回',
  'rights-held': '権利保留',
  open: '未処理',
  resolved: '対応済み',
  suspended: '利用制限',
  deleted: '削除',
  hidden: '非表示',
  uncertain: '受信未確定',
  sent: '受信済み',
  failed: '失敗',
  held: '保留',
  copy: 'A',
  management: 'B',
  immediate: '即時',
  daily: '日次',
  weekly: '週次',
  applied: '適用済み',
  disabled: '停止',
  'event-collection': 'イベント収集',
  'science-collection': '天文コンテンツ収集',
  publication: '新規コンテンツ公開',
  telegram: 'Telegram 配信',
  signup: '新規会員登録',
  'community-write': 'コミュニティ書き込み',
  'photo-upload': '写真アップロード',
  ads: '広告表示',
  important: '重要',
  maintenance: 'メンテナンス',
  incident: '障害',
  feature: '新機能',
  terms: '利用規約変更',
  event: 'イベント',
  direct: '直接広告',
  house: '自社アプリ',
  banner: '一般バナー',
  workerRequests: 'Workers リクエスト/日',
  workerCpuMs: 'Workers CPU (ms)',
  d1Reads: 'D1 読み取り行/日',
  d1Writes: 'D1 書き込み行/日',
  d1Bytes: 'D1 保存 (B)',
  r2Bytes: 'R2 保存 (B)',
  r2A: 'R2 Class A/月',
  r2B: 'R2 Class B/月',
  spell: '照合',
  news: '天文ニュース',
  research: '研究・論文',
  'official-photo': '公式天体写真',
  'celestial-object': '天体図鑑',
  fact: '天文知識',
  history: '天文と宇宙開発史',
  mission: '宇宙開発・探査',
  phenomenon: '天文現象',
  'space-weather': '宇宙天気',
  'observing-guide': '観測ガイド',
  'seasonal-target': '季節の星空',
  equipment: '観測機材',
  'personal-photo': '自身で撮影した写真',
  approve: '承認',
  record: '手動投稿を記録',
  edit: '編集部の注記を追加',
  revoke: '撤回',
  compare: '根拠の照合',
  publish: '公開承認',
  withdrawal: '撤回',
  'rights-review': '権利審査',
  'rights-hold': '権利保留',
  'request-delete': '削除を申請',
  restore: '復旧',
  'request-resume': '再開を申請',
  resume: '再開を承認',
  stop: '停止',
};
const descriptions = {
  staff_sign_in: 'パスキーでログインしてください。',
  recent_passkey_required: '続行するには追加認証が必要です。',
  passkey_failed: 'パスキーを確認できませんでした。',
  challenge_expired: '認証が期限切れです。もう一度お試しください。',
  enrollment_required: '登録コードを確認してください。',
  independent_approval_required: '別の担当者による承認が必要です。',
  isolated_unavailable: '隔離データを取得できませんでした。',
  staff_forbidden: 'この操作の権限がありません。',
  rights_review_required: '先に別の著作権担当者の審査を受けてください。',
  draft_not_current: '現在の版と権利を確認してください。',
};
const $ = (selector) => document.querySelector(selector);
const screen = $('#screen');
let session = null,
  routeToken = 0;
const apiRoot = '/v1/admin/';
const dates = new Intl.DateTimeFormat('ja-JP', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Tokyo',
});

function element(tag, content, className) {
  const item = document.createElement(tag);
  if (content != null) item.textContent = content;
  if (className) item.className = className;
  return item;
}

function notify(message) {
  $('#status').hidden = !message;
  $('#status').textContent = message ?? '';
}

function describe(key, value) {
  if (value == null) return '—';
  if (typeof value === 'boolean') return value ? 'はい' : 'いいえ';
  if (typeof value === 'number') {
    if (
      [
        'at',
        'created',
        'starts',
        'ends',
        'expires',
        'next_attempt',
        'posted_at',
        'due',
        'changed',
      ].includes(key) &&
      value > 1e12
    )
      return dates.format(value) + ' JST';
    return value.toLocaleString('ja-JP');
  }
  if (Array.isArray(value))
    return value.every((item) => typeof item !== 'object')
      ? value.map((item) => describe('', item)).join('、')
      : JSON.stringify(value, null, 2);
  return typeof value === 'object'
    ? JSON.stringify(value, null, 2)
    : Object.hasOwn(values, value)
      ? values[value]
      : value;
}

async function api(path, input) {
  const response = await fetch(apiRoot + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...(input === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(input),
        }),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('auth/')) {
      session = null;
      render();
    }
    throw Error(
      descriptions[data.error?.code] ??
        data.error?.code ??
        data.reason ??
        '操作に失敗しました。',
    );
  }
  return data;
}

async function run(operation) {
  notify(null);
  try {
    await operation();
  } catch (error) {
    notify(
      error?.name === 'NotAllowedError'
        ? 'パスキー操作が取り消されました。'
        : error.message,
    );
  }
}

function button(label, operation, primary = false) {
  const control = element('button', label, primary ? 'primary' : '');
  control.type = 'button';
  control.addEventListener('click', () =>
    run(async () => {
      control.disabled = true;
      try {
        await operation();
      } finally {
        control.disabled = false;
      }
    }),
  );
  return control;
}

function panel(title, ...children) {
  const section = element('section');
  section.append(element('h2', title), ...children.filter(Boolean));
  return section;
}

function details(data) {
  const list = element('dl');
  for (const [key, value] of Object.entries(data ?? {})) {
    list.append(
      element('dt', labels[key] ?? key),
      element('dd', describe(key, value)),
    );
  }
  return list;
}

function table(items, keys, select) {
  if (!items?.length)
    return element('p', '該当するデータはありません。', 'muted');
  const wrap = element('div', null, 'table-wrap'),
    result = element('table');
  const head = result.createTHead().insertRow();
  for (const key of keys) head.append(element('th', labels[key] ?? key));
  if (select) head.append(element('th', '操作'));
  const body = result.createTBody();
  for (const item of items) {
    const row = body.insertRow();
    for (const key of keys)
      row.insertCell().textContent = describe(key, item[key]);
    if (select) row.insertCell().append(button('詳細', () => select(item)));
  }
  wrap.append(result);
  return wrap;
}

function form(fields, label, action, preview) {
  const result = element('form');
  for (const [name, caption, type = 'text', initial = '', options] of fields) {
    const field = element('label', caption, type === 'textarea' ? 'wide' : '');
    const control = element(
      type === 'select' || type === 'textarea' ? type : 'input',
    );
    control.name = name;
    if (type === 'select') {
      for (const [key, value] of options) {
        const option = element('option', value);
        option.value = key;
        control.append(option);
      }
    } else if (type !== 'textarea') control.type = type;
    if (type === 'checkbox') control.checked = Boolean(initial);
    else control.value = initial;
    if (type === 'password') control.autocomplete = 'off';
    field.append(control);
    result.append(field);
  }
  function read() {
    return Object.fromEntries(
      Array.from(result.elements)
        .filter((control) => control.name)
        .map((control) => [
          control.name,
          control.type === 'checkbox'
            ? control.checked
            : control.type === 'number'
              ? Number(control.value)
              : control.value,
        ]),
    );
  }
  const controls = element('div', null, 'form-actions');
  const submit = element('button', label, 'primary');
  submit.type = 'submit';
  controls.append(submit);
  if (preview) controls.append(button('プレビュー', () => preview(read())));
  result.append(controls);
  result.addEventListener('submit', (event) => {
    event.preventDefault();
    void run(async () => {
      submit.disabled = true;
      try {
        await action(read());
      } finally {
        submit.disabled = false;
      }
    });
  });
  return result;
}

const options = (...keys) => keys.map((key) => [key, describe('', key)]);
const actionField = (...keys) => [
  'action',
  '操作',
  'select',
  keys[0],
  options(...keys),
];
const reason = ['reason', '理由'];
const rev = (item) => ['revision', '版', 'number', item.revision];

function current() {
  const candidate = location.pathname.split('/').at(-1);
  return session?.areas.includes(candidate) ? candidate : 'dashboard';
}

function go(key) {
  history.pushState(null, '', '/admin/' + key);
  render();
}

async function login(reauth = false) {
  const { id, options: challenge } = await api(
    'auth/' + (reauth ? 'reauth-start' : 'login-start'),
    {},
  );
  const response = await startAuthentication({ optionsJSON: challenge });
  await api('auth/login-finish', { id, response });
  session = await api('session');
  render();
  if (reauth) notify('追加認証が完了しました。');
}

function signIn() {
  const card = panel(
    'スタッフ用パスキー',
    element('p', '登録済みのパスキーでログインしてください。'),
    button('パスキーでログイン', () => login(), true),
  );
  const registration = panel(
    '初回登録',
    element(
      'p',
      'この隔離環境で発行された登録コードまたは招待コードを入力してください。',
    ),
    form(
      [['code', '登録コード', 'password']],
      'パスキーを登録',
      async ({ code }) => {
        const { id, options: challenge } = await api('auth/enroll-start', {
          code,
        });
        const response = await startRegistration({ optionsJSON: challenge });
        await api('auth/enroll-finish', { id, response });
        registration.querySelector('form').reset();
        notify('登録しました。続けてログインしてください。');
      },
    ),
  );
  card.classList.add('auth');
  registration.classList.add('auth');
  screen.replaceChildren(card, registration);
}

function frame(key) {
  $('#title').textContent = session ? menus[key][0] : '管理コンソール';
  $('#subtitle').textContent = session
    ? menus[key][1]
    : 'スタッフ専用・合成データ';
  const nav = $('#navigation'),
    identity = $('#identity');
  nav.replaceChildren();
  identity.replaceChildren();
  if (!session) return;
  for (const area of session.areas) {
    const link = element('a', menus[area][0]);
    link.href = '/admin/' + area;
    if (area === key) link.setAttribute('aria-current', 'page');
    link.addEventListener('click', (event) => {
      event.preventDefault();
      go(area);
    });
    nav.append(link);
  }
  identity.append(
    element('p', session.name + ' · ' + describe('', session.role)),
    button('追加認証', () => login(true)),
    button('ログアウト', async () => {
      await api('auth/logout', {});
      session = null;
      render();
    }),
  );
}

function searchForm(caption, query, initial = '') {
  return form([['q', caption, 'search', initial]], '検索', ({ q }) => query(q));
}
const search = (key, filters) => api(key + '?' + new URLSearchParams(filters));

async function write(key, body) {
  const data = await api(key, body);
  await render();
  notify(
    data.pending || data.approval
      ? '独立承認待ちです。'
      : '隔離環境に保存しました。',
  );
  return data;
}

function dashboard(data) {
  const cards = element('div', null, 'cards');
  for (const item of data.items) {
    const card = element('div', null, 'card');
    card.append(
      element('span', item.name, 'muted'),
      element('strong', describe('', item.count)),
      element('small', item.status, 'muted'),
    );
    cards.append(card);
  }
  const columns = element('div', null, 'columns');
  columns.append(
    panel(
      '分野別の公開・審査状況',
      table(data.astronomy, ['kind', 'state', 'count']),
    ),
    panel(
      '環境と運用ゲート',
      details({
        staging: '隔離環境・合成データ',
        production: '確認不可・別途承認',
      }),
    ),
    panel(
      '会員・通報・写真容量',
      table(data.members, ['status', 'count']),
      table(data.reports, ['state', 'count']),
      details({ 写真保存量: data.photos[0]?.bytes ?? 0 }),
    ),
    panel(
      '配信・下書き・お知らせ',
      details({
        全国イベント: data.events?.nationwide,
        VTuber科学イベント: data.events?.vtuber,
        Telegram: data.telegram,
        X: data.x,
        お知らせ: data.notices,
        収集履歴: data.collection,
      }),
    ),
  );
  const locked = element('button', '本番環境の変更');
  locked.disabled = true;
  columns.children[1].append(locked);
  screen.append(cards, columns);
}

function listings(key, data) {
  const results = element('div');
  const inspector = element('div');
  const fields = {
    sources: ['name', 'id', 'lane', 'state', 'collection'],
    community: ['name', 'id', 'status'],
    moderation: ['id', 'kind', 'target', 'reason', 'state'],
    'x-drafts': ['item', 'kind', 'importance', 'purpose', 'state', 'revision'],
    telegram: ['id', 'part', 'state', 'cadence', 'attempts', 'next_attempt'],
  }[key] ?? ['title', 'kind', 'state', 'revision', 'change', 'primary_source'];
  const rowDetail = async (row) => {
    if (key === 'sources' || key === 'community' || key === 'telegram') {
      inspector.replaceChildren(panel('詳細', details(row)));
      return;
    }
    const selected = await search(key, { id: row.id });
    if (key === 'moderation') return moderationDetail(inspector, selected);
    if (key === 'x-drafts') return draftDetail(inspector, selected);
    const { head, content, editorial, rights, history } = selected;
    const editor = catalogForm(key, selected);
    inspector.replaceChildren(
      panel(
        content.titleJa ?? head.id,
        details(head),
        details({
          解説: editorial.explanationJa,
          限界: editorial.limitationsJa,
        }),
      ),
      panel(
        '主張・観測・原典',
        details({
          主張: content.claims,
          出典: content.sources,
          分野情報: content.detail,
        }),
      ),
      panel(
        'チャネル別の権利と確認履歴',
        details({ 写真: content.media, 公開判定: rights }),
        table(history, ['revision', 'action', 'actor', 'reason', 'at']),
      ),
      ...(editor ? [editor] : []),
    );
  };
  const redraw = (currentData, q = '') => {
    const columns =
      key === 'community' && currentData.items?.[0]?.name == null
        ? ['id', 'kind', 'title', 'parent', 'body', 'state', 'revision']
        : fields;
    results.replaceChildren(
      panel(
        '一覧・審査キュー',
        table(currentData.items, columns, rowDetail),
        currentData.next != null
          ? button('次のページ', async () =>
              redraw(await search(key, { q, offset: currentData.next }), q),
            )
          : null,
      ),
    );
    inspector.replaceChildren();
  };
  const queryFields =
    key === 'moderation'
      ? [
          [
            'state',
            '状態',
            'select',
            'open',
            options('open', 'resolved', 'all'),
          ],
        ]
      : key === 'x-drafts'
        ? [
            ['kind', '分野コード（任意）'],
            ['importance', '最低重要度', 'number', 0],
          ]
        : key === 'community'
          ? [
              ['q', '名称・キーワード', 'search'],
              [
                'kind',
                '対象',
                'select',
                'members',
                [
                  ['members', '会員'],
                  ['posts', '掲示板'],
                  ['gallery', 'フォトギャラリー'],
                  ['comments', 'コメント・返信'],
                ],
              ],
            ]
          : [['q', '名称・キーワード', 'search']];
  screen.append(
    panel(
      '絞り込み',
      form(queryFields, '検索', async (filter) => {
        redraw(await search(key, filter), filter.q);
      }),
    ),
    results,
    inspector,
  );
  redraw(data);
  if (key === 'sources') {
    screen.append(
      panel(
        '収集チェックポイント',
        table(data.checkpoints, [
          'source_id',
          'kind',
          'generation',
          'last_fetched',
          'pages',
        ]),
      ),
    );
    if (session.role === 'source')
      screen.append(
        panel(
          '合成カタログの出典審査',
          form(
            [
              actionField('approve', 'revoke'),
              ['id', '出典 ID'],
              ['version', '版 ID'],
              ['validUntil', '有効期限 (ISO 8601)'],
              ['evidence', '根拠 URL'],
              reason,
            ],
            '審査を保存',
            (input) => write(key, input),
          ),
        ),
      );
  }
  if (key === 'telegram')
    screen.append(
      panel(
        '配信予定',
        table(data.intents, [
          'recipient',
          'draft',
          'cadence',
          'period',
          'due',
          'retired',
        ]),
      ),
      panel(
        '受信同意',
        table(data.preferences, ['recipient', 'rev', 'enabled']),
      ),
    );
  if (session.role === 'editor' && ['x-drafts', 'telegram'].includes(key))
    screen.append(
      panel(
        '隔離作業',
        form(
          [
            actionField(
              ...(key === 'telegram'
                ? [
                    'draft',
                    'schedule',
                    'assemble',
                    'simulate',
                    'recover',
                    'reconcile',
                  ]
                : ['draft']),
            ),
            ['id', 'コンテンツ・キュー・下書き・受信者 ID'],
            ['recipient', '受信者 ID'],
            ['receipt', '模擬受信番号', 'number'],
            ['personal', '自身で撮影した写真', 'checkbox'],
            ['withdrawal', '撤回案', 'checkbox'],
            reason,
          ],
          '実行',
          (input) => write(key, input),
        ),
      ),
    );
}

function catalogForm(key, data) {
  const { head, content, editorial } = data;
  const actions = {
    science: ['compare', 'withdrawal'],
    editor: ['revision', 'publish'],
    rights: ['rights-review', 'rights-hold'],
  }[session.role];
  if (!actions) return null;
  const base = { id: head.id, revision: head.revision, epoch: head.epoch };
  return panel(
    '審査・編集',
    form(
      [
        actionField(...actions),
        reason,
        ['validUntil', '承認期限 (ISO 8601)', 'text', head.expires ?? ''],
        ...(session.role === 'editor'
          ? [
              [
                'explanation',
                '日本語の解説',
                'textarea',
                editorial.explanationJa ?? '',
              ],
              [
                'content',
                '版・権利の編集データ (JSON)',
                'textarea',
                JSON.stringify(content, null, 2),
              ],
            ]
          : [['checks', '根拠の照合データ (JSON)', 'textarea', '']]),
      ],
      '審査を保存',
      async (input) => {
        if (input.action === 'revision') {
          input.content = JSON.parse(input.content);
          input.editorial = {
            ...editorial,
            explanationJa: input.explanation || null,
          };
        }
        if (['compare', 'withdrawal', 'rights-hold'].includes(input.action)) {
          const check = JSON.parse(input.checks);
          if (input.action === 'compare') input.checks = check;
          else input.check = check;
        }
        delete input.explanation;
        await write(key, { ...input, ...base });
      },
    ),
  );
}

function moderationDetail(parent, data) {
  const { report, target, history, appeals, approval } = data;
  const actions =
    report.kind === 'member'
      ? ['suspend', 'reinstate']
      : ['hide', 'restore', 'request-delete', 'delete'];
  parent.replaceChildren(
    panel(
      '通報対象',
      details(report),
      details(target),
      approval ? element('p', '削除は独立承認待ちです。') : null,
      form(
        [
          actionField(...actions, 'dismiss', 'intake-appeal', 'decide-appeal'),
          reason,
          ['confirm', '削除対象 ID（削除時のみ）'],
          ['appeal', '異議申し立て ID', 'number'],
          ['accepted', '異議を認める', 'checkbox'],
          ['body', '異議申し立ての内容', 'textarea'],
        ],
        '対応を保存',
        (input) =>
          write('moderation', {
            ...input,
            report: report.id,
            revision: target?.revision ?? 0,
          }),
      ),
    ),
    panel(
      '対応履歴と異議申し立て',
      table(history, ['action', 'actor', 'reason', 'at']),
      table(appeals, ['id', 'body', 'state', 'changed']),
    ),
  );
}

function draftDetail(parent, data) {
  const preview = data.preview;
  const content = element('div');
  if (preview?.parts?.length) {
    for (const [i, part] of preview.parts.entries()) {
      content.append(
        element(
          'p',
          '投稿 ' + (i + 1) + ' · ' + part.weightedLength + ' / 280',
        ),
        element('pre', part.text),
      );
      if (['approved', 'posted'].includes(data.state)) {
        content.append(
          button('投稿 ' + (i + 1) + ' をコピー', async () => {
            const live = await search('x-drafts', { id: data.id });
            const copy = live.preview?.parts[i];
            if (
              !copy ||
              live.fingerprint !== data.fingerprint ||
              !['approved', 'posted'].includes(live.state)
            )
              throw Error('下書きの現在性・権利を再確認してください。');
            await navigator.clipboard.writeText(copy.text);
            notify('投稿文をコピーしました。');
          }),
        );
      }
    }
  } else {
    content.append(element('p', '現在性・権利の確認待ち'));
  }
  parent.replaceChildren(
    panel(
      '手動投稿の下書き',
      details({
        state: data.state,
        purpose: data.purpose,
        publication: data.publication,
      }),
      content,
      form(
        [
          actionField('approve', 'record', 'edit'),
          ['part', '注記を追加する投稿番号', 'number', 1],
          ['note', '短い日本語の編集注記'],
          ['thread', 'スレッドとして確認', 'checkbox'],
          ['url', '手動投稿先 URL（任意）', 'url'],
          reason,
        ],
        '記録を保存',
        ({ url, ...input }) =>
          write('x-drafts', {
            ...input,
            id: data.id,
            fingerprint: data.fingerprint,
            url: url || null,
          }),
      ),
    ),
  );
}

function publishable(key, data) {
  const ad = key === 'ads';
  const editor = element('div');
  const preview = element('div');
  const quarantine = element('div');
  const day = (delta) => new Date(data.asOf + delta).toISOString().slice(0, 16);
  const edit = (item = {}) => {
    quarantine.replaceChildren();
    if (ad && item.id) {
      const status = element('div');
      quarantine.append(
        panel(
          '画像の検疫',
          button('検疫状況を確認', async () => {
            const { items } = await search('ads/creative', {
              campaign: item.id,
            });
            status.replaceChildren(
              items.length
                ? table(
                    items.map((entry) => ({ ...entry, state: '検疫中' })),
                    ['state', 'width', 'height', 'bytes', 'created'],
                  )
                : element('p', '検疫中の画像はありません。'),
            );
          }),
          status,
        ),
      );
    }
    const scopes =
      data.scope
        ?.filter((row) => row.campaign === item.id)
        .map((row) => row.dimension + ':' + row.value)
        .join(',') ?? '';
    const fields = [
      [
        'kind',
        '種類',
        'select',
        item.kind ?? (ad ? 'house' : 'important'),
        ad
          ? options('direct', 'house', 'banner')
          : options(
              'important',
              'maintenance',
              'incident',
              'feature',
              'terms',
              'event',
            ),
      ],
      ['title', 'タイトル', 'text', item.title ?? ''],
      [
        'starts',
        '開始（UTC）',
        'datetime-local',
        item.starts ? new Date(item.starts).toISOString().slice(0, 16) : day(0),
      ],
      [
        'ends',
        '終了（UTC）',
        'datetime-local',
        item.ends
          ? new Date(item.ends).toISOString().slice(0, 16)
          : day(86_400_000),
      ],
      ['priority', '優先度', 'number', item.priority ?? 0],
      ['pinned', '固定', 'checkbox', item.pinned === 1],
      [
        'state',
        '状態',
        'select',
        item.state ?? 'draft',
        options('draft', 'scheduled', 'paused', 'ended'),
      ],
      ...(ad
        ? [
            [
              'slot',
              '位置',
              'select',
              item.slot ?? 'top',
              [
                ['top', '上部'],
                ['bottom', '下部'],
              ],
            ],
            [
              'advertiser',
              '広告主',
              'select',
              item.advertiser ?? '',
              [['', '自社'], ...data.advertisers.map((a) => [a.id, a.name])],
            ],
            ['destination', 'リンク先', 'url', item.destination ?? ''],
            [
              'image',
              '画像',
              'select',
              item.image ?? '',
              [
                ['', '画像なし'],
                ['/creative/sample.png', 'アプリアイコン'],
              ],
            ],
            [
              'scope',
              '対象（例 category:news,prefecture:13,region:kanto）',
              'text',
              scopes,
            ],
          ]
        : []),
      ['body', ad ? '広告の説明' : '本文', 'textarea', item.body ?? ''],
    ];
    editor.replaceChildren(
      panel(
        item.id ? item.title : '新規登録',
        form(
          fields,
          '保存',
          async (input) => {
            const time = (value) => Date.parse(value + 'Z');
            await write(key, {
              ...input,
              starts: time(input.starts),
              ends: time(input.ends),
              ...(item.id ? { id: item.id, revision: item.revision } : {}),
              ...(ad
                ? {
                    scope: input.scope
                      .split(',')
                      .map((entry) => entry.trim())
                      .filter(Boolean),
                  }
                : {}),
            });
          },
          (input) => {
            const card = element('div', null, 'placement-preview');
            card.append(
              element('small', ad ? '広告 · 合成' : 'お知らせ · 合成'),
              element('h3', input.title),
              element('p', input.body),
            );
            if (input.image === '/creative/sample.png') {
              const image = element('img');
              image.src = input.image;
              image.alt = '広告画像のプレビュー';
              card.append(image);
            }
            preview.replaceChildren(panel('掲載プレビュー', card));
          },
        ),
      ),
    );
  };
  if (ad)
    screen.append(
      panel(
        '広告主',
        form([['name', '広告主名']], '広告主を登録', (input) =>
          write(key, { ...input, action: 'advertiser' }),
        ),
      ),
    );
  screen.append(
    panel(
      ad ? 'キャンペーン一覧' : 'お知らせ一覧',
      table(
        data.items,
        ['title', 'kind', 'state', 'starts', 'ends', 'priority', 'pinned'],
        edit,
      ),
      button('新規登録', () => edit(), true),
    ),
    editor,
    quarantine,
    preview,
  );
  if (ad) {
    const stats = element('div');
    const show = (items) =>
      stats.replaceChildren(
        table(items, ['campaign', 'impressions', 'clicks', 'ctr']),
      );
    show(data.stats);
    screen.append(
      panel(
        '期間別の非識別集計（UTC）',
        form(
          [
            ['start', '開始日', 'date'],
            ['end', '終了日', 'date'],
          ],
          '集計を表示',
          async (filter) => show((await search(key, filter)).stats),
        ),
        stats,
      ),
    );
  }
}

function staff(data) {
  const invitation = element('div');
  screen.append(
    panel('スタッフ一覧', table(data.items, ['name', 'role', 'active', 'id'])),
    panel(
      'パスキー招待',
      form(
        [
          ['name', 'スタッフ名'],
          [
            'role',
            '役割',
            'select',
            'source',
            options(
              'system',
              'source',
              'science',
              'editor',
              'rights',
              'community',
              'promotion',
            ),
          ],
        ],
        '招待コードを発行',
        async (input) => {
          const { code, expires } = await api('staff', {
            ...input,
            action: 'invite',
          });
          invitation.replaceChildren(details({ 招待コード: code, expires }));
        },
      ),
      invitation,
    ),
    panel(
      'アクセス取り消し',
      form([['id', 'スタッフ ID'], reason], '取り消す', (input) =>
        write('staff', { ...input, action: 'revoke' }),
      ),
    ),
  );
}

function emergency(data) {
  const lanes = data.items.map(({ lane }) => [lane, values[lane]]);
  screen.append(
    panel(
      '独立停止スイッチ',
      table(data.items, ['lane', 'stopped', 'reason', 'recovery', 'at']),
    ),
    panel(
      '停止・復旧申請',
      form(
        [
          ['lane', '対象', 'select', lanes[0][0], lanes],
          actionField('stop', 'request-resume', 'resume'),
          reason,
          ['recovery', '復旧条件'],
          ['approval', '承認 ID'],
        ],
        '隔離環境に適用',
        (input) => write('emergency', input),
      ),
    ),
    panel(
      '独立承認キュー',
      table(data.approvals, [
        'id',
        'target',
        'requester',
        'expires',
        'outcome',
      ]),
    ),
  );
}

async function render() {
  const token = ++routeToken,
    key = current();
  frame(key);
  notify(null);
  screen.replaceChildren();
  if (!session) {
    signIn();
    return;
  }
  if (key === 'object-lookup') {
    const results = element('div');
    screen.append(
      panel(
        '天体の名称・カタログ番号',
        searchForm('例 M31 / アンドロメダ', async (q) => {
          const data = await search(key, { q });
          results.replaceChildren(
            panel(
              '検索結果',
              ...(data.items ?? []).map((item) => details(item)),
            ),
          );
          if (!data.items?.length)
            results.append(element('p', '一致する天体がありません。'));
        }),
      ),
      results,
    );
    return;
  }
  try {
    const data = await api(key);
    if (token !== routeToken) return;
    if (key === 'dashboard') dashboard(data);
    else if (key === 'staff') staff(data);
    else if (key === 'emergency') emergency(data);
    else if (key === 'budget')
      screen.append(
        panel(
          '初期の月間追加費用目標 ¥0',
          element(
            'p',
            '使用量が確認できない場合、広告と新規の任意配信作業を制限します。',
          ),
          table(data.items, [
            'name',
            'source',
            'account',
            'reserved',
            'remaining',
            'limit',
            'monthlyEstimate',
            'status',
          ]),
        ),
        panel('月次費用と広告収益', details(data.finance)),
      );
    else if (key === 'audit')
      screen.append(
        panel(
          '操作履歴',
          table(data.items, ['event', 'actor', 'target', 'reason', 'at']),
        ),
        panel(
          'コミュニティ操作',
          table(data.moderation, ['action', 'actor', 'at']),
        ),
      );
    else if (key === 'ads' || key === 'announcements') publishable(key, data);
    else listings(key, data);
  } catch (error) {
    if (token === routeToken) notify(error.message);
  }
}

addEventListener('popstate', render);
try {
  session = await api('session');
} catch {
  /* The sign-in view handles a missing session. */
}
await render();
