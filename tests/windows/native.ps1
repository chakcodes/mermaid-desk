param([string]$Action, [int]$AppProcess, [string]$Path)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Only run on a disposable GitHub-hosted Windows runner.'
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
if ($Action -eq 'clipboard') {
    for ($i = 0; $i -lt 24; $i++) {
        $image = [System.Windows.Forms.Clipboard]::GetImage()
        if ($image) {
            $image.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
            $image.Dispose()
            Write-Output 'Windows Forms read an image from the system clipboard.'
            exit 0
        }
        Start-Sleep -Milliseconds 250
    }
    throw 'No new image found in Windows clipboard'
}
if ($Action -ne 'choose') { throw 'Unknown action' }
# Accept only the real window owned by the verified packaged application.
$target = Get-Process -Id $AppProcess
if ($target.ProcessName -ne 'Mermaid Desk') {
    throw "Expected packaged Electron main process, got $($target.ProcessName)"
}
if ([IO.Path]::GetDirectoryName($Path) -ne (Resolve-Path 'results').Path -or (Test-Path -LiteralPath $Path)) {
    throw 'Expected a new output file inside results'
}


Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class SaveDialog {
    delegate bool Visit(IntPtr window, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit fn, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr owner, Visit fn, IntPtr param);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder text, int len);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    public static IntPtr Form, Edit, Save;
    static string Name(IntPtr hwnd) {
        var buf = new StringBuilder(128);
        GetClassName(hwnd, buf, buf.Capacity);
        return buf.ToString();
    }
    public static string Inspect(int pid, string path) {
        var found = new List<string>();
        IntPtr form=IntPtr.Zero;
        EnumWindows(delegate(IntPtr h,IntPtr arg) {
            int owner;
            GetWindowThreadProcessId(h,out owner);
            if (owner==pid && IsWindowVisible(h)) {
                found.Add(Name(h));
                if(Name(h)=="#32770") form=h;
            }
            return true;
        },IntPtr.Zero);
        if(form==IntPtr.Zero) return "Top-level windows: " + String.Join(",",found);
        IntPtr edit=IntPtr.Zero,save=IntPtr.Zero;
        EnumChildWindows(form, delegate(IntPtr h, IntPtr arg) {
            var name=Name(h);
            var id=GetDlgCtrlID(h);
            if(!IsWindowVisible(h)) return true;
            if(name=="Edit" || name=="Button") found.Add(name+"("+id+")");
            if(name=="Edit" && id==1001) edit=h;
            if(name=="Button" && id==1) save=h;
            return true;
        },IntPtr.Zero);
        if(edit==IntPtr.Zero || save==IntPtr.Zero) return "Controls: " + String.Join(",",found);
        Form=form; Edit=edit; Save=save;
        return "Ready";
    }
    [DllImport("user32.dll",CharSet=CharSet.Unicode,EntryPoint="SendMessageW",ExactSpelling=true)]
    static extern IntPtr ReadMessage(IntPtr hwnd, uint msg, IntPtr w, StringBuilder l);
    public static string ReadName() {
        var result = new StringBuilder(1024);
        ReadMessage(Edit,0x000D,new IntPtr(result.Capacity),result);
        return result.ToString();
    }
    public static void Confirm(int attempt) {
        if (attempt==0) PostMessage(Form,0x0111,new IntPtr(1),Save);
        if (attempt==1) {
            PostMessage(Edit,0x0100,new IntPtr(13),IntPtr.Zero);
            PostMessage(Edit,0x0101,new IntPtr(13),IntPtr.Zero);
        }
        if (attempt==2) PostMessage(Save,0x00F5,IntPtr.Zero,IntPtr.Zero);
    }
}
'@
for ($i=0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 250
    $state = [SaveDialog]::Inspect($AppProcess,$Path)
    if ($state -eq 'Ready') {
        Start-Sleep -Milliseconds 800
        Write-Output ("Initial name: " + [SaveDialog]::ReadName())
        for ($try=0; $try -lt 3; $try++) {
            $read = [SaveDialog]::ReadName()
            if ($read -ne [IO.Path]::GetFileNameWithoutExtension($Path) -and $read -ne [IO.Path]::GetFileName($Path)) {
                throw "Unexpected suggested name: $read"
            }
            [SaveDialog]::Confirm($try)
            Start-Sleep -Milliseconds 1200
            if ((Test-Path -LiteralPath $Path) -or [SaveDialog]::Inspect($AppProcess,$Path) -ne 'Ready') {
                Write-Output "Windows Save As submitted with method $try"
                exit 0
            }
        }
        throw 'Save dialog remained open'
    }
}
throw $state
