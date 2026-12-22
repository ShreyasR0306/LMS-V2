import { copyFileSync, existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const targetDir = process.env.CARGO_TARGET_DIR
  ? path.join(process.env.CARGO_TARGET_DIR, 'release')
  : path.join(frontendDir, 'src-tauri', 'target', 'release')
const builtExe = path.join(targetDir, 'lms.exe')
const desktopCandidates = [
  path.join(os.homedir(), 'OneDrive', 'Desktop'),
  path.join(os.homedir(), 'Desktop'),
]
const desktop = desktopCandidates.find((candidate) => existsSync(candidate))

if (!existsSync(builtExe)) {
  throw new Error(`Tauri did not create the expected executable: ${builtExe}`)
}
if (!desktop) {
  throw new Error('Could not locate the Windows Desktop folder.')
}

const desktopExe = path.join(desktop, 'LMS.exe')
copyFileSync(builtExe, desktopExe)
console.log(`Desktop executable created: ${desktopExe}`)
