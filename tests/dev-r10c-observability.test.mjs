import { describe, expect, it, vi } from 'vitest';
import { observabilityBytes } from '../scripts/r10c-observability-readback.mjs';
import {
  officialInvocations,
  settleFromAnalytics,
} from '../trials/r10c/invocations';

const start = Date.parse('2026-12-10T00:00:00Z');
const completed = start + 12_500;
const source = {
  'astro-r10br2-trial': 'a0000000-0000-4000-a000-000000000001',
  'astro-r10br5-processor': 'a0000000-0000-4000-a000-000000000002',
  'astro-r10br2-fixture': 'a0000000-0000-4000-a000-000000000003',
};
const rows = () =>
  [
    ['astro-r10br2-trial', 'cron', 1],
    ['astro-r10br5-processor', 'queue', 2],
    ['astro-r10br5-processor', 'queue', 4],
    ['astro-r10br5-processor', 'queue', 6],
    ['astro-r10br5-processor', 'queue', 8],
    ['astro-r10br2-fixture', 'fetch', 3],
    ['astro-r10br2-fixture', 'fetch', 4],
  ].map(([scriptName, invocationType, second]) => ({
    scriptName,
    scriptVersion: source[scriptName],
    invocationType,
    timestamp: new Date(start + second * 1000)
      .toISOString()
      .slice(0, 19)
      .replace('T', ' '),
    status: 'success',
    cpuTimeUs: 8200,
    startupCpuTimeUs: 500,
    sampleInterval: 1,
  }));

describe('R10C Observability readback', () => {
  it('normalizes the provider UTC bin and rounds sampled usage upward', () => {
    const breakdown = [
      { bin: '2026-12-10 00:00:00', eventSize: 40.5, count: 2 },
      { bin: '2026-12-10T00:00:00Z', eventSize: 65.2, count: 1 },
    ];
    expect(observabilityBytes({ events: 3, breakdown }, start)).toEqual({
      events: 3,
      bytes: 106,
      series: 2,
    });
    expect(() => observabilityBytes({ events: 2, breakdown }, start)).toThrow();
    expect(() =>
      observabilityBytes({ events: 3, breakdown }, start + 86400000),
    ).toThrow();
  });

  it('distinguishes an explicit empty period from missing or invalid bytes', () => {
    expect(observabilityBytes({ events: 0, breakdown: [] }, start)).toEqual({
      events: 0,
      bytes: 0,
      series: 0,
    });
    expect(() => observabilityBytes(null, start)).toThrow();
    expect(() =>
      observabilityBytes(
        { events: 1, breakdown: [{ bin: '2026-12-10 00:00:00', count: 1 }] },
        start,
      ),
    ).toThrow();
  });
});

describe('official Analytics SQL invocation evidence', () => {
  it('maps exactly seven unsampled invocations without discounting startup', () => {
    const result = officialInvocations(
      rows().reverse(),
      source,
      start + 2_100,
      completed,
      start,
    );
    expect(result.map(({ phase }) => phase)).toEqual([
      'cron',
      'robots',
      'rss',
      'sign',
      'quarantine',
      'fixture-robots',
      'fixture-rss',
    ]);
    expect(result[1]).toEqual({
      phase: 'robots',
      cpuUs: 8200,
      startupUs: 500,
      requests: 1,
      status: 'ok',
    });
  });

  it('blocks missing, sampled, out-of-window, ambiguous or wrong-version rows', () => {
    expect(
      officialInvocations(
        rows().slice(0, 6),
        source,
        start + 2_100,
        completed,
        start,
      ),
    ).toBeNull();
    expect(
      officialInvocations(
        [...rows(), rows()[0]],
        source,
        start + 2_100,
        completed,
        start,
      ),
    ).toBeNull();
    for (const change of [
      { sampleInterval: 2 },
      { timestamp: '2026-12-10 00:00:30' },
      { timestamp: '2026-12-10 00:00:04' },
      { timestamp: '2026-12-10 00:00:01' },
      { scriptVersion: 'different' },
    ]) {
      const samples = rows();
      Object.assign(samples[1], change);
      expect(
        officialInvocations(samples, source, start + 2_100, completed, start),
      ).toBeNull();
    }
  });

  it('binds a bounded query to settlement and leaves delayed evidence uncommitted', async () => {
    const run = vi.fn(async () => ({ meta: { changes: 1 } }));
    const db = { prepare: vi.fn(() => ({ bind: () => ({ run }) })) };
    const result = { rows: 7, data: rows() };
    const query = vi
      .fn()
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce({ rows: 6, data: result.data.slice(0, 6) })
      .mockResolvedValueOnce(result);
    const receipt = {
      scheduledAt: start,
      startedAt: start + 2_100,
      completedAt: completed,
      build: 'a'.repeat(64),
      verifiedQuarantine: true,
    };
    const settle = () =>
      settleFromAnalytics(db, { query }, completed + 500, receipt, source);
    await expect(settle()).resolves.toBe(false);
    await expect(settle()).resolves.toBe(false);
    expect(db.prepare).not.toHaveBeenCalled();
    await expect(settle()).resolves.toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[2][0]).toMatchObject({
      params: {
        start: '2026-12-10T00:00:00.000Z',
        end: '2026-12-10T00:00:13.000Z',
      },
    });
  });
});
