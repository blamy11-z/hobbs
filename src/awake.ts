import { spawn } from 'node:child_process';

// 2147483649 is ES_CONTINUOUS | ES_SYSTEM_REQUIRED; in decimal because PowerShell 5 reads the hex form as negative.
const WINDOWS = (pid: number) => `
$api = Add-Type -Name Power -Namespace Hobbs -PassThru -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
[void]$api::SetThreadExecutionState([uint32]2147483649)
Wait-Process -Id ${pid}`;

// Every helper ends by itself when Hobbs dies, so a killed shift does not leave the computer awake for good.
export function awakeCommand(platform: NodeJS.Platform, pid: number): [string, string[]] | undefined {
  if (platform === 'win32') return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS(pid)]];
  if (platform === 'darwin') return ['caffeinate', ['-i', '-w', String(pid)]];
  if (platform === 'linux') {
    return ['systemd-inhibit', ['--what=idle:sleep', '--who=hobbs', '--why=night shift', 'tail', `--pid=${pid}`, '-f', '/dev/null']];
  }
  return undefined;
}

export function keepAwake(): () => void {
  const command = awakeCommand(process.platform, process.pid);
  if (!command) return () => {};
  try {
    const child = spawn(command[0], command[1], { stdio: 'ignore', shell: false, windowsHide: true });
    // Sleeping early is a lesser loss than a shift that refuses to start.
    child.on('error', () => {});
    child.unref();
    return () => { child.kill(); };
  } catch {
    return () => {};
  }
}
