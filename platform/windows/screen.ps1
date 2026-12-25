# 常駐截圖程序（由 platform/windows/screen.js 啟動）。
# stdin 每行一個指令：
#   find 標題               → 找標題含這段文字、看得見的視窗，印出 hwnd（找不到印 0）
#   pick hwnd 標題          → 找標題以這段文字開頭的視窗（搜尋結果頁不算）：hwnd 那個還符合就回它，否則回標題最短的，都沒有印 0
#   wcap hwnd 檔案          → 用 PrintWindow 截那個視窗的內容區（被別的視窗蓋住也截得到），
#                             寫成 BGRA 原始像素（每列 w*4 bytes，無檔頭）到檔案，印出「x y w h」：內容區在螢幕上的位置與大小；最小化或已關閉印 err
#   click hwnd x y [標題]   → 在視窗內容區的 (x,y)（實體像素，相對內容區左上角）點一下滑鼠左鍵，印出「ok」。
#                             用 PostMessage 送進視窗，不動到你的滑鼠，視窗被蓋住也點得到；
#                             有寫標題時，視窗標題不是以它開頭（分頁被切走）就不點，印 err title
#   wheel hwnd x y 格數 [標題] → 在視窗內容區的 (x,y) 轉滾輪（負的往下），送訊息進視窗、不動到你的滑鼠，印出「ok」
#   args hwnd               → 開那個視窗的程式的完整指令列（看它是用什麼設定開的），查不到印空的一行
#   list                    → 看得見的瀏覽器視窗，每個印「hwnd pid 標題的base64」，用 ; 隔開
#   close hwnd              → 請那個視窗關掉（跟按 X 一樣），印出「ok」
#   quit                    → 結束
# 行程設成 DPI aware：座標一律是實體像素，不受 Windows 顯示縮放影響。
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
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
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr ChildWindowFromPointEx(IntPtr h, POINT p, uint flags);
  [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static long Pid(long hwnd) { uint pid; GetWindowThreadProcessId(new IntPtr(hwnd), out pid); return pid; }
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
  // 螢幕上這塊區域（中心與四角往內一點）有幾個點最上面是這個視窗（0～5）：判斷遊戲畫面有沒有被別的視窗蓋住
  public static int Visible(long hwnd, int x, int y, int w, int h) {
    var target = GetAncestor(new IntPtr(hwnd), 2);
    int[][] pts = { new[] { x + w / 2, y + h / 2 }, new[] { x + w / 8, y + h / 8 }, new[] { x + w * 7 / 8, y + h / 8 }, new[] { x + w / 8, y + h * 7 / 8 }, new[] { x + w * 7 / 8, y + h * 7 / 8 } };
    int n = 0;
    foreach (var q in pts) {
      var p = new POINT { X = q[0], Y = q[1] };
      var top = WindowFromPoint(p);
      if (top != IntPtr.Zero && GetAncestor(top, 2) == target) n++;
    }
    return n;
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
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  public static string List() {
    var all = new StringBuilder();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (!c.ToString().StartsWith("Chrome_WidgetWin")) return true;
      if (all.Length > 0) all.Append(';');
      all.Append(h.ToInt64()).Append(' ').Append(Pid(h.ToInt64())).Append(' ').Append(Convert.ToBase64String(Encoding.UTF8.GetBytes(TitleOf(h))));
      return true;
    }, IntPtr.Zero);
    return all.ToString();
  }
  public static string Close(long hwnd) {
    var h = new IntPtr(hwnd);
    if (!IsWindow(h)) return "err gone";
    PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); // WM_CLOSE
    return "ok";
  }
  static string TitleOf(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512); return sb.ToString(); }
  static bool IsGame(string text, string title) { return text.StartsWith(title, StringComparison.Ordinal) && !text.Contains("搜尋") && !text.Contains("Search"); }
  // 上次選到的視窗的完整標題
  static string picked = null;
  public static long Pick(long prefer, string title) {
    IntPtr best = IntPtr.Zero; int len = int.MaxValue; string name = null; bool alive = false;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var text = TitleOf(h); bool same = h.ToInt64() == prefer;
      if (same) alive = true;
      if (!IsGame(text, title)) return true;
      if (same) { best = h; name = text; return false; }
      if (text.Length < len) { best = h; len = text.Length; name = text; }
      return true;
    }, IntPtr.Zero);
    // 原本的視窗還開著、只是切到別的分頁：標題要完全一樣才算是同一個遊戲搬過去，不然寧可當作找不到
    if (alive && best.ToInt64() != prefer && picked != null && name != picked) return 0;
    if (best != IntPtr.Zero) picked = name;
    return best.ToInt64();
  }
  static IntPtr Lp(int x, int y) { return new IntPtr((y << 16) | (x & 0xFFFF)); }
  // 這個位置最深的子視窗（Chromium 的畫面在 Chrome_RenderWidgetHostHWND），座標換成它的內容區
  static IntPtr Deepest(IntPtr top, ref POINT cp) {
    var target = top;
    for (int i = 0; i < 8; i++) {
      var child = ChildWindowFromPointEx(target, cp, 0x1 | 0x4); // SKIPINVISIBLE | SKIPTRANSPARENT
      if (child == IntPtr.Zero || child == target) break;
      var sp = cp; ClientToScreen(target, ref sp);
      cp = sp; ScreenToClient(child, ref cp);
      target = child;
    }
    return target;
  }
  public static string Click(long hwnd, int x, int y, string title) {
    var top = new IntPtr(hwnd);
    if (!IsWindow(top)) return "err gone";
    if (title.Length > 0 && !IsGame(TitleOf(top), title)) return "err title";
    var cp = new POINT(); cp.X = x; cp.Y = y;
    var target = Deepest(top, ref cp);
    PostMessage(target, 0x0200, IntPtr.Zero, Lp(cp.X, cp.Y));              // WM_MOUSEMOVE
    System.Threading.Thread.Sleep(30);
    PostMessage(target, 0x0201, new IntPtr(1), Lp(cp.X, cp.Y));            // WM_LBUTTONDOWN
    System.Threading.Thread.Sleep(50);
    PostMessage(target, 0x0202, IntPtr.Zero, Lp(cp.X, cp.Y));              // WM_LBUTTONUP
    return "ok";
  }
  public static string Wheel(long hwnd, int x, int y, int notches, string title) {
    var top = new IntPtr(hwnd);
    if (!IsWindow(top)) return "err gone";
    if (title.Length > 0 && !IsGame(TitleOf(top), title)) return "err title";
    var p = new POINT(); p.X = x; p.Y = y;
    var target = Deepest(top, ref p);
    // 滾輪訊息的座標是螢幕座標
    var sp = new POINT(); sp.X = x; sp.Y = y; ClientToScreen(top, ref sp);
    for (int i = 0; i < Math.Abs(notches); i++) {
      PostMessage(target, 0x020A, new IntPtr((notches < 0 ? -120 : 120) << 16), Lp(sp.X, sp.Y)); // WM_MOUSEWHEEL
      System.Threading.Thread.Sleep(80);
    }
    return "ok";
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
    if ($p[0] -eq 'find') {
      [Console]::Out.WriteLine([OmgCap]::Find($line.Substring(5)))
    } elseif ($p[0] -eq 'pick') {
      [Console]::Out.WriteLine([OmgCap]::Pick([long]$p[1], $line.Substring($p[0].Length + $p[1].Length + 2)))
    } elseif ($p[0] -eq 'click') {
      # 標題裡可能有空白：第五段開始全部都是標題
      $q = $line.Split(' ', 5); $title = ''; if ($q.Length -ge 5) { $title = $q[4] }
      [Console]::Out.WriteLine([OmgCap]::Click([long]$q[1], [int]$q[2], [int]$q[3], $title))
    } elseif ($p[0] -eq 'wheel') {
      $title = ''; if ($p.Length -ge 6) { $title = $p[5] }
      [Console]::Out.WriteLine([OmgCap]::Wheel([long]$p[1], [int]$p[2], [int]$p[3], [int]$p[4], $title))
    } elseif ($p[0] -eq 'vis') {
      [Console]::Out.WriteLine([OmgCap]::Visible([long]$p[1], [int]$p[2], [int]$p[3], [int]$p[4], [int]$p[5]))
    } elseif ($p[0] -eq 'args') {
      $id = [OmgCap]::Pid([long]$p[1])
      [Console]::Out.WriteLine("$((Get-CimInstance Win32_Process -Filter "ProcessId=$id").CommandLine -replace '\s+', ' ')")
    } elseif ($p[0] -eq 'list') {
      [Console]::Out.WriteLine([OmgCap]::List())
    } elseif ($p[0] -eq 'close') {
      [Console]::Out.WriteLine([OmgCap]::Close([long]$p[1]))
    } elseif ($p[0] -eq 'wcap') {
      [Console]::Out.WriteLine([OmgCap]::WinCap([long]$p[1], $line.Substring($p[0].Length + $p[1].Length + 2)))
    } else { [Console]::Out.WriteLine("err unknown") }
  } catch { [Console]::Out.WriteLine("err $($_.Exception.Message -replace '\s+', ' ')") }
}
