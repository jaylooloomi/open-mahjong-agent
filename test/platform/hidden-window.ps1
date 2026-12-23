# 測試用的隱藏視窗：不顯示、不搶焦點，把收到的滑鼠訊息印出來。父程序不在了、或兩分鐘後自己結束。
param([int]$Parent, [string]$Title)
$ErrorActionPreference = 'Stop'
$WarningPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -ReferencedAssemblies System.Windows.Forms @'
using System; using System.Windows.Forms;
public class Quiet : Form {
  protected override void WndProc(ref Message m) {
    long w = m.WParam.ToInt64(), l = m.LParam.ToInt64();
    string got = null;
    if (m.Msg == 0x201) got = "down " + (l & 0xffff) + " " + ((l >> 16) & 0xffff);
    if (m.Msg == 0x202) got = "up " + (l & 0xffff) + " " + ((l >> 16) & 0xffff);
    if (m.Msg == 0x20A) got = "wheel " + (short)((w >> 16) & 0xffff);
    if (got != null) { Console.Out.WriteLine(got); Console.Out.Flush(); return; }
    base.WndProc(ref m);
  }
}
'@
$form = New-Object Quiet
$form.Text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Title))
$form.ClientSize = New-Object System.Drawing.Size 400, 300
[Console]::Out.WriteLine("hwnd $($form.Handle.ToInt64())")
$until = [DateTime]::Now.AddMinutes(2)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 500
$timer.add_Tick({ if ([DateTime]::Now -gt $until -or -not (Get-Process -Id $Parent -ErrorAction SilentlyContinue)) { [System.Windows.Forms.Application]::ExitThread() } })
$timer.Start()
[System.Windows.Forms.Application]::Run()
