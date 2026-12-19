// 畫面辨識收樣本用：貼到瀏覽器的開發者主控台（或用工具的 javascript 執行）跑在 dev.html 上。
// 伺服器要用 node scripts/serve.js --port 8791 --collect output/assist/samples 啟動（.claude/launch.json 的 sandbox-collect）。
//
// 你的座位由同一隻電腦代打（standard），所以會出現等你決定的畫面（動作列、放大圈）。
// 每 0.7 秒存一張（tag = idle）；每次等你決定時，先等 0.6 秒讓動畫停住再存一張（tag = prompt），然後照電腦的決定按。
// 截圖與標準答案在同一刻取：v.groundTruth() 是畫布上一次畫的場景（不是 session 的最新狀態，動畫中兩者不同）。
//
// 停止：window.__collect.stop = true
(async () => {
  const PREFIX = 'c4';   // 檔名前綴：每次收一批換一個
  const LIMIT = 3000;
  const { createBot } = await import('/src/ai/bots.js');
  const s = window.sandbox;
  const v = s.session.view;
  const canvas = v.canvas;
  s.newMatch({ seed: `${PREFIX}-${Date.now()}`, rounds: 4 });
  s.setAutoPlay(false);
  s.setSpeed(3);
  const bot = createBot('standard');
  const state = (window.__collect = { n: 0, stop: false, acts: 0, err: null });
  const snap = async (tag) => {
    const f = v.frame;
    if (!f) return;
    const gt = v.groundTruth();
    const meta = JSON.stringify({ w: canvas.width, h: canvas.height, gt, obs: f.observation, ui: f.ui, tag });
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const id = String(state.n++).padStart(4, '0');
    await fetch(`/__collect/${PREFIX}_${id}.png`, { method: 'POST', body: blob });
    await fetch(`/__collect/${PREFIX}_${id}.json`, { method: 'POST', body: meta });
  };
  let last = 0;
  while (!state.stop && state.n < LIMIT) {
    await new Promise((r) => setTimeout(r, 300));
    try {
      const st = s.getState();
      const obs = st.frame?.observation;
      if (st.status.waitingForHuman && obs?.request && obs.request.seat === obs.viewer) {
        await new Promise((r) => setTimeout(r, 600));
        await snap('prompt');
        const o2 = s.getState().frame.observation;
        if (o2.request) {
          s.act(bot.decide(o2, o2.request));
          state.acts++;
        }
        continue;
      }
      if (Date.now() - last > 700) {
        last = Date.now();
        await snap('idle');
      }
      if (st.status.waitingForHuman) s.act({ type: 'pass' });
    } catch (e) {
      state.err = String(e);
    }
  }
})();
