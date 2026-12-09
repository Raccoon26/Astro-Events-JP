import { trialQueueConsumer } from '../../src/unattended/trial-queue';
import { trialDnsResolver } from '../../src/unattended/trial-transport';

export default trialQueueConsumer({
  resolve: trialDnsResolver(),
  fetch: (request) => fetch(request),
});
