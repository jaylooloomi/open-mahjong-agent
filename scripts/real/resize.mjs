// 啟動時把遊戲視窗的內容區調成 1053×812（所有位置、樣板都是在這個大小量的）。
// 用 Win32 GetWindowRect/SetWindowPos：外框大小 = 目前外框 + (目標內容區 − 目前內容區)，調完再截一次確認，最多試 3 次。
import { execFileSync } from 'node:child_process';
export const TARGET = { w: 1053, h: 812 };
function setOuter(hwnd, dw, dh) {
  const ps = `Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool GetWindowRect(System.IntPtr h, out RECT r); [DllImport("user32.dll")] public static extern bool SetWindowPos(System.IntPtr h, System.IntPtr a, int x, int y, int cx, int cy, uint f); [DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c); public struct RECT { public int L, T, R, B; }';
$h = [System.IntPtr]${hwnd}; [W.U]::ShowWindow($h, 9) | Out-Null; $r = New-Object W.U+RECT; [W.U]::GetWindowRect($h, [ref]$r) | Out-Null;
[W.U]::SetWindowPos($h, [System.IntPtr]::Zero, 0, 0, ($r.R - $r.L + ${dw}), ($r.B - $r.T + ${dh}), 0x0016) | Out-Null`;
  execFileSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'ignore' });
}
export async function fitWindow(s, h, log = console.log) {
  for (let i = 0; i < 3; i++) {
    const { client } = await s.captureWindow(h);
    if (client.w === TARGET.w && client.h === TARGET.h) { if (i) log(`視窗已調成 ${TARGET.w}×${TARGET.h}`); return true; }
    log(`視窗內容區 ${client.w}×${client.h}，調成 ${TARGET.w}×${TARGET.h}`);
    setOuter(h, TARGET.w - client.w, TARGET.h - client.h);
    await new Promise((r) => setTimeout(r, 800));
  }
  const { client } = await s.captureWindow(h); const ok = client.w === TARGET.w && client.h === TARGET.h;
  if (!ok) log(`⚠ 視窗調不到 ${TARGET.w}×${TARGET.h}（現在 ${client.w}×${client.h}）：請確認視窗沒有最大化、瀏覽器縮放 100%`);
  return ok;
}
