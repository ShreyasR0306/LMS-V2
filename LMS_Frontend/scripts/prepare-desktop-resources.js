import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const projectDir = path.resolve(frontendDir, '..')
const resourcesDir = path.join(frontendDir, 'src-tauri', 'resources')
const backendDir = path.join(projectDir, 'LMS_Backend')
const backendResourceDir = path.join(resourcesDir, 'lms-backend')
const databaseResourceDir = path.join(backendResourceDir, 'database')
const databaseSnapshot = path.join(databaseResourceDir, 'client-data.dump')
const shareableDatabaseDump = path.join(projectDir, '..', 'LMS v2 data.dump')
const pythonBackendDir = path.join(resourcesDir, 'lms-python-backend')
const suppliedPythonBackend = path.join(projectDir, '..', '..', 'LMS v2', 'Frontend', 'src-tauri', 'binaries', 'lms-backend.exe')
const require = createRequire(import.meta.url)
const { parse: parseDotEnv } = require(path.join(backendDir, 'node_modules', 'dotenv'))

for (const requiredPath of [
  path.join(backendDir, 'src', 'server.js'),
  path.join(backendDir, 'node_modules'),
  process.execPath,
]) {
  if (!existsSync(requiredPath)) {
    throw new Error(`Required client-package input is missing: ${requiredPath}`)
  }
}

if (!existsSync(suppliedPythonBackend)) {
  throw new Error(`Packaged LMS v2 Python backend is missing: ${suppliedPythonBackend}`)
}

const configCandidates = [
  process.env.LMS_CONFIG_PATH,
  path.join(process.env.APPDATA || '', 'com.prometrix.lms', '.env'),
  path.join(backendDir, '.env'),
].filter(Boolean)
const databaseConfigPath = configCandidates.find((candidate) => existsSync(candidate))
if (!databaseConfigPath) {
  throw new Error('Client database export requires the configured LMS PostgreSQL settings.')
}

const databaseConfig = parseDotEnv(readFileSync(databaseConfigPath, 'utf8'))
const databaseHost = databaseConfig.PGHOST || '127.0.0.1'
if (!['localhost', '127.0.0.1', '::1'].includes(databaseHost)) {
  throw new Error('Client database export only supports the local PostgreSQL database.')
}

const programFiles = process.env.ProgramFiles || 'C:\\Program Files'
const pgDumpCandidates = [
  process.env.PG_DUMP_PATH,
  path.join(programFiles, 'PostgreSQL', '17', 'bin', 'pg_dump.exe'),
  path.join(programFiles, 'PostgreSQL', '16', 'bin', 'pg_dump.exe'),
].filter(Boolean)
const pgDump = pgDumpCandidates.find((candidate) => existsSync(candidate))
if (!pgDump) {
  throw new Error('Could not find PostgreSQL pg_dump.exe (versions 17 or 16) to export client data.')
}

rmSync(resourcesDir, { recursive: true, force: true })
mkdirSync(backendResourceDir, { recursive: true })
cpSync(path.join(backendDir, 'src'), path.join(backendResourceDir, 'src'), {
  recursive: true,
})
writeFileSync(
  path.join(backendResourceDir, 'package.json'),
  `${JSON.stringify({ private: true, type: 'commonjs' }, null, 2)}\n`,
)
cpSync(path.join(backendDir, 'node_modules'), path.join(backendResourceDir, 'node_modules'), {
  recursive: true,
  dereference: true,
  filter: (source) => !source.split(path.sep).includes('.bin'),
})
cpSync(process.execPath, path.join(resourcesDir, 'node.exe'))

mkdirSync(databaseResourceDir, { recursive: true })
const dumpResult = spawnSync(pgDump, [
  '--format=custom',
  '--no-owner',
  '--no-acl',
  '--no-password',
  `--host=${databaseHost}`,
  `--port=${databaseConfig.PGPORT || '5432'}`,
  `--username=${databaseConfig.PGUSER || 'postgres'}`,
  `--dbname=${databaseConfig.PGDATABASE || 'LMS'}`,
  `--file=${databaseSnapshot}`,
], {
  env: { ...process.env, PGPASSWORD: databaseConfig.PGPASSWORD || '' },
  stdio: 'inherit',
  windowsHide: true,
})
if (dumpResult.error || dumpResult.status !== 0) {
  rmSync(databaseSnapshot, { force: true })
  throw dumpResult.error || new Error(`PostgreSQL client database export failed with exit code ${dumpResult.status}.`)
}
if (!statSync(databaseSnapshot).size) {
  rmSync(databaseSnapshot, { force: true })
  throw new Error('PostgreSQL client database export produced an empty archive.')
}

const listResult = spawnSync(path.join(path.dirname(pgDump), 'pg_restore.exe'), [
  '--list',
  databaseSnapshot,
], { stdio: 'ignore', windowsHide: true })
if (listResult.error || listResult.status !== 0) {
  rmSync(databaseSnapshot, { force: true })
  throw listResult.error || new Error('PostgreSQL client database archive could not be verified.')
}
cpSync(databaseSnapshot, shareableDatabaseDump)

mkdirSync(pythonBackendDir, { recursive: true })
cpSync(suppliedPythonBackend, path.join(pythonBackendDir, 'lms-backend.exe'))

console.log(`Staged Node API, LMS v2 Python API, and live PostgreSQL snapshot in ${resourcesDir}`)
console.log(`Saved shareable database dump to ${shareableDatabaseDump}`)
