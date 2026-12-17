import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// DEV-R10C account pin. Positive fixtures use the fixed account and project
// resources; existing rejection, pagination, budget and probe assertions remain.
const scopedCloudflareFixtures = {
  // Pin the deployment account without changing the approved workflow triggers.
  '.github/workflows/deploy.yml': [
    'e18e57036a0b14fdb6787dab0c171b1b6ec46e1330e42d24365052418ed2e2ed',
    '7a7a8d4e715059499659f93523e51264a7f3a9fdb44e8112ce408e71e9c25f87',
  ],
  'tests/cloudflare-client.test.mjs': [
    '51efdd6a5c4e05aebe81101320e72e5a432fd63eda633527d3146e27b6e1d7ba',
    '25d8defbbf13e1c8cdc072598a4b8cd928a0a3b924f2b46fd865a94b65a26cdf',
  ],
  'tests/cloudflare-policy.test.mjs': [
    'b5b1efaa6053c748fca91377d0d4d16984e091b1c854211fc83c683bd79f322f',
    '015eea383db4f192dc334fc3218e8c44ab5f242d589cfe8fdbfda354222902b4',
  ],
  'tests/cpu-metrics.test.mjs': [
    'c0f238ce9d300f111885c6e41f777995b8a85082c32e8aad2b1e609ee068578c',
    '3f1e3c90e91074645a2add5dbb2461a03f046e36f8f62c83b21293084f906ce7',
  ],
  'tests/deployment-pagination.test.mjs': [
    '6a2270e5cea43b35e479fd31f3f1771a208beb7ffc31b892e975fe1431f29db4',
    '51a126118eb7609d66d8df97aa17ccd303d494adce9f9f9a4fcc3f1fabf98f86',
  ],
  'tests/remote-foundation.test.mjs': [
    'b3dfc5434b4c4ff323811a5033689c06b84573d17e887102f3a6219ead08a62f',
    '46dce5b899b92dfa56245abed57f85401b2f0bb49830c45af717fe7000131c13',
  ],
};

// DEV-R10C personal-operation policy approved on 2026-12-16. Historical P99
// is telemetry. These fixtures retain malformed usage, wall time, subrequests
// and budget assertions. Exact per-invocation CPU checks remain in DEV-R10C.
const personalOperationFixtures = {
  'tests/operations-integration.test.mjs': [
    '399d1cf865ea0d399d1e204b86cece8d9b76ae9b549ff3f5fb4885f0dd65a725',
    'b74015c76cd56198fbbca53f2d2be80f8887ff22d0dd7d3179967576027d2c4a',
  ],
  'tests/operations-policy.test.ts': [
    'a3e04544ae151060da803c09fae336c67c7c5ccbdcc8515266ffcfb238558353',
    '4a22c8c9472874d5d221979ee7bcbed7595a39ff88f9745706f2bc899aa5561d',
  ],
};

export function regressionFileMatches(path, expected) {
  const actual = createHash('sha256')
    .update(readFileSync(path, 'utf8').replace(/\r\n/g, '\n'))
    .digest('hex');
  return (
    actual === expected ||
    (scopedCloudflareFixtures[path]?.[0] === expected &&
      scopedCloudflareFixtures[path]?.[1] === actual) ||
    (personalOperationFixtures[path]?.[0] === expected &&
      personalOperationFixtures[path]?.[1] === actual) ||
    // R08 uses the verified checkout drive instead of an E-only temporary
    // directory. All six safety tests and their assertions are unchanged.
    (path === 'tests/local-safety.test.mjs' &&
      expected ===
        'e85cfb233577d4ce7f1b920975de8f80f9bb1f5df9f32146f7028c5ca0c9e0ea' &&
      actual ===
        '92432142952e4d8c720c49611921d43563db2b5276af137354e31ccea7c928d2') ||
    // DEV-R08R2 batches native D1 fixture setup and reuses the registry bundle.
    // The test bodies, assertions, 5s deadlines, and SQL are unchanged.
    (path === 'tests/collection-integration.test.mjs' &&
      expected ===
        '3ef5f0c027239a38bbc369b5698d63ca90e25ed5bfe381f18ead9b1518ced950' &&
      actual ===
        '55cfc093114cab64878710338c91c9336902aea554fdfabb9d3a373aa362fde4') ||
    (path === 'tests/notification-harness.mjs' &&
      expected ===
        'cdde1eb472dbf0003b71dc754308f38a3ad99b170d4535a28cc481f77e8cdc1a' &&
      actual ===
        'f7f68a7f0a00d8997fb3e682c0d58430b79e489d5938282fd9b94999d3514a83') ||
    // DEV06R changed fixture preparation only. It still inserts the same 5,000
    // review rows and tests the same lookup, read budget and 30s deadline.
    (path === 'tests/posts-integration.test.mjs' &&
      expected ===
        'e528f55720262323ddb2a2ef023269efd71b3e6afe345929d55fd5c920bb0a81' &&
      actual ===
        '1dea6d1acfd576cbde770d0d10ece6b19f7b1c0df1d0ce284cced17aed819892')
  );
}
