// Rule 42x: iOS shows a modal route in a window of its own, above the view that holds the app lock's cover. Every such
// route must draw the cover itself, or its contents show in the app switcher and above the locked screen.
import { readFileSync } from 'fs';
import { join } from 'path';

const app = join(__dirname, '..', '..', 'app');
const layout = readFileSync(join(app, '_layout.tsx'), 'utf8');
const own = /<Stack\.Screen\s+name="([^"]+)"[^>]*presentation:\s*'(modal|fullScreenModal|formSheet|transparentModal|containedModal|containedTransparentModal)'/g;
const routes = [...layout.matchAll(own)].map(m => m[1]);

describe('rule 42x: every route in a window of its own draws the lock cover', () => {
  it('finds the modal routes (so the scan itself is working)', () => {
    expect(routes).toEqual(expect.arrayContaining(['add', 'welcome']));
  });
  it.each(routes)('%s', name => {
    const src = readFileSync(join(app, `${name}.tsx`), 'utf8');
    const main = src.slice(src.indexOf('export default function'));
    const body = main.slice(0, main.indexOf('\n}') + 2);
    expect(body).toContain('<LockCover />');
  });
});
