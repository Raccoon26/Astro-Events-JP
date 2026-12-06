import { digest } from '../../src/collection/text';
import { workshop } from '../../src/editorial/api';
import { EditorialStudio } from '../../src/editorial/studio';
import { ScienceTelegram } from '../../src/editorial/telegram';
import { FakeNotificationWire } from '../../src/notifications/fake';
import { harnessData, observation } from './fixtures';

export async function openFixture(
  db: D1Database,
  operator: string,
  all = true,
) {
  const environment = await harnessData(db, all);
  const studio = new EditorialStudio(
    db,
    environment.catalog,
    () => observation(environment.clock()),
    environment.clock,
  );
  const delivery = new ScienceTelegram(studio);
  const simulator = new FakeNotificationWire();
  const operatorHash = await digest(operator);
  return {
    studio,
    delivery,
    simulator,
    ...environment,
    request: (request: Request) =>
      workshop(request, { studio, delivery, simulator, operatorHash }),
  };
}
export { observation, sample, seedOne, seedTime } from './fixtures';
export { EditorialStudio, FakeNotificationWire, ScienceTelegram };
