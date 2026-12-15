// The app's memory after the tours, and a leak tour (#1087): every view
// and a few pages opened and left over and over, garbage collected after
// each round. Memory that keeps growing round after round is a leak.
/* global requestAnimationFrame -- the function handed to `evaluate` runs in the app's window */
import { setTimeout as wait } from 'node:timers/promises';
import { steadyGrowth } from '../../apps/host/src/benchmark/growth.ts';
import {
  LEAK_VIEWS,
  MEASURED_ROUNDS,
  roundItem,
  roundPages,
  WARM_UP_ROUNDS,
} from '../../apps/host/src/benchmark/leak-views.ts';
import { hostMemoryMb, noteProcessMemory, processMemoryKb } from './app.mjs';
import { ROWS } from './database.mjs';
import { EDITOR, goHome, openPage, step } from './steps.mjs';
import { shown } from './window.mjs';

/** Rounds left out while caches fill and code is compiled. */
const WARM_UP = WARM_UP_ROUNDS;
/** Rounds measured after them: enough for `steadyGrowth`. */
const ROUNDS = MEASURED_ROUNDS;

/** The window's JavaScript heap in bytes, once its garbage is collected. */
async function windowHeap(session) {
  await session.send('HeapProfiler.collectGarbage');
  const { usedSize } = await session.send('Runtime.getHeapUsage');
  return usedSize;
}

/**
 * Each of the app's processes by kind (main, the window, GPU, utilities)
 * with a line each, their sum against `budgets.appMemoryMb`, and the
 * window's JavaScript heap against `budgets.windowHeapMb`. The host has its
 * own line.
 */
export async function appMemory({ app, window, report }, budgets) {
  await step(report, 'app.memory', 'app memory after the tour', async () => {
    const total = noteProcessMemory(
      report,
      await processMemoryKb(app),
      'app.memory',
      '',
    );
    report.amount(
      'app.memory',
      'app memory after the tour, every process but the host',
      total,
      budgets.appMemoryMb,
      'MB',
    );
    const session = await window.context().newCDPSession(window);
    try {
      report.amount(
        'window.heap',
        'window JavaScript heap after the tour, garbage collected',
        (await windowHeap(session)) / 1024 ** 2,
        budgets.windowHeapMb,
        'MB',
      );
    } finally {
      await session.detach();
    }
  });
}

/**
 * One round: every view, with another of its rows opened than the round
 * before, two pages no earlier round opened, the long page, the database,
 * then Home. Items that differ each round show a cache that keeps one
 * entry per item, which opening the same ones again would hide (#1481).
 */
async function round(window, seeded, at) {
  for (const { click, ready, item } of LEAK_VIEWS) {
    await window.click(click);
    await shown(window, ready);
    if (item) {
      const rows = window.locator(item);
      await rows.nth(roundItem(await rows.count(), at)).click();
      // Let its detail start loading before the view is left.
      await window.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => done())),
      );
    }
  }
  const [first, second] = roundPages(seeded.rotatingTitles, at);
  await openPage(window, first);
  await openPage(window, seeded.titles.longPage);
  await openPage(window, seeded.titles.database, { ready: ROWS });
  await openPage(window, second);
  await shown(window, EDITOR);
  await goHome(window);
}

/**
 * Opens and leaves every view and a few pages `WARM_UP + ROUNDS` times and
 * fails when the window's heap keeps growing by more than
 * `budgets.windowLeakKbPerRound` a round. The host's memory over the same
 * rounds is noted: its own leak check is in `pnpm check:slow`
 * (`benchmark/leak.test.ts`), and its resident memory moves with the
 * folder reads that may still run here.
 */
export async function leakTour(
  { app, window, report, hostPid },
  seeded,
  budgets,
) {
  await step(report, 'leak.window', 'window memory over rounds', async () => {
    const session = await window.context().newCDPSession(window);
    try {
      const heap = [];
      const host = [];
      const main = [];
      for (let at = 0; at < WARM_UP + ROUNDS; at++) {
        await round(window, seeded, at);
        // Let closed views finish their timers and late answers.
        await wait(200);
        heap.push(await windowHeap(session));
        host.push(hostMemoryMb(hostPid));
        main.push((await processMemoryKb(app)).get('Browser') ?? 0);
      }
      const growth = steadyGrowth(heap, WARM_UP);
      report.amount(
        'leak.window',
        `window heap growth per round of every view with a new row and two new pages each round, the long page and the database, over ${ROUNDS} rounds`,
        growth.perRound / 1024,
        budgets.windowLeakKbPerRound,
        'KB',
      );
      report.note(
        'leak.main',
        'main process memory growth per round of the same',
        steadyGrowth(main, WARM_UP).perRound,
        'KB',
      );
      if (host.every((each) => each !== undefined)) {
        report.note(
          'leak.host',
          'host memory growth per round of the same',
          steadyGrowth(host, WARM_UP).perRound * 1024,
          'KB',
        );
      }
    } finally {
      await session.detach();
    }
  });
}
