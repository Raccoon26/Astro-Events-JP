import { CollectionError, DEFAULT_LIMITS } from '../collection/types';
import { scanXmlEntries } from '../collection/xml';
import { openCapture } from './envelope';
import {
  trialFeedUrl,
  trialIdentity,
  trialKeyId,
  trialSourceId,
} from './trial-capture';
import { verifyTrialRss } from './trial-rss';

export async function verifyTrialCapture(
  wire: string,
  slot: number,
  armedAt: number,
  key: CryptoKey,
  now: number,
) {
  const opened = await openCapture(
    wire,
    new Map([
      [
        trialKeyId,
        {
          key,
          lane: 'astronomy',
          notBefore: slot,
          notAfter: slot + 6 * 60_000,
        },
      ],
    ]),
    now,
  );
  if (!opened) throw new CollectionError('policy-changed');
  const capture = opened.capture;
  verifyTrialRss(capture.content);
  const { id, approval } = await trialIdentity(capture.content, slot, armedAt);
  if (
    capture.id !== id ||
    capture.sourceId !== trialSourceId ||
    capture.kind !== 'news' ||
    capture.url !== trialFeedUrl ||
    capture.approval !== approval
  )
    throw new CollectionError('policy-changed');
  if (capture.contentType.split(';')[0]?.trim() !== 'application/rss+xml')
    throw new CollectionError('invalid-content-type');
  const parsed = scanXmlEntries(
    capture.content,
    { limits: DEFAULT_LIMITS },
    true,
  );
  if (
    parsed.root !== 'rss' ||
    parsed.rootUri !== '' ||
    parsed.entries.length !== 1 ||
    parsed.total !== 1 ||
    parsed.entries[0]?.name !== 'item' ||
    parsed.entries[0].uri !== '' ||
    parsed.truncated ||
    parsed.next !== null
  )
    throw new CollectionError('parse-error');
  return { id, parsedItems: parsed.entries.length };
}
