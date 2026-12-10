// The details card's hover state in main (E37), apart from Electron so a test can drive it.
// deps: payload(id) -> row | null, glanceVisible(), measure(payload) -> Promise<height> (may never settle),
//       show(payload, height, rowTop), hide(), now timers via setTimeout.
export function createHoverCard(deps, { closeMs = 200, measureMs = 400 } = {}) {
  let gen = 0;            // bumped by every hide, so a hover begun before it cannot show after it
  let cardId = null;
  let inside = false;
  let closeTimer = null;

  function hide() {
    gen++;
    clearTimeout(closeTimer);
    cardId = null;
    inside = false;
    deps.hide();
  }

  async function hover(id, rowTop) {
    if (!deps.glanceVisible()) return;
    clearTimeout(closeTimer);
    if (id === null || id === undefined) {
      closeTimer = setTimeout(() => { if (!inside) hide(); }, closeMs);
      return;
    }
    const mine = gen;
    const payload = await deps.payload(String(id));
    if (!payload || mine !== gen || !deps.glanceVisible()) return;
    cardId = payload.id;
    // A hidden page can park requestAnimationFrame for good; never wait on the page without a limit.
    let timer;
    const height = await Promise.race([
      Promise.resolve(deps.measure(payload)).catch(() => null),
      new Promise((r) => { timer = setTimeout(() => r(null), measureMs); }),
    ]);
    clearTimeout(timer);
    if (mine !== gen || cardId !== payload.id) return;
    deps.show(payload, height, Number(rowTop) || 0);
  }

  function pointer(isInside) {
    inside = Boolean(isInside);
    if (inside) clearTimeout(closeTimer);
    else if (cardId) closeTimer = setTimeout(() => { if (!inside) hide(); }, closeMs);
  }

  return { hover, pointer, hide, state: () => ({ cardId, inside, gen }) };
}
