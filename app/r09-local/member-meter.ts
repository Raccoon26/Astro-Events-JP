import { D1Meter } from '../../src/collection/meter';
import { type CommunityEnv, json } from '../../src/membership/http';
import { sweepPhotos } from '../../src/membership/media';
import membership from '../../src/membership/worker';

/** Used only in the isolated R09 worker. The local coordinator strips the receipt. */
export default {
  async fetch(
    request: Request,
    env: CommunityEnv & {
      LOCAL_METER_KEY?: string;
      LOCAL_EFFECT_GATE?: Fetcher;
    },
  ) {
    if (
      !env.LOCAL_METER_KEY ||
      request.headers.get('x-astro-local-meter') !== env.LOCAL_METER_KEY
    )
      return json({ error: { code: 'not_found' } }, 404);
    const boundary = env.LOCAL_EFFECT_GATE;
    const lease = request.headers.get('x-astro-local-fence') ?? '';
    const guard = boundary
      ? async () => {
          const response = await boundary.fetch(
            'https://storage-fence.invalid/check',
            { headers: { 'x-astro-local-fence': lease } },
          );
          if (response.status !== 204)
            throw Error('Storage fence rejected this effect');
        }
      : undefined;
    const meter = new D1Meter(env.DB, guard);
    let r2A = 0,
      r2B = 0,
      r2Bytes = 0;
    const bucket = env.MEDIA;
    const media = {
      async get(key: string) {
        if (guard) await guard();
        r2B++;
        return bucket.get(key);
      },
      async put(key: string, data: ArrayBuffer, options?: R2PutOptions) {
        if (guard) await guard();
        r2A++;
        const result = await bucket.put(key, data, options);
        if (result) r2Bytes += data.byteLength;
        return result;
      },
      async delete(keys: string | string[]) {
        if (guard) await guard();
        return bucket.delete(keys);
      },
    } as R2Bucket;
    const bound = {
      ...env,
      DB: meter.db,
      MEDIA: media,
    };
    const maintenance = new URL(request.url).pathname === '/__r09/media-sweep';
    let reply: Response;
    if (maintenance && request.method === 'POST') {
      await sweepPhotos(bound);
      reply = new Response(null, { status: 204 });
    } else if (maintenance) {
      reply = json({ error: { code: 'not_found' } }, 404);
    } else {
      reply = await membership.fetch(request, bound);
    }
    const { measured, rowsRead, rowsWritten } = meter.snapshot();
    const headers = new Headers(reply.headers);
    headers.set(
      'x-astro-isolated-usage',
      JSON.stringify({
        workerRequests: 1,
        ...(measured ? { d1Reads: rowsRead, d1Writes: rowsWritten } : {}),
        r2A,
        r2B,
        r2Bytes,
      }),
    );
    return new Response(reply.body, { status: reply.status, headers });
  },
};
