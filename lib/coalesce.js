// Pure scheduling: at most one run of an async job per minMs, however often it is asked for, and none lost.
// Used by the mods' session-record watch (mods/pi-asks/state.js); clock and sleep are passed in.

/**
 * A trigger for `run`: a call while a run is waiting or going asks for one more after it (calls in a burst merge), and
 * run starts are at least minMs apart. Every call is followed by a run that starts after it. Resolves when the runs it
 * joined are done.
 * @param {() => Promise<void>} run @param {number} minMs @param {() => number} now @param {(ms: number) => Promise<void>} sleep
 * @returns {() => Promise<void>}
 */
export function coalesce(run, minMs, now, sleep) {
  let last = -Infinity;
  /** @type {Promise<void> | null} */
  let busy = null;
  let waiting = false;
  let again = false;
  const loop = async () => {
    try {
      do {
        again = false;
        waiting = true;
        const wait = last + minMs - now();
        if (wait > 0) await sleep(wait);
        waiting = false;
        last = now();
        await run();
      } while (again);
    } finally {
      busy = null;
      waiting = false;
    }
  };
  return () => {
    if (busy) {
      // A run that has not started yet will read the newer state: no second run needed.
      if (!waiting) again = true;
      return busy;
    }
    busy = loop();
    return busy;
  };
}

/** True when a watch batch holds only temp files (a writer's `*.tmp` before its rename): nothing to reload. @param {string[]} paths */
export const onlyTempPaths = (paths) => paths.length > 0 && paths.every((p) => p.endsWith(".tmp"));
