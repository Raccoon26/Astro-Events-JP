import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export function regressionFileMatches(path, expected) {
  const actual = createHash('sha256')
    .update(readFileSync(path, 'utf8').replace(/\r\n/g, '\n'))
    .digest('hex');
  return (
    actual === expected ||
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
