import { digest } from '../collection/text';
import { sealCapture } from './envelope';
import { trialRssPath } from './trial-endpoint';
import { verifyTrialRss } from './trial-rss';
import { trialHostname } from './trial-transport';

export const trialSourceId = 'r10br4-workers-dev-fixture';
export const trialFeedUrl = 'https://' + trialHostname + trialRssPath;
export const trialKeyId = 'r10br4-temporary';

export function importTrialKey(key: string, privateKey: boolean) {
  return crypto.subtle.importKey(
    privateKey ? 'pkcs8' : 'raw',
    Uint8Array.from(atob(key), (byte) => byte.charCodeAt(0)),
    'Ed25519',
    false,
    privateKey ? ['sign'] : ['verify'],
  );
}

export async function trialIdentity(
  text: string,
  slot: number,
  armedAt: number,
) {
  return {
    approval: await digest(
      JSON.stringify([trialSourceId, trialFeedUrl, slot, armedAt]),
    ),
    id: await digest(JSON.stringify([trialSourceId, trialFeedUrl, text])),
  };
}

export async function sealTrialCapture(
  raw: { type: string; text: string },
  fetchedAt: number,
  slot: number,
  armedAt: number,
  key: CryptoKey,
  now: () => number,
) {
  verifyTrialRss(raw.text);
  const { id, approval } = await trialIdentity(raw.text, slot, armedAt);
  return sealCapture(
    {
      id,
      sourceId: trialSourceId,
      lane: 'astronomy',
      kind: 'news',
      approval,
      fetchedAt,
      url: trialFeedUrl,
      contentType: raw.type,
      content: raw.text,
    },
    trialKeyId,
    key,
    now(),
  );
}
