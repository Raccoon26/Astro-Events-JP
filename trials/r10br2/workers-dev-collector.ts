import {
  trialDnsResolver,
  workersDevTrial,
} from '../../src/unattended/workers-dev-trial';

export default workersDevTrial({
  resolve: trialDnsResolver(),
  fetch: (request) => fetch(request),
});
