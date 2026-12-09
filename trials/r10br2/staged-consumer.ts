import { trialQueueConsumer } from '../../src/unattended/trial-queue';
import { trialDnsResolver } from '../../src/unattended/workers-dev-trial';

export default trialQueueConsumer({
  resolve: trialDnsResolver(),
  fetch: (request) => fetch(request),
});
