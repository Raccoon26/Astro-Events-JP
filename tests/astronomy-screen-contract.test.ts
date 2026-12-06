import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import design from '../design/v2/screen-manifest.json';

const matrix = readFileSync('docs/dev-r01/screen-contract.md', 'utf8');
const rows = matrix
  .split(/\r?\n/)
  .filter((line) => /^\| \[v[12]-[MA]\d{2} /.test(line));
function images(dir: string): string[] {
  return readdirSync(dir)
    .filter((n) => n.endsWith('.png') && !n.endsWith('-scroll.png'))
    .map((n) => dir + '/' + n)
    .sort();
}
describe('Hoshizora design traceability', () => {
  it.each([
    { version: 'v1', group: 'M', directory: 'design/screens', count: 32 },
    { version: 'v1', group: 'A', directory: 'design/admin', count: 4 },
    { version: 'v2', group: 'M', directory: 'design/v2/screens', count: 24 },
    { version: 'v2', group: 'A', directory: 'design/v2/admin', count: 8 },
  ])(
    'preserves $count $version $group screen contracts',
    ({ version, group, directory, count }) => {
      const selected = rows.filter((line) =>
        line.startsWith('| [' + version + '-' + group),
      );
      expect(selected).toHaveLength(count);
      const filePaths = selected.map((line, i) => {
        expect(
          line.startsWith(
            '| [' +
              version +
              '-' +
              group +
              String(i + 1).padStart(2, '0') +
              ' ',
          ),
        ).toBe(true);
        const [, screen, route, request, data, state] = line.split('|');
        expect(route?.trim()).toMatch(/^`\/[^\s`]+`$/);
        expect(request).toMatch(/(?:GET|POST|PATCH) \/v1\//);
        expect(data?.trim().length).toBeGreaterThan(6);
        expect(state?.trim().length).toBeGreaterThan(4);
        return screen?.match(/\]\(\.\.\/\.\.\/(design\/[^)]+\.png)\)/)?.[1];
      });
      expect(filePaths.sort()).toEqual(images(directory));
    },
  );
  it('binds each v2 image to the frozen design manifest route', () => {
    for (const [directory, screens] of [
      ['screens', design.mobile],
      ['admin', design.admin],
    ] as const) {
      for (const { id, route } of screens) {
        const matches = rows.filter((line) =>
          line.includes('/v2/' + directory + '/' + id + '.png)'),
        );
        expect(matches).toHaveLength(1);
        expect(matches[0]?.split('|')[2]?.trim()).toBe('`' + route + '`');
      }
    }
  });
});
