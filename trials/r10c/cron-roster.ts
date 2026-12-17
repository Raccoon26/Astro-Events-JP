// Keep even a full inventory below Workers Free's subrequest limit.
export const maxMeteredWorkers = 40;

export function isWorkerRoster(names: unknown): names is string[] {
  return (
    Array.isArray(names) &&
    names.length > 0 &&
    names.length <= maxMeteredWorkers &&
    names.every(
      (name, i) =>
        typeof name === 'string' &&
        /^[a-z0-9_-]{1,64}$/i.test(name) &&
        (i === 0 || names[i - 1] < name),
    )
  );
}
