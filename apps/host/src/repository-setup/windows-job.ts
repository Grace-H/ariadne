import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** The variable that carries the command to the launcher, away from quoting. */
const COMMAND_VAR = 'ARIADNE_SETUP_COMMAND';

/**
 * Windows loses the parent chain once a middle process exits, so a program
 * a setup command leaves running (an MSBuild or Gradle daemon, a dev
 * database) can't be found from the shell afterwards. The launcher puts
 * itself in a job object that ends every process in it when it closes,
 * then runs the command the way `spawn(..., { shell: true })` does. When
 * the command ends the launcher ends, and with it what the command left.
 */
const SCRIPT = `
$ProgressPreference = 'SilentlyContinue'
$command = $env:${COMMAND_VAR}
Remove-Item Env:${COMMAND_VAR}
$compiled = $true
try {
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class AriadneJob {
  [StructLayout(LayoutKind.Sequential)] struct Basic {
    public long PerProcessUserTimeLimit; public long PerJobUserTimeLimit;
    public uint LimitFlags; public UIntPtr MinimumWorkingSetSize;
    public UIntPtr MaximumWorkingSetSize; public uint ActiveProcessLimit;
    public UIntPtr Affinity; public uint PriorityClass; public uint SchedulingClass;
  }
  [StructLayout(LayoutKind.Sequential)] struct Io {
    public ulong a; public ulong b; public ulong c; public ulong d; public ulong e; public ulong f;
  }
  [StructLayout(LayoutKind.Sequential)] struct Extended {
    public Basic BasicLimitInformation; public Io IoInfo;
    public UIntPtr ProcessMemoryLimit; public UIntPtr JobMemoryLimit;
    public UIntPtr PeakProcessMemoryUsed; public UIntPtr PeakJobMemoryUsed;
  }
  [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr attributes, string name);
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Extended info, int size);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  static IntPtr job;
  public static int Run(string command) {
    try {
      job = CreateJobObject(IntPtr.Zero, null);
      Extended info = new Extended();
      info.BasicLimitInformation.LimitFlags = 0x2000;
      if (job != IntPtr.Zero
        && SetInformationJobObject(job, 9, ref info, Marshal.SizeOf(typeof(Extended))))
        AssignProcessToJobObject(job, Process.GetCurrentProcess().Handle);
    } catch (Exception) { }
    ProcessStartInfo start = new ProcessStartInfo(Environment.GetEnvironmentVariable("ComSpec") ?? "cmd.exe", "/d /s /c \\"" + command + "\\"");
    start.UseShellExecute = false;
    using (Process child = Process.Start(start)) {
      child.WaitForExit();
      return child.ExitCode;
    }
  }
}
'@
} catch { $compiled = $false }
if ($compiled) { exit [AriadneJob]::Run($command) }
# Without the job (the code could not be compiled) the command still runs.
$shell = $env:ComSpec
if (-not $shell) { $shell = 'cmd.exe' }
$start = New-Object System.Diagnostics.ProcessStartInfo($shell, ('/d /s /c "' + $command + '"'))
$start.UseShellExecute = $false
$child = [System.Diagnostics.Process]::Start($start)
$child.WaitForExit()
exit $child.ExitCode
`;

/** Where Windows PowerShell lives, or null when this computer has none. */
function powershell(): string | null {
  const root = process.env['SystemRoot'];
  if (!root) return null;
  const path = join(
    root,
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  return existsSync(path) ? path : null;
}

/** How to start a setup command on Windows inside a job object. */
interface Launcher {
  file: string;
  args: string[];
  /** Added to the command's environment. */
  env: Record<string, string>;
}

/**
 * The launcher for `command`, or null where PowerShell can't be found: the
 * command then runs in the plain shell, and the tree it leaves is only
 * reached while its shell still lives.
 */
export function jobLauncher(command: string): Launcher | null {
  const file = powershell();
  if (file === null) return null;
  return {
    file,
    args: [
      '-NoProfile',
      '-NonInteractive',
      '-NoLogo',
      '-OutputFormat',
      'Text',
      '-EncodedCommand',
      Buffer.from(SCRIPT, 'utf16le').toString('base64'),
    ],
    env: { [COMMAND_VAR]: command },
  };
}
