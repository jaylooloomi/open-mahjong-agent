# 建議視窗（由 platform/windows/overlay.js 啟動）：置頂、無邊框、透明、滑鼠點穿，而且不會被截圖截到。
# stdin 每行一個指令（座標都是螢幕實體像素）：
#   area x y w h                → 視窗蓋住的範圍（通常是畫布）
#   show x y w h<TAB>文字       → 在 (x,y,w,h) 畫框，旁邊寫文字；w=0 時只寫字（放在範圍左上）
#   clear                       → 清掉
#   quit                        → 結束
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
public class OmgOverlay : Form {
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr h, uint a);
  Rectangle box = Rectangle.Empty;
  string text = null;
  public static void Aware() {
    try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return; } catch {}
    try { SetProcessDPIAware(); } catch {}
  }
  public OmgOverlay() {
    FormBorderStyle = FormBorderStyle.None;
    ShowInTaskbar = false;
    TopMost = true;
    StartPosition = FormStartPosition.Manual;
    BackColor = Color.Magenta;
    TransparencyKey = Color.Magenta;
    DoubleBuffered = true;
    Bounds = new Rectangle(0, 0, 1, 1);
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get {
      var cp = base.CreateParams;
      cp.ExStyle |= 0x80000 | 0x20 | 0x80 | 0x08000000 | 0x8; // LAYERED | TRANSPARENT | TOOLWINDOW | NOACTIVATE | TOPMOST
      return cp;
    }
  }
  protected override void OnHandleCreated(EventArgs e) {
    base.OnHandleCreated(e);
    // WDA_EXCLUDEFROMCAPTURE：截圖看不到這個視窗（設 OMG_OVERLAY_VISIBLE=1 可關掉，方便除錯截圖）
    if (Environment.GetEnvironmentVariable("OMG_OVERLAY_VISIBLE") != "1") { try { SetWindowDisplayAffinity(Handle, 0x11); } catch {} }
  }
  public void Command(string line) {
    var tab = line.IndexOf('\t');
    var label = tab >= 0 ? line.Substring(tab + 1) : null;
    var p = (tab >= 0 ? line.Substring(0, tab) : line).Split(' ');
    if (p[0] == "area") {
      Bounds = new Rectangle(int.Parse(p[1]), int.Parse(p[2]), int.Parse(p[3]), int.Parse(p[4]));
    } else if (p[0] == "show") {
      box = new Rectangle(int.Parse(p[1]) - Left, int.Parse(p[2]) - Top, int.Parse(p[3]), int.Parse(p[4]));
      text = label;
    } else if (p[0] == "clear") {
      box = Rectangle.Empty; text = null;
    } else if (p[0] == "quit") {
      Close(); return;
    }
    Invalidate();
  }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics;
    g.SmoothingMode = SmoothingMode.None;
    int pen = Math.Max(3, Height / 180);
    if (box.Width > 0) {
      using (var p = new Pen(Color.FromArgb(255, 40, 40), pen)) g.DrawRectangle(p, box.X - pen, box.Y - pen, box.Width + 2 * pen, box.Height + 2 * pen);
      // 框中間畫一隻小手，像在點那張牌
      using (var f = new Font("Segoe UI Emoji", Math.Max(18, Math.Min(box.Width, box.Height) * 0.45f), GraphicsUnit.Pixel))
      using (var b = new SolidBrush(Color.FromArgb(255, 205, 160)))
      using (var o = new SolidBrush(Color.FromArgb(120, 70, 40))) {
        // 膚色的手，外面描一圈深棕色邊
        string hand = char.ConvertFromUtf32(0x1F446);
        var sz = g.MeasureString(hand, f);
        float hx = box.X + box.Width / 2f - sz.Width / 2, hy = box.Y + box.Height / 2f - sz.Height / 4;
        foreach (var d in new[] { new PointF(-2, 0), new PointF(2, 0), new PointF(0, -2), new PointF(0, 2) }) g.DrawString(hand, f, o, hx + d.X, hy + d.Y);
        g.DrawString(hand, f, b, hx, hy);
      }
    }
    if (!string.IsNullOrEmpty(text)) {
      using (var f = new Font("Microsoft JhengHei", Math.Max(12, Height / 28), FontStyle.Bold, GraphicsUnit.Pixel)) {
        var size = g.MeasureString(text, f);
        float w = size.Width + 16, h = size.Height + 8;
        float x, y;
        if (box.Width > 0) {
          x = Math.Max(0, Math.Min(Width - w, box.X + box.Width / 2f - w / 2));
          y = box.Y - pen - h - 6;
          if (y < 0) y = box.Bottom + pen + 6;
        } else { x = 8; y = Height * 0.12f; }
        using (var b = new SolidBrush(Color.FromArgb(20, 20, 24))) g.FillRectangle(b, x, y, w, h);
        using (var b = new SolidBrush(Color.FromArgb(255, 230, 80))) g.DrawString(text, f, b, x + 8, y + 4);
      }
    }
  }
  public static void Run() {
    Aware();
    Application.EnableVisualStyles();
    var form = new OmgOverlay();
    var reader = new Thread(() => {
      string line;
      while ((line = Console.In.ReadLine()) != null) {
        var l = line;
        try { form.Invoke((Action)(() => form.Command(l))); } catch {}
        if (l == "quit") return;
      }
      try { form.Invoke((Action)(() => form.Close())); } catch {}
    });
    reader.IsBackground = true;
    form.Shown += (s, e) => reader.Start();
    Console.Out.WriteLine("ready");
    Application.Run(form);
  }
}
'@ -ReferencedAssemblies System.Drawing, System.Windows.Forms
[OmgOverlay]::Run()
