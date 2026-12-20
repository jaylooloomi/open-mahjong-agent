# 常駐截圖程序（由 scripts/assist/screen.js 啟動）。
# stdin 每行一個指令：
#   screen                  → 印出虛擬螢幕範圍「x y w h」（實體像素）
#   cap x y w h 檔案        → 截螢幕 (x,y,w,h)，寫成 BGRA 原始像素（每列 w*4 bytes，無檔頭）到檔案，印出「ok」
#   find 標題               → 找標題含這段文字、看得見的視窗，印出 hwnd（找不到印 0）
#   wcap hwnd 檔案          → 用 PrintWindow 截那個視窗的內容區（被別的視窗蓋住也截得到），
#                             印出「x y w h」：內容區在螢幕上的位置與大小；最小化或已關閉印 err
#   quit                    → 結束
# 行程設成 DPI aware：座標一律是實體像素，不受 Windows 顯示縮放影響。
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
public static class OmgCap {
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  public static void Aware() {
    try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return; } catch {}
    try { SetProcessDPIAware(); } catch {}
  }
  static void Save(Bitmap bmp, string path) {
    int w = bmp.Width, h = bmp.Height;
    var d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
    var buf = new byte[w * h * 4];
    for (int r = 0; r < h; r++) Marshal.Copy(d.Scan0 + r * d.Stride, buf, r * w * 4, w * 4);
    bmp.UnlockBits(d);
    System.IO.File.WriteAllBytes(path, buf);
  }
  public static void Cap(int x, int y, int w, int h, string path) {
    using (var bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb)) {
      using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(x, y, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
      Save(bmp, path);
    }
  }
  public static long Find(string title) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(512);
      GetWindowText(h, sb, 512);
      if (sb.ToString().Contains(title)) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found.ToInt64();
  }
  public static string WinCap(long hwnd, string path) {
    var h = new IntPtr(hwnd);
    if (!IsWindow(h)) return "err gone";
    if (IsIconic(h)) return "err minimized";
    RECT rc; GetClientRect(h, out rc);
    int w = rc.R - rc.L, ht = rc.B - rc.T;
    if (w <= 0 || ht <= 0) return "err empty";
    var p = new POINT(); ClientToScreen(h, ref p);
    using (var bmp = new Bitmap(w, ht, PixelFormat.Format32bppArgb)) {
      using (var g = Graphics.FromImage(bmp)) {
        var dc = g.GetHdc();
        PrintWindow(h, dc, 1 | 2); // PW_CLIENTONLY | PW_RENDERFULLCONTENT（瀏覽器的 GPU 畫面也截得到）
        g.ReleaseHdc(dc);
      }
      Save(bmp, path);
    }
    return p.X + " " + p.Y + " " + w + " " + ht;
  }
}
'@ -ReferencedAssemblies System.Drawing
[OmgCap]::Aware()
[Console]::Out.WriteLine('ready')
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line -or $line -eq 'quit') { break }
  try {
    $p = $line.Split(' ', 6)
    if ($p[0] -eq 'screen') {
      $v = [System.Windows.Forms.SystemInformation]::VirtualScreen
      [Console]::Out.WriteLine("$($v.X) $($v.Y) $($v.Width) $($v.Height)")
    } elseif ($p[0] -eq 'cap') {
      [OmgCap]::Cap([int]$p[1], [int]$p[2], [int]$p[3], [int]$p[4], $p[5])
      [Console]::Out.WriteLine('ok')
    } elseif ($p[0] -eq 'find') {
      [Console]::Out.WriteLine([OmgCap]::Find($line.Substring(5)))
    } elseif ($p[0] -eq 'wcap') {
      [Console]::Out.WriteLine([OmgCap]::WinCap([long]$p[1], $line.Substring($p[0].Length + $p[1].Length + 2)))
    } else { [Console]::Out.WriteLine("err unknown") }
  } catch { [Console]::Out.WriteLine("err $($_.Exception.Message -replace '\s+', ' ')") }
}
