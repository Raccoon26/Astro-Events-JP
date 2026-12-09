import { CollectionError } from '../collection/types';
import { trialRss } from './trial-endpoint';

export function verifyTrialRss(text: string) {
  if (text !== trialRss) throw new CollectionError('parse-error');
}
