// Rule 43t: the date and the timer that next re-checks it come from one reading of the clock. Read twice, a check a
// millisecond before midnight kept yesterday's date and set its timer for the midnight after next: a whole day stale.
jest.mock('react-native', () => ({ AppState: { addEventListener: () => ({ remove: () => {} }) } }));

const RealDate = Date;

it('a check just before midnight re-checks again just after it', () => {
  const base = new RealDate();
  const midnight = new RealDate(base.getFullYear(), base.getMonth(), base.getDate() + 1).getTime();
  let t = midnight - 2; // the module reads the clock once on load; the check itself starts a millisecond before midnight
  class Stepping extends RealDate {
    constructor(...a: ConstructorParameters<typeof Date>) {
      if (a.length) super(...a);
      else super(t++); // every reading of the clock is a millisecond later
    }
    static now() { return t; }
  }
  const delays: number[] = [];
  const spy = jest.spyOn(global, 'setTimeout').mockImplementation(((_fn: () => void, ms?: number) => { delays.push(ms ?? 0); return 0; }) as typeof setTimeout);
  global.Date = Stepping as DateConstructor;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded under the stepping clock
    const clock = require('../clock') as typeof import('../clock');
    clock.watchDay(() => {});
  } finally {
    global.Date = RealDate;
    spy.mockRestore();
  }
  expect(delays.length).toBeGreaterThan(0);
  expect(Math.max(...delays)).toBeLessThan(5000);
});
