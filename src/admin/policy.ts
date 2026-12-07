export const lanes = {
  'event-collection': 'イベント収集',
  'science-collection': '天文コンテンツ収集',
  publication: '新規コンテンツ公開',
  telegram: 'Telegram 配信',
  signup: '新規会員登録',
  'community-write': 'コミュニティ書き込み',
  'photo-upload': '写真アップロード',
  ads: '広告表示',
} as const;
export type StopLane = keyof typeof lanes;

export const limits = {
  workerRequests: 100_000,
  workerCpuMs: 10,
  d1Reads: 4_000_000,
  d1Writes: 100_000,
  d1Bytes: 5_000_000_000,
  r2Bytes: 8_000_000_000,
  r2A: 1_000_000,
  r2B: 10_000_000,
} as const;
const dailyMetrics = new Set(['workerRequests', 'd1Reads', 'd1Writes']);
type Usage = Record<keyof typeof limits, number>;
export type UsageObservation = {
  source: 'measured' | 'estimated' | 'synthetic';
  checkedAt: number;
  account: Usage;
  reserved: Usage;
};

export function budgetStatus(now: number, value?: UsageObservation) {
  const present =
    value &&
    Number.isSafeInteger(value.checkedAt) &&
    value.checkedAt <= now &&
    now - value.checkedAt <= 900_000;
  const metrics = Object.entries(limits).map(([key, limit]) => {
    const name = key as keyof Usage;
    const account = value?.account[name],
      reserved = value?.reserved[name];
    const known =
      present &&
      typeof account === 'number' &&
      Number.isFinite(account) &&
      account >= 0 &&
      typeof reserved === 'number' &&
      Number.isFinite(reserved) &&
      reserved >= 0;
    return {
      name,
      limit,
      source: known ? value.source : 'unknown',
      account: known ? account : null,
      reserved: known ? reserved : null,
      remaining: known ? Math.max(0, limit - account - reserved) : null,
      monthlyEstimate:
        known && dailyMetrics.has(name)
          ? Math.ceil((account + reserved) * 30)
          : null,
      status: !known
        ? 'unknown'
        : account + reserved >= limit
          ? 'blocked'
          : account + reserved >= limit * 0.85
            ? 'warning'
            : 'ok',
    };
  });
  return {
    metrics,
    discretionary: metrics.every(
      (metric) =>
        metric.status === 'ok' &&
        ['measured', 'synthetic'].includes(metric.source),
    ),
  };
}
