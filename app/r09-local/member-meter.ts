import { D1Meter } from '../../src/collection/meter';
import type { CommunityEnv } from '../../src/membership/http';
import membership from '../../src/membership/worker';

/** Used only in the isolated R09 worker. The local coordinator strips the receipt. */
export default {
  async fetch(request: Request, env: CommunityEnv) {
    const meter = new D1Meter(env.DB);
    let r2A = 0,
      r2B = 0,
      r2Bytes = 0;
    const bucket = env.MEDIA;
    const media = {
      get(key: string) {
        r2B++;
        return bucket.get(key);
      },
      async put(key: string, data: ArrayBuffer, options?: R2PutOptions) {
        r2A++;
        const result = await bucket.put(key, data, options);
        if (result) r2Bytes += data.byteLength;
        return result;
      },
      delete(keys: string | string[]) {
        return bucket.delete(keys);
      },
    } as R2Bucket;
    const reply = await membership.fetch(request, {
      ...env,
      DB: meter.db,
      MEDIA: media,
    });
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
