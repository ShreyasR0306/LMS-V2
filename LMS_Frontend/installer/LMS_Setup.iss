#ifndef AppExe
  #define AppExe "..\..\..\LMS.exe"
#endif
#ifndef ResourcesDir
  #define ResourcesDir "..\src-tauri\resources"
#endif
#ifndef PostgresInstaller
  #define PostgresInstaller "..\..\..\postgresql-17.11-5-windows-x64.exe"
#endif
#ifndef OutputDir
  #define OutputDir "..\..\.."
#endif

[Setup]
AppId={{B2E1B099-153F-4A92-85C1-C848C56D5DB3}}
AppName=License Management System
AppVersion=1.0.0
AppPublisher=License Management System
DefaultDirName={autopf}\License Management System
DefaultGroupName=License Management System
OutputDir={#OutputDir}
OutputBaseFilename=LMS v2
SetupIconFile=..\src-tauri\icons\icon.ico
UninstallDisplayIcon={app}\LMS.exe
PrivilegesRequired=admin
ArchitecturesInstallIn64BitMode=x64
MinVersion=10.0
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
DisableProgramGroupPage=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional shortcuts:"; Flags: unchecked

[Files]
Source: "{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ResourcesDir}\*"; DestDir: "{app}\resources"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#PostgresInstaller}"; Flags: dontcopy

[Icons]
Name: "{autoprograms}\License Management System"; Filename: "{app}\LMS.exe"
Name: "{autodesktop}\License Management System"; Filename: "{app}\LMS.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\LMS.exe"; Description: "Launch License Management System"; Flags: postinstall nowait skipifsilent

[Code]
const
  DatabaseName = 'LMS';
  DatabasePort = '55432';
  DatabaseSchema = 'LMS_schema';
  PostgresServiceName = 'lms-postgresql-x64-17';
  DatabaseChoiceBundled = 0;
  DatabaseChoiceExisting = 1;
  ExistingHostIndex = 0;
  ExistingPortIndex = 1;
  ExistingDatabaseIndex = 2;
  ExistingUserIndex = 3;
  ExistingPasswordIndex = 4;
  ExistingSchemaIndex = 5;

var
  DatabaseSetupPage: TInputOptionWizardPage;
  ExistingDatabasePage: TInputQueryWizardPage;

function SetEnvironmentVariable(Name, Value: string): Boolean;
  external 'SetEnvironmentVariableW@kernel32.dll stdcall';

function CoCreateGuid(var Guid: TGuid): Longint;
  external 'CoCreateGuid@ole32.dll stdcall';

function ConfigPath: string;
begin
  Result := ExpandConstant('{userappdata}\com.prometrix.lms\.env');
end;

function ReadConfigValue(Key: string): string;
var
  Lines: TArrayOfString;
  Index: Integer;
  Prefix: string;
  Line: string;
begin
  Result := '';
  if not FileExists(ConfigPath()) then Exit;
  Lines := [];
  if not LoadStringsFromFile(ConfigPath(), Lines) then Exit;
  Prefix := Key + '=';
  for Index := 0 to GetArrayLength(Lines) - 1 do
  begin
    Line := Trim(Lines[Index]);
    if Copy(Line, 1, Length(Prefix)) = Prefix then
    begin
      Result := Trim(Copy(Line, Length(Prefix) + 1, Length(Line)));
      if (Length(Result) >= 2) and (Result[1] = '"') and
        (Result[Length(Result)] = '"') then
      begin
        Result := Copy(Result, 2, Length(Result) - 2);
        StringChangeEx(Result, '\"', '"', True);
        StringChangeEx(Result, '\\', '\', True);
      end;
      Exit;
    end;
  end;
end;

function UsesBundledPostgres: Boolean;
begin
  Result := (ReadConfigValue('PGHOST') = '127.0.0.1') and
    (ReadConfigValue('PGPORT') = DatabasePort) and
    (ReadConfigValue('PGDATABASE') = DatabaseName) and
    (ReadConfigValue('PGUSER') = 'postgres');
end;

function PostgresDirectory: string;
begin
  Result := ExpandConstant('{commonpf}\Prometrix\LMS\PostgreSQL');
end;

function PsqlPath: string;
begin
  Result := AddBackslash(PostgresDirectory()) + 'bin\psql.exe';
end;

function PgRestorePath: string;
begin
  Result := AddBackslash(PostgresDirectory()) + 'bin\pg_restore.exe';
end;

function PgIsReadyPath: string;
begin
  Result := AddBackslash(PostgresDirectory()) + 'bin\pg_isready.exe';
end;

function QuoteArgument(Value: string): string;
begin
  Result := '"' + Value + '"';
end;

function QuoteDotEnv(Value: string): string;
begin
  StringChangeEx(Value, '\', '\\', True);
  StringChangeEx(Value, '"', '\"', True);
  Result := '"' + Value + '"';
end;

function GenerateSecret: string;
var
  Guid: TGuid;
  Index: Integer;
begin
  Result := '';
  for Index := 1 to 4 do
  begin
    if CoCreateGuid(Guid) <> 0 then
      RaiseException('Windows could not generate a secure database password.');
    Result := Result + Format('%.8x%.4x%.4x%.2x%.2x%.2x%.2x%.2x%.2x%.2x%.2x', [Guid.D1, Guid.D2, Guid.D3,
      Guid.D4[0], Guid.D4[1], Guid.D4[2], Guid.D4[3], Guid.D4[4], Guid.D4[5], Guid.D4[6], Guid.D4[7]]);
  end;
end;

function StartPostgresService: Boolean;
var
  ExitCode: Integer;
begin
  Result := Exec(ExpandConstant('{sys}\sc.exe'),
    'start "' + PostgresServiceName + '"', '', SW_HIDE, ewWaitUntilTerminated, ExitCode);
end;

function WaitForPostgres: Boolean;
var
  Index: Integer;
  ExitCode: Integer;
begin
  Result := False;
  for Index := 1 to 60 do
  begin
    if Exec(PgIsReadyPath(), '-h 127.0.0.1 -p ' + DatabasePort + ' -t 2',
      '', SW_HIDE, ewWaitUntilTerminated, ExitCode) and (ExitCode = 0) then
    begin
      Result := True;
      Exit;
    end;
    Sleep(1000);
  end;
end;

function RunPsql(Parameters: string; var ExitCode: Integer): Boolean;
begin
  Result := Exec(PsqlPath(), Parameters, '', SW_HIDE, ewWaitUntilTerminated, ExitCode);
end;

function DatabaseExists(var Exists: Boolean): Boolean;
var
  ExitCode: Integer;
  OutputPath: string;
  Output: TArrayOfString;
  Parameters: string;
begin
  Exists := False;
  OutputPath := ExpandConstant('{tmp}\lms-database-check.txt');
  DeleteFile(OutputPath);
  Parameters := '-w -h 127.0.0.1 -p ' + DatabasePort +
    ' -U postgres -d postgres -t -A -o "' + OutputPath +
    '" -c "SELECT 1 FROM pg_database WHERE datname = ''' + DatabaseName + '''"';
  Result := RunPsql(Parameters, ExitCode) and (ExitCode = 0);
  if Result and FileExists(OutputPath) then
  begin
    Output := [];
    LoadStringsFromFile(OutputPath, Output);
    Exists := (GetArrayLength(Output) > 0) and (Trim(Output[0]) = '1');
  end;
  DeleteFile(OutputPath);
end;

function EnsureClientDatabase(Password: string; var ErrorMessage: string): Boolean;
var
  ExitCode: Integer;
  DatabaseAlreadyExists: Boolean;
  OutputPath: string;
  Output: TArrayOfString;
  Parameters: string;
  UserTableExists: Boolean;
  SnapshotPath: string;
begin
  Result := False;
  if not SetEnvironmentVariable('PGPASSWORD', Password) then
  begin
    ErrorMessage := 'Could not prepare PostgreSQL authentication for automatic database setup.';
    Exit;
  end;
  try
    StartPostgresService();
    if not WaitForPostgres() then
    begin
      ErrorMessage := 'The local PostgreSQL service did not become ready.';
      Exit;
    end;

    if not DatabaseExists(DatabaseAlreadyExists) then
    begin
      ErrorMessage := 'Could not connect to the local LMS PostgreSQL database.';
      Exit;
    end;

    if not DatabaseAlreadyExists then
    begin
      if not RunPsql('-w -h 127.0.0.1 -p ' + DatabasePort +
        ' -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE ' +
        DatabaseName + '"', ExitCode) or (ExitCode <> 0) then
      begin
        ErrorMessage := 'Could not create the local LMS database.';
        Exit;
      end;
    end;

    OutputPath := ExpandConstant('{tmp}\lms-user-table-check.txt');
    DeleteFile(OutputPath);
    Parameters := '-w -h 127.0.0.1 -p ' + DatabasePort +
      ' -U postgres -d "' + DatabaseName + '" -t -A -o "' + OutputPath +
      '" -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = ''LMS_schema'' AND table_name = ''users''"';
    if not RunPsql(Parameters, ExitCode) or (ExitCode <> 0) then
    begin
      ErrorMessage := 'Could not inspect the local LMS database before restoring its data.';
      Exit;
    end;
    Output := [];
    if FileExists(OutputPath) then LoadStringsFromFile(OutputPath, Output);
    DeleteFile(OutputPath);
    UserTableExists := (GetArrayLength(Output) > 0) and (Trim(Output[0]) = '1');

    if not UserTableExists then
    begin
      SnapshotPath := ExpandConstant('{app}\resources\lms-backend\database\client-data.dump');
      if not FileExists(SnapshotPath) then
      begin
        ErrorMessage := 'The installer is missing the approved LMS database snapshot.';
        Exit;
      end;
      Parameters := '--exit-on-error --single-transaction --no-owner --no-acl --host "127.0.0.1"' +
        ' --port ' + DatabasePort + ' --username "postgres" --dbname "' +
        DatabaseName + '" ' + QuoteArgument(SnapshotPath);
      if not Exec(PgRestorePath(), Parameters, '', SW_HIDE, ewWaitUntilTerminated, ExitCode) or (ExitCode <> 0) then
      begin
        ErrorMessage := 'Could not restore the LMS database snapshot. Run the installer again to retry the restore.';
        Exit;
      end;
    end;

    Result := True;
  finally
    SetEnvironmentVariable('PGPASSWORD', '');
  end;
end;

function InstallPostgres(Password: string; var ErrorMessage: string): Boolean;
var
  InstallerPath: string;
  DataDirectory: string;
  Parameters: string;
  ExitCode: Integer;
begin
  Result := False;
  ExtractTemporaryFile('postgresql-17.11-5-windows-x64.exe');
  InstallerPath := ExpandConstant('{tmp}\postgresql-17.11-5-windows-x64.exe');
  DataDirectory := ExpandConstant('{commonappdata}\Prometrix\LMS\PostgreSQL\data');
  Parameters := '--mode unattended --unattendedmodeui none' +
    ' --prefix=' + QuoteArgument(PostgresDirectory()) +
    ' --datadir=' + QuoteArgument(DataDirectory) +
    ' --serverport=' + DatabasePort +
    ' --servicename=' + QuoteArgument(PostgresServiceName) +
    ' --superpassword=' + QuoteArgument(Password);

  if not Exec(InstallerPath, Parameters, '', SW_HIDE, ewWaitUntilTerminated, ExitCode) then
  begin
    ErrorMessage := 'The bundled PostgreSQL installer could not be started.';
    Exit;
  end;
  if ExitCode <> 0 then
  begin
    ErrorMessage := 'PostgreSQL could not be installed automatically. The installer returned exit code ' +
      IntToStr(ExitCode) + '.';
    Exit;
  end;
  Result := True;
end;

function WriteBackendConfigForDatabase(Host, Port, Name, Username, Password,
  SchemaName: string; var ErrorMessage: string): Boolean;
var
  ConfigDirectory: string;
  Contents: string;
  JwtSecret: string;
begin
  Result := False;
  ConfigDirectory := ExtractFileDir(ConfigPath());
  if not ForceDirectories(ConfigDirectory) then
  begin
    ErrorMessage := 'Could not create the LMS settings folder for this Windows user.';
    Exit;
  end;
  JwtSecret := ReadConfigValue('JWT_SECRET');
  if JwtSecret = '' then JwtSecret := GenerateSecret();
  Contents :=
    'PGHOST=' + QuoteDotEnv(Host) + #13#10 +
    'PGPORT=' + QuoteDotEnv(Port) + #13#10 +
    'PGDATABASE=' + QuoteDotEnv(Name) + #13#10 +
    'PGUSER=' + QuoteDotEnv(Username) + #13#10 +
    'PGPASSWORD=' + QuoteDotEnv(Password) + #13#10 +
    'PGSCHEMA=' + QuoteDotEnv(SchemaName) + #13#10 +
    'JWT_SECRET=' + QuoteDotEnv(JwtSecret) + #13#10 +
    'PORT="5000"' + #13#10;
  if not SaveStringToFile(ConfigPath(), Contents, False) then
  begin
    ErrorMessage := 'Could not save the LMS database settings.';
    Exit;
  end;
  Result := True;
end;

function TestExistingDatabase(var ErrorMessage: string): Boolean;
var
  ExitCode: Integer;
  NodePath: string;
  ScriptPath: string;
  WorkingDirectory: string;
begin
  Result := False;
  NodePath := ExpandConstant('{app}\resources\node.exe');
  ScriptPath := ExpandConstant(
    '{app}\resources\lms-backend\src\utils\checkDatabaseConnection.js');
  WorkingDirectory := ExpandConstant('{app}\resources\lms-backend');
  if not FileExists(NodePath) or not FileExists(ScriptPath) then
  begin
    ErrorMessage := 'The installer is missing the database connection checker.';
    Exit;
  end;

  SetEnvironmentVariable('PGHOST', ExistingDatabasePage.Values[ExistingHostIndex]);
  SetEnvironmentVariable('PGPORT', ExistingDatabasePage.Values[ExistingPortIndex]);
  SetEnvironmentVariable('PGDATABASE', ExistingDatabasePage.Values[ExistingDatabaseIndex]);
  SetEnvironmentVariable('PGUSER', ExistingDatabasePage.Values[ExistingUserIndex]);
  SetEnvironmentVariable('PGPASSWORD', ExistingDatabasePage.Values[ExistingPasswordIndex]);
  SetEnvironmentVariable('PGSCHEMA', ExistingDatabasePage.Values[ExistingSchemaIndex]);
  try
    if not Exec(NodePath, QuoteArgument(ScriptPath), WorkingDirectory,
      SW_HIDE, ewWaitUntilTerminated, ExitCode) or (ExitCode <> 0) then
    begin
      ErrorMessage := 'Could not connect to the selected PostgreSQL database or prepare the LMS schema. Check the server address, port, database, username, password, schema permissions, and ownership of existing LMS tables (or use a PostgreSQL superuser), then run setup again.';
      Exit;
    end;
    Result := True;
  finally
    SetEnvironmentVariable('PGHOST', '');
    SetEnvironmentVariable('PGPORT', '');
    SetEnvironmentVariable('PGDATABASE', '');
    SetEnvironmentVariable('PGUSER', '');
    SetEnvironmentVariable('PGPASSWORD', '');
    SetEnvironmentVariable('PGSCHEMA', '');
  end;
end;

function ConfigureExistingDatabase(var ErrorMessage: string): Boolean;
begin
  Result := False;
  if not TestExistingDatabase(ErrorMessage) then Exit;
  Result := WriteBackendConfigForDatabase(
    Trim(ExistingDatabasePage.Values[ExistingHostIndex]),
    Trim(ExistingDatabasePage.Values[ExistingPortIndex]),
    Trim(ExistingDatabasePage.Values[ExistingDatabaseIndex]),
    Trim(ExistingDatabasePage.Values[ExistingUserIndex]),
    ExistingDatabasePage.Values[ExistingPasswordIndex],
    Trim(ExistingDatabasePage.Values[ExistingSchemaIndex]),
    ErrorMessage);
end;

function ConfigureFreshInstall(var ErrorMessage: string): Boolean;
var
  Password: string;
begin
  Result := False;
  Password := GenerateSecret();

  if FileExists(PsqlPath()) then
  begin
    ErrorMessage := 'A PostgreSQL installation already exists for LMS, but its saved settings are missing. Restore the LMS .env settings file before reinstalling to protect the existing database.';
    Exit;
  end;

  if not InstallPostgres(Password, ErrorMessage) then Exit;
  StartPostgresService();
  if not WaitForPostgres() then
  begin
    ErrorMessage := 'PostgreSQL was installed but did not become ready. Restart Windows and run the LMS installer again.';
    Exit;
  end;

  if not WriteBackendConfigForDatabase(
    '127.0.0.1', DatabasePort, DatabaseName, 'postgres', Password,
    DatabaseSchema, ErrorMessage) then Exit;
  if not EnsureClientDatabase(Password, ErrorMessage) then Exit;
  Result := True;
end;

function ConfigureClientDatabase(var ErrorMessage: string): Boolean;
var
  Password: string;
begin
  Result := False;
  if FileExists(ConfigPath()) then
  begin
    if not UsesBundledPostgres() then
    begin
      ErrorMessage := 'This computer already has LMS configured for a different PostgreSQL server. Choose the existing PostgreSQL option, or restore the original settings before installing the bundled database.';
      Exit;
    end;
    if not FileExists(PsqlPath()) then
    begin
      ErrorMessage := 'The local LMS PostgreSQL runtime is missing. Run the complete LMS installer to repair it.';
      Exit;
    end;
    Password := ReadConfigValue('PGPASSWORD');
    if Password = '' then
    begin
      ErrorMessage := 'The saved local LMS database password is missing from the application settings.';
      Exit;
    end;
    Result := EnsureClientDatabase(Password, ErrorMessage);
    Exit;
  end;

  Result := ConfigureFreshInstall(ErrorMessage);
end;

procedure InitializeWizard;
var
  Value: string;
begin
  DatabaseSetupPage := CreateInputOptionPage(
    wpSelectDir,
    'Database setup',
    'Choose where LMS should store its data',
    'The bundled option installs the included local database and LMS data. The existing-server option connects to a PostgreSQL database already available on this computer or your network.',
    True,
    False);
  DatabaseSetupPage.Add('Install the bundled local PostgreSQL database and LMS data (works offline)');
  DatabaseSetupPage.Add('Connect to an existing PostgreSQL server and database');
  DatabaseSetupPage.SelectedValueIndex := DatabaseChoiceBundled;

  ExistingDatabasePage := CreateInputQueryPage(
    DatabaseSetupPage.ID,
    'Existing PostgreSQL database',
    'Enter the connection details supplied by your database administrator',
    'Setup tests the connection and schema permissions before saving these settings. Existing records are not replaced with the bundled data.');
  ExistingDatabasePage.Add('Server host name or IP address', False);
  ExistingDatabasePage.Add('Port', False);
  ExistingDatabasePage.Add('Database name', False);
  ExistingDatabasePage.Add('Database username', False);
  ExistingDatabasePage.Add('Database password', True);
  ExistingDatabasePage.Add('LMS schema name', False);

  Value := ReadConfigValue('PGHOST');
  if Value = '' then Value := '127.0.0.1';
  ExistingDatabasePage.Values[ExistingHostIndex] := Value;
  Value := ReadConfigValue('PGPORT');
  if Value = '' then Value := '5432';
  ExistingDatabasePage.Values[ExistingPortIndex] := Value;
  Value := ReadConfigValue('PGDATABASE');
  if Value = '' then Value := DatabaseName;
  ExistingDatabasePage.Values[ExistingDatabaseIndex] := Value;
  Value := ReadConfigValue('PGUSER');
  if Value = '' then Value := 'postgres';
  ExistingDatabasePage.Values[ExistingUserIndex] := Value;
  ExistingDatabasePage.Values[ExistingPasswordIndex] := ReadConfigValue('PGPASSWORD');
  Value := ReadConfigValue('PGSCHEMA');
  if Value = '' then Value := DatabaseSchema;
  ExistingDatabasePage.Values[ExistingSchemaIndex] := Value;

  if FileExists(ConfigPath()) and not UsesBundledPostgres() then
    DatabaseSetupPage.SelectedValueIndex := DatabaseChoiceExisting;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (PageID = ExistingDatabasePage.ID) and
    (DatabaseSetupPage.SelectedValueIndex <> DatabaseChoiceExisting);
end;

function IsValidIdentifier(Value: string): Boolean;
var
  Index: Integer;
  Character: Char;
begin
  Result := False;
  if Value = '' then Exit;
  Character := Value[1];
  if not (((Character >= 'A') and (Character <= 'Z')) or
    ((Character >= 'a') and (Character <= 'z')) or (Character = '_')) then Exit;
  for Index := 2 to Length(Value) do
  begin
    Character := Value[Index];
    if not (((Character >= 'A') and (Character <= 'Z')) or
      ((Character >= 'a') and (Character <= 'z')) or
      ((Character >= '0') and (Character <= '9')) or (Character = '_')) then Exit;
  end;
  Result := True;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  PortValue: Integer;
begin
  Result := True;
  if CurPageID <> ExistingDatabasePage.ID then Exit;

  if (Trim(ExistingDatabasePage.Values[ExistingHostIndex]) = '') or
    (Trim(ExistingDatabasePage.Values[ExistingDatabaseIndex]) = '') or
    (Trim(ExistingDatabasePage.Values[ExistingUserIndex]) = '') then
  begin
    MsgBox('Enter the PostgreSQL server, database name, and username.', mbError, MB_OK);
    Result := False;
    Exit;
  end;

  PortValue := StrToIntDef(Trim(ExistingDatabasePage.Values[ExistingPortIndex]), 0);
  if (PortValue < 1) or (PortValue > 65535) then
  begin
    MsgBox('Enter a valid PostgreSQL port between 1 and 65535.', mbError, MB_OK);
    Result := False;
    Exit;
  end;

  if not IsValidIdentifier(Trim(ExistingDatabasePage.Values[ExistingSchemaIndex])) then
  begin
    MsgBox('The schema name must begin with a letter or underscore and contain only letters, numbers, or underscores.', mbError, MB_OK);
    Result := False;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ErrorMessage: string;
begin
  if CurStep = ssPostInstall then
  begin
    if DatabaseSetupPage.SelectedValueIndex = DatabaseChoiceExisting then
    begin
      if not ConfigureExistingDatabase(ErrorMessage) then
        RaiseException(ErrorMessage);
    end
    else if not ConfigureClientDatabase(ErrorMessage) then
      RaiseException(ErrorMessage);
  end;
end;
