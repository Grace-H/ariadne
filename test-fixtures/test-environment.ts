import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';

/**
 * Tests run in one time zone and one locale, whatever the machine: the app
 * formats dates and numbers in the user's own (`toLocaleString()` with no
 * locale), so a test that expects "1,234.5" or "Dec 12" failed on a Belgian
 * Windows machine and passed on CI (#1485). A test about another zone stubs
 * `TZ` itself; a test about another locale passes it explicitly.
 *
 * Node takes `TZ` from the environment at any time, on every system. Its
 * default locale comes from `LANG` on Linux and macOS but from the account's
 * settings on Windows, so it is pinned here instead: every `Intl` service and
 * `toLocale…` call given no locale gets `TEST_LOCALE`.
 */
const TEST_TIME_ZONE = 'UTC';
const TEST_LOCALE = 'en-US';

process.env.TZ = TEST_TIME_ZONE;

/**
 * Windows hands out the temp folder by its short 8.3 name
 * (`C:\\Users\\RUNNER~1\\…` on GitHub's runners), while Git, a child
 * process's working folder and file watchers report the long one, so a test
 * that compares a path under it with one they report failed for no fault of
 * the code. Tests make their folders under the long name instead.
 */
if (process.platform === 'win32') {
  const long = realpathSync.native(tmpdir());
  process.env.TEMP = long;
  process.env.TMP = long;
}

const PINNED = Symbol.for('ariadne.testLocale');
const state = globalThis as { [PINNED]?: true };

/** `locales` as given, or the test locale when none was. */
function orTestLocale(args: unknown[]): unknown[] {
  return args[0] === undefined ? [TEST_LOCALE, ...args.slice(1)] : args;
}

/** A service that takes the test locale when called without one. */
function pinService<T extends object>(Service: T): T {
  return new Proxy(Service, {
    construct: (target, args, newTarget) =>
      Reflect.construct(
        target as new (...args: unknown[]) => object,
        orTestLocale(args),
        newTarget,
      ),
    apply: (target, self, args) =>
      Reflect.apply(
        target as (...args: unknown[]) => unknown,
        self,
        orTestLocale(args),
      ),
  });
}

/** A method whose first argument is `locales`. */
function pinMethod(owner: object, name: string, at = 0): void {
  const method = Reflect.get(owner, name) as (...args: unknown[]) => unknown;
  Object.defineProperty(owner, name, {
    value: function (this: unknown, ...args: unknown[]) {
      if (args[at] === undefined) args[at] = TEST_LOCALE;
      return method.apply(this, args);
    },
    writable: true,
    configurable: true,
  });
}

// Setup files run again before each test file in a shared worker: pin once.
if (!state[PINNED]) {
  state[PINNED] = true;
  for (const name of [
    'Collator',
    'DateTimeFormat',
    'ListFormat',
    'NumberFormat',
    'PluralRules',
    'RelativeTimeFormat',
    'Segmenter',
  ] as const) {
    Object.defineProperty(Intl, name, {
      value: pinService(Intl[name]),
      writable: true,
      configurable: true,
    });
  }
  for (const name of [
    'toLocaleString',
    'toLocaleDateString',
    'toLocaleTimeString',
  ])
    pinMethod(Date.prototype, name);
  pinMethod(Number.prototype, 'toLocaleString');
  pinMethod(BigInt.prototype, 'toLocaleString');
  pinMethod(String.prototype, 'localeCompare', 1);
}
