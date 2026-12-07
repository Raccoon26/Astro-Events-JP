import { randomUUID } from 'node:crypto';
import { standaloneIntegration } from '../r09-local/runtime.mjs';

const mode = process.argv[2] ?? 'samples';
if (!['samples', 'lookup', 'demo', 'session'].includes(mode))
  throw Error('Expected samples, lookup, demo, or session');
const workspace = await standaloneIntegration({ all: true });
const { advance, simulator, clock } = workspace.studio;
const account = async (operation) => {
  const result = await workspace.runDelivery(
    'workbench.' + randomUUID(),
    operation,
  );
  if (result.state !== 'completed')
    throw Error('Workshop account admission ' + result.state);
  return result.value;
};
const call = (...args) => account(() => workspace.studio.call(...args));
const operations = workspace.studio.studio;
const studio = {
  prepare: (...args) => account(() => operations.prepare(...args)),
  approve: (...args) => account(() => operations.approve(...args)),
  preview: (...args) => account(() => operations.preview(...args)),
};
const queue = workspace.studio.delivery;
const delivery = {
  preferences: (...args) => account(() => queue.preferences(...args)),
  schedule: (...args) => account(() => queue.schedule(...args)),
  assemble: (...args) => account(() => queue.assemble(...args)),
  dispatch: (...args) => account(() => queue.dispatch(...args)),
};
const kinds = [
  'news',
  'research',
  'official-photo',
  'celestial-object',
  'fact',
  'history',
  'mission',
  'phenomenon',
  'space-weather',
  'observing-guide',
  'seasonal-target',
  'equipment',
];
const approved = async (item, channel) => {
  const draft = await studio.prepare(item, channel);
  if (
    !draft ||
    !(await studio.approve(
      draft.id,
      draft.fingerprint,
      'fixture-operator',
      true,
    ))
  )
    throw Error('Fixture approval failed');
  return draft;
};
const write = (value) =>
  process.stdout.write(JSON.stringify(value, null, 2) + '\n');

try {
  if (mode === 'samples') {
    const result = [];
    for (const [index, kind] of kinds.entries()) {
      if (index === 6) advance(clock() + 86_400_000);
      const x = await studio.prepare('r07-' + kind, 'x');
      const tg = await studio.prepare('r07-' + kind, 'telegram');
      const copy = await studio.preview(x.id);
      result.push({ kind, x: copy.preview, telegramState: tg.state });
    }
    const personal = await studio.prepare('r07-celestial-object', 'x', true);
    result.push({ personal: (await studio.preview(personal.id)).preview });
    write(result);
  } else if (mode === 'lookup') {
    const q = process.argv.slice(3).join(' ');
    const resp = await call(
      '/v1/admin/object-lookup?q=' + encodeURIComponent(q),
    );
    write(await resp.json());
  } else if (mode === 'demo') {
    const sendAt = clock();
    await delivery.preferences(
      'sample-reader',
      '1000',
      {
        enabled: true,
        timeZone: 'Asia/Tokyo',
        revision: 1,
        quietHours: { startLocal: '22:00', endLocal: '07:00' },
        dailyAt: '07:30',
        weeklyAt: '09:00',
        weeklyDay: 7,
        minimumImportance: 0,
        categories: Object.fromEntries(
          kinds.map((k) => [k, k === 'news' || k === 'fact' ? 'daily' : 'off']),
        ),
      },
      0,
    );
    const drafts = [
      await approved('r07-news', 'telegram'),
      await approved('r07-fact', 'telegram'),
    ];
    const planned = [];
    for (const draft of drafts)
      planned.push(await delivery.schedule('sample-reader', draft.id));
    const due = Math.max(sendAt, ...planned.map((x) => x?.due ?? 0));
    advance(due);
    const batch = await delivery.assemble('sample-reader');
    if (!batch) throw Error('Fixture assembly failed');
    const deliveries = [];
    for (const part of batch.parts)
      deliveries.push(await delivery.dispatch(part.id, simulator));
    write({
      planned,
      deliveries,
      simulatedMessages: simulator.requests.map((entry) => entry.payload.text),
      externalRequests: 0,
      simulated: true,
      receiptCount: simulator.messages.size,
    });
  } else {
    // JSON lines through stdin. The operator capability never leaves the process.
    const { createInterface } = await import('node:readline');
    const lines = createInterface({
      input: process.stdin,
      crlfDelay: Infinity,
    });
    for await (const line of lines) {
      if (line.length > 18000) {
        write({ status: 413 });
        continue;
      }
      try {
        const value = JSON.parse(line);
        if (
          typeof value.path !== 'string' ||
          !value.path.startsWith('/v1/admin/') ||
          value.path.includes('\\')
        ) {
          write({ status: 400 });
          continue;
        }
        const r = await call(value.path, {
          method: value.method,
          body: value.body,
        });
        write({ status: r.status, data: await r.json() });
      } catch {
        write({ status: 400, error: 'Invalid isolated command' });
      }
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'R07 fixture failed');
  process.exitCode = 1;
} finally {
  await workspace.close();
}
