const out = [];
for (let h = 1; h <= 31; h++) {
  const m = await import(new URL(`../../src/core/taiwan/scripts/video-hand${h}.js`, import.meta.url).href);
  const S = Object.values(m)[0];
  let ready = false, prev = null;
  for (const s of S.steps) {
    const [at, seat, verb, arg, motion] = s;
    if (seat === 0 && (verb === 'discard' || verb === 'discardReady')) {
      out.push({ h, at, verb, tile: arg, ready, prev, has: !!(motion?.dragPath || motion?.pick != null), putBack: !!motion?.putBack });
      if (verb === 'discardReady') ready = true;
    }
    prev = at;
  }
}
console.log(JSON.stringify(out));
