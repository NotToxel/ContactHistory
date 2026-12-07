import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function findBrowserExecutable(): string {
  const override = process.env.BROWSER_EXECUTABLE;
  if (override) {
    if (existsSync(override)) return override;
    throw new Error('BROWSER_EXECUTABLE must point to an installed browser executable');
  }

  const roots = [
    process.env['ProgramFiles(x86)'],
    process.env.ProgramFiles,
    process.env.ProgramW6432,
    process.env.LOCALAPPDATA,
  ];
  const browserPaths = [
    'Microsoft/Edge/Application/msedge.exe',
    'Google/Chrome/Application/chrome.exe',
  ];
  for (const browserPath of browserPaths) {
    for (const root of roots) {
      if (!root) continue;
      const candidate = join(root, browserPath);
      if (existsSync(candidate)) return candidate;
    }
  }

  const executableNames =
    process.platform === 'win32'
      ? ['msedge.exe', 'chrome.exe', 'chromium.exe']
      : ['microsoft-edge', 'google-chrome', 'chromium', 'chromium-browser'];
  for (const name of executableNames) {
    const executable = Bun.which(name);
    if (executable) return executable;
  }

  throw new Error('Install Edge or Chrome, or set BROWSER_EXECUTABLE to a Chromium executable');
}
