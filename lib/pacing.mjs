/** One rolling window shared by all concurrent specialist requests. */
export function paced({
  send,
  wait,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const requests = [];
  let blockedUntil = 0,
    limit = 30;
  return async function invoke(...args) {
    for (let attempt = 0; ; attempt++) {
      while (true) {
        const time = now();
        while (requests.length && requests[0] + 61500 <= time) requests.shift();
        if (time >= blockedUntil && requests.length < limit) {
          requests.push(time);
          break;
        }
        const delay = Math.max(
          blockedUntil - time,
          requests.length >= limit
            ? requests[requests.length - limit] + 61500 - time
            : 0,
        );
        wait(Math.ceil(delay / 1000));
        await sleep(Math.min(delay, 1000));
      }
      wait(0);
      try {
        return await send(...args);
      } catch (e) {
        if (e.status !== 429) throw e;
        // An oversized burst can produce several refusals together. Back off
        // once for that burst, then respect the reduced rate for the session.
        const time = now();
        if (time >= blockedUntil)
          limit = limit === 30 ? 3 : Math.max(1, limit - 1);
        blockedUntil = Math.max(blockedUntil, time + 62000);
        if (attempt >= 2) throw e;
      }
    }
  };
}
