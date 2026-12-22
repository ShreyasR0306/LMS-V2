# LMS Desktop and Client Installer (Windows)

The desktop app uses the React interface from `http://localhost:5173`. Its
release executable starts the packaged Node API, which connects to PostgreSQL
using per-user settings created by the installer.

## Build the shareable setup

Install Node.js, Rust with the MSVC toolchain, Inno Setup 6, and the Windows
desktop build prerequisites. Download the official PostgreSQL 17.11-5 x64
offline installer from EDB and verify its SHA-256 before placing it in the
repository root as `postgresql-17.11-5-windows-x64.exe`:

`612c7f5400a003aaffa0372cb273eed52278f93c680ab911eb9cb2229e329072`

From `LMS_Frontend`, run:

```powershell
npm install
npm run build:desktop
```

The build stages the Node runtime and API without copying `.env`, builds the
Tauri interface, and creates `LMS_Setup.exe` in the repository root. The setup
includes an offline PostgreSQL installation option and creates a desktop
shortcut. The standalone `LMS.exe` is also copied to the repository root, but
the installer is the shareable package for a clean client computer.

## Install and configure

Setup offers two database options:

1. **Install the bundled local database.** The offline setup already contains
   the PostgreSQL installer and an LMS database snapshot, so no download or
   terminal commands are needed. Setup installs PostgreSQL, restores the
   snapshot, and starts LMS.
2. **Connect to an existing PostgreSQL server.** Enter the server host or IP,
   port, database, username, password, and LMS schema. This can be a database
   on the same computer or a reachable server on the client network. Setup
   tests the connection and verifies schema permissions before saving the
   settings. It does not replace existing database records with the bundled
   snapshot.

For an existing database, the configured account must be able to connect and
create/use the selected LMS schema. If LMS tables already exist, the account
must own those tables or be a PostgreSQL superuser so application startup can
apply schema migrations. If the bundled PostgreSQL installation is not
suitable for a computer, choose the existing-server option instead.

The sign-in screen supports self-registration. New accounts are saved in the
configured PostgreSQL database with a bcrypt-hashed password and administrator
access. Anyone who can reach the application/API can create an administrator,
so keep the installation and database accessible only to trusted people.

For the bundled option, setup creates the LMS database if necessary and
restores the snapshot. For either option, it writes the connection settings
and a unique JWT secret to the current Windows user's
`%APPDATA%\com.prometrix.lms\.env`. The PostgreSQL password is not compiled
into the application or installer source. Keep access to that per-user config
restricted to the client account. PostgreSQL data remains on the client
computer and is not removed by uninstalling LMS.

The desktop app reads its database settings from
`%APPDATA%\com.prometrix.lms\.env`, starts its packaged API on
`127.0.0.1:5000`, and stops that process when the app closes. The API accepts
browser requests only from the local development UI and the packaged Tauri
application. Its health
endpoint checks PostgreSQL connectivity. If the API cannot start, the app
remains open and shows a diagnostic message. API diagnostics are written to
`%APPDATA%\com.prometrix.lms\backend.log`.
