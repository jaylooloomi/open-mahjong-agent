// 複製按鈕
const button = document.querySelector('[data-copy]'), prompt = document.getElementById('prompt');
if (navigator.clipboard) {
  const label = button.textContent;
  button.setAttribute('aria-live', 'polite');
  button.hidden = false;
  button.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(prompt.textContent.trim()); button.textContent = button.dataset.done; } catch { button.textContent = button.dataset.fail; }
    setTimeout(() => { button.textContent = label; }, 2500);
  });
}
// 捲到才播、離開就停；系統設定減少動態時只給播放鈕
const loop = document.querySelector('[data-loop]');
if (matchMedia('(prefers-reduced-motion: reduce)').matches) loop.controls = true;
else new IntersectionObserver(([e]) => { if (e.isIntersecting) loop.play().catch(() => { loop.controls = true; }); else loop.pause(); }, { threshold: 0.3 }).observe(loop);
