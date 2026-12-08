import { Resolver } from 'node:dns/promises';
import {
  trialHostname,
  workersDevTrial,
} from '../../src/unattended/workers-dev-trial';

export default workersDevTrial({
  async resolve(signal) {
    signal.throwIfAborted();
    const resolver = new Resolver({ timeout: 2000, tries: 1 });
    const cancel = () => resolver.cancel();
    const complete = async (query: Promise<string[]>) => {
      try {
        return await query;
      } catch (error) {
        if (
          error &&
          typeof error === 'object' &&
          'code' in error &&
          error.code === 'ENODATA'
        )
          return [];
        throw error;
      }
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const [a, aaaa] = await Promise.all([
        complete(resolver.resolve4(trialHostname)),
        complete(resolver.resolve6(trialHostname)),
      ]);
      signal.throwIfAborted();
      return { a, aaaa };
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  },
  fetch: (request) => fetch(request),
});
