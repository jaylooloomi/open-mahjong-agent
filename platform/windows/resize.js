// @ts-check
/**
 * 把遊戲視窗的內容區調成指定大小（座標、樣板都是在固定大小量的）。
 * 用 Win32 GetWindowRect／SetWindowPos：外框大小＝目前外框＋（目標內容區－目前內容區），調完再截一次確認，最多試 3 次。
 */
import { execFileSync } from 'node:child_process';

/** @param {number} hwnd @param {number} dw @param {number} dh */
function grow(hwnd, dw, dh) {
  const ps = `Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool GetWindowRect(System.IntPtr h, out RECT r); [DllImport("user32.dll")] public static extern bool SetWindowPos(System.IntPtr h, System.IntPtr a, int x, int y, int cx, int cy, uint f); [DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c); public struct RECT { public int L, T, R, B; }';
$h = [System.IntPtr]${hwnd}; [W.U]::ShowWindow($h, 9) | Out-Null; $r = New-Object W.U+RECT; [W.U]::GetWindowRect($h, [ref]$r) | Out-Null;
[W.U]::SetWindowPos($h, [System.IntPtr]::Zero, 0, 0, ($r.R - $r.L + ${dw}), ($r.B - $r.T + ${dh}), 0x0016) | Out-Null`;
  execFileSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'ignore' });
}

/** @param {import('./screen.js').Screen} screen @param {number} hwnd @param {{width:number, height:number}} size @param {(text:string) => void} [log] @returns {Promise<boolean>} */
export async function fitWindow(screen, hwnd, { width, height }, log = console.log) {
  for (let i = 0; ; i++) {
    const { client } = await screen.captureWindow(hwnd);
    if (client.w === width && client.h === height) { if (i) log(`視窗已調成 ${width}×${height}`); return true; }
    if (i === 3) { log(`視窗調不到 ${width}×${height}（現在 ${client.w}×${client.h}）：請確認視窗沒有最大化、瀏覽器縮放 100%`); return false; }
    log(`視窗內容區 ${client.w}×${client.h}，調成 ${width}×${height}`);
    grow(hwnd, width - client.w, height - client.h);
    await new Promise((r) => setTimeout(r, 800));
  }
}
