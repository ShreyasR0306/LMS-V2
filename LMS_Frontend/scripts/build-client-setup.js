import { existsSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(frontendDir, '..', '..')
const targetDir = process.env.CARGO_TARGET_DIR
  ? path.join(process.env.CARGO_TARGET_DIR, 'release')
  : path.join(frontendDir, 'src-tauri', 'target', 'release')
const builtExe = path.join(targetDir, 'lms.exe')
const installerExe = path.join(repoRoot, 'LMS v2.exe')
const postgresInstaller = path.join(repoRoot, 'postgresql-17.11-5-windows-x64.exe')
const installerScript = path.join(frontendDir, 'installer', 'LMS_Setup.iss')
const databaseSnapshot = path.join(frontendDir, 'src-tauri', 'resources', 'lms-backend', 'database', 'client-data.dump')
const innoCompilerCandidates = [
  path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Inno Setup 6', 'ISCC.exe'),
  path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Inno Setup 6', 'ISCC.exe'),
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
]
const innoCompiler = innoCompilerCandidates.find((candidate) => existsSync(candidate))

for (const requiredFile of [builtExe, postgresInstaller, installerScript, databaseSnapshot]) {
  if (!existsSync(requiredFile)) {
    throw new Error(`Client installer input is missing: ${requiredFile}`)
  }
}
if (!innoCompiler) {
  throw new Error('Inno Setup compiler (ISCC.exe) was not found.')
}

const result = spawnSync(innoCompiler, [
  '/Qp',
  `-DAppExe=${builtExe}`,
  `-DResourcesDir=${path.join(frontendDir, 'src-tauri', 'resources')}`,
  `-DPostgresInstaller=${postgresInstaller}`,
  `-DOutputDir=${repoRoot}`,
  installerScript,
], { cwd: frontendDir, stdio: 'inherit' })

if (result.error) throw result.error
if (result.status !== 0) {
  throw new Error(`Inno Setup compiler failed with exit code ${result.status}.`)
}
if (!existsSync(installerExe)) {
  throw new Error(`Inno Setup did not create the expected installer: ${installerExe}`)
}

console.log(`Shareable offline installer created: ${installerExe}`)
