// A stand-in for a host that never reports ready and ignores SIGTERM, like
// one stuck in a loop. It records its pid in `$ARIADNE_DATA_DIR/pids`.
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { setInterval, setTimeout } from 'node:timers';

appendFileSync(join(process.env.ARIADNE_DATA_DIR, 'pids'), `${process.pid}\n`);
process.on('SIGTERM', () => {});
// A safety net so a failed test never leaves it running.
setTimeout(() => process.exit(0), 60_000);
setInterval(() => {}, 1000);
