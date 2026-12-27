import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..', '..');
const CLEAN_BASE_ENV = { ...process.env };

function parseArgs(argv) {
  const [command = 'start', ...rest] = argv;
  const opts = { command, rootDir: DEFAULT_ROOT };
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === '--root' && rest[i + 1]) {
      opts.rootDir = path.resolve(rest[i + 1]);
      i += 1;
    }
  }
  return opts;
}

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const content = fs.readFileSync(filePath, 'utf8');
  const vars = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    vars[key] = value;
  }
  return vars;
}

function sanitizeDbMessage(msg) {
  return String(msg || 'Unknown database error').replace(/mysql:\/\/[^@\s]+@/gi, 'mysql://***@');
}

function resolveRuntimeConfig(rootDir) {
  const serverEnvPath = path.join(rootDir, 'server', '.env');
  const clientEnvPath = path.join(rootDir, 'client', '.env');
  const serverEnv = parseEnvFile(serverEnvPath);
  const clientEnv = parseEnvFile(clientEnvPath) || {};

  if (!serverEnv) {
    throw new Error(
      `Missing server/.env configuration file.\nCopy server/.env.example to server/.env and configure MySQL and secret settings before launching.`
    );
  }

  const backendPort = Number(serverEnv.PORT || 5000);
  if (!Number.isInteger(backendPort) || backendPort <= 0 || backendPort > 65535) {
    throw new Error('Invalid PORT value configured in server/.env.');
  }

  const frontendUrlRaw = (serverEnv.CLIENT_URL || serverEnv.CORS_ORIGIN || 'http://localhost:5173').trim();
  let frontendUrl = 'http://localhost:5173';
  let frontendPort = 5173;
  try {
    const parsedClientUrl = new URL(frontendUrlRaw);
    frontendUrl = parsedClientUrl.origin;
    frontendPort = parsedClientUrl.port
      ? Number(parsedClientUrl.port)
      : parsedClientUrl.protocol === 'https:'
        ? 443
        : 80;
  } catch {
    frontendUrl = 'http://localhost:5173';
    frontendPort = 5173;
  }

  const databaseUrl = serverEnv.DATABASE_URL || '';
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is missing in server/.env. Configure MySQL connection settings first.');
  }

  let dbHost = '127.0.0.1';
  let dbPort = 3306;
  let dbName = 'ca_firm_workspace';
  try {
    const parsedDbUrl = new URL(databaseUrl);
    dbHost = parsedDbUrl.hostname || '127.0.0.1';
    dbPort = Number(parsedDbUrl.port || 3306);
    dbName = parsedDbUrl.pathname.replace(/^\//, '') || 'ca_firm_workspace';
  } catch {
    throw new Error('DATABASE_URL in server/.env is malformed.');
  }

  const apiBase = clientEnv.VITE_API_BASE_URL || `http://localhost:${backendPort}/api/v1`;
  return {
    backendPort,
    backendHealthUrl: `http://127.0.0.1:${backendPort}/api/v1/health`,
    backendReadyUrl: `http://127.0.0.1:${backendPort}/api/v1/health/ready`,
    frontendUrl,
    frontendProbeUrl: `http://127.0.0.1:${frontendPort}/`,
    frontendPort,
    apiBase,
    databaseUrl,
    dbHost,
    dbPort,
    dbName,
  };
}

function checkTcpPortOpen(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    const finish = (open) => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve(open);
      }
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

function httpGet(url, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        if (body.length < 32768) {
          body += chunk;
        }
      });
      res.on('end', () => {
        resolve({ ok: true, status: res.statusCode || 0, body });
      });
    });

    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, status: 0, body: '', error: 'timeout' });
    });
    req.on('error', (err) => {
      resolve({ ok: false, status: 0, body: '', error: err?.code || err?.message });
    });
  });
}

async function checkLocalPortOpen(port, hostHint = null) {
  if (hostHint && hostHint !== '127.0.0.1' && hostHint !== 'localhost' && hostHint !== '::1') {
    return checkTcpPortOpen(hostHint, port, 1500);
  }
  const [v6, v4] = await Promise.all([
    checkTcpPortOpen('::1', port, 1200),
    checkTcpPortOpen('127.0.0.1', port, 1200),
  ]);
  return v6 || v4;
}

async function httpGetLocal(port, urlPath) {
  const first = await httpGet(`http://[::1]:${port}${urlPath}`, 2000);
  if (first.ok) {
    return first;
  }
  return httpGet(`http://127.0.0.1:${port}${urlPath}`, 2000);
}

async function probeBackendIdentity(config) {
  const portOpen = await checkLocalPortOpen(config.backendPort);
  if (!portOpen) {
    return { status: 'stopped' };
  }

  const liveness = await httpGetLocal(config.backendPort, '/api/v1/health');
  if (liveness.ok && liveness.status === 200) {
    try {
      const parsed = JSON.parse(liveness.body);
      if (parsed?.data?.service === 'ca-firm-server') {
        const readiness = await httpGetLocal(config.backendPort, '/api/v1/health/ready');
        let ready = false;
        if (readiness.ok && readiness.status === 200) {
          const rJson = JSON.parse(readiness.body);
          ready = Boolean(rJson?.data?.ready && rJson?.data?.database === 'connected');
        }
        return { status: 'running_ca_nexus', ready };
      }
    } catch {
      // Non-JSON or unrelated service
    }
  }

  return { status: 'port_conflict' };
}

async function probeFrontendIdentity(config) {
  const portOpen = await checkLocalPortOpen(config.frontendPort);
  if (!portOpen) {
    return { status: 'stopped' };
  }

  const resp = await httpGetLocal(config.frontendPort, '/');
  if (
    resp.ok &&
    resp.status === 200 &&
    resp.body.includes('CA Nexus') &&
    (resp.body.includes('/@vite/client') || resp.body.includes('/src/main.jsx'))
  ) {
    return { status: 'running_ca_nexus' };
  }

  return { status: 'port_conflict' };
}

function getPortOwnerDescription(port) {
  try {
    const ps = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `$conn = Get-NetTCPConnection -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($conn) { $p = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue; Write-Output "$($conn.OwningProcess)|$($p.ProcessName)" }`,
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 4000 }
    );
    const out = (ps.stdout || '').trim();
    if (out) {
      const [pid, name] = out.split('|');
      return name ? `${name} (PID ${pid})` : `PID ${pid}`;
    }
  } catch {
    // Ignore diagnostic lookup failures
  }
  return 'another application';
}

function inspectMysqlServices() {
  try {
    const ps = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Get-CimInstance Win32_Service -ErrorAction Stop | Where-Object { $_.Name -like '*mysql*' -or $_.DisplayName -like '*mysql*' } | Select-Object Name,DisplayName,State | ConvertTo-Json -Compress`,
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 6000 }
    );
    if (ps.status !== 0 || !ps.stdout.trim()) {
      return [];
    }
    const parsed = JSON.parse(ps.stdout.trim());
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

function tryStartMysqlService(serviceName) {
  const res = spawnSync('sc.exe', ['start', serviceName], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
  });
  const combined = `${res.stdout || ''} ${res.stderr || ''}`.trim();
  const accessDenied = /access is denied|system error 5/i.test(combined);
  return {
    ok: res.status === 0 || /already been started|start_pending/i.test(combined),
    accessDenied,
    output: combined,
  };
}

async function verifyDatabaseViaPrisma(rootDir, databaseUrl) {
  const prismaEntry = path.join(rootDir, 'server', 'node_modules', '@prisma', 'client', 'index.js');
  if (!fs.existsSync(prismaEntry)) {
    throw new Error(
      'Prisma Client is not installed or generated in server/node_modules.\nRun: npm --prefix server install && npm --prefix server run prisma:generate'
    );
  }

  const require = createRequire(import.meta.url);
  const { PrismaClient } = require(prismaEntry);
  const prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl } },
    log: [],
  });

  try {
    await prisma.$queryRawUnsafe('SELECT 1');
  } finally {
    await prisma.$disconnect().catch(() => {});
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureEnvironment(rootDir) {
  console.log('[1/5] Checking environment...');

  const requiredDirs = [
    path.join(rootDir, 'server', 'package.json'),
    path.join(rootDir, 'client', 'package.json'),
    path.join(rootDir, 'server', 'node_modules'),
    path.join(rootDir, 'client', 'node_modules'),
    path.join(rootDir, 'server', 'node_modules', '@prisma', 'client'),
  ];

  const missingLabels = [];
  if (!fs.existsSync(requiredDirs[0]) || !fs.existsSync(requiredDirs[1])) {
    throw new Error(`Invalid workspace root (${rootDir}). Expected server/ and client/ directories.`);
  }
  if (!fs.existsSync(requiredDirs[2])) {
    missingLabels.push('server/node_modules (run: npm --prefix server install)');
  }
  if (!fs.existsSync(requiredDirs[3])) {
    missingLabels.push('client/node_modules (run: npm --prefix client install)');
  }
  if (!fs.existsSync(requiredDirs[4])) {
    missingLabels.push('Prisma Client (run: npm --prefix server run prisma:generate)');
  }
  if (missingLabels.length > 0) {
    throw new Error(`Missing required dependencies:\n  - ${missingLabels.join('\n  - ')}`);
  }

  const config = resolveRuntimeConfig(rootDir);
  console.log('      Environment and dependencies verified.');
  return config;
}

async function ensureDatabaseReady(rootDir, config) {
  console.log('[2/5] Checking database connection...');

  let portOpen = await checkLocalPortOpen(config.dbPort, config.dbHost);
  if (!portOpen && (config.dbHost === '127.0.0.1' || config.dbHost === 'localhost')) {
    const services = inspectMysqlServices();
    const stoppedSvc = services.find((svc) => String(svc.State).toLowerCase() !== 'running');

    if (stoppedSvc) {
      console.log(`      MySQL service "${stoppedSvc.Name}" is currently stopped. Attempting to start...`);
      const attempt = tryStartMysqlService(stoppedSvc.Name);
      if (!attempt.ok) {
        if (attempt.accessDenied) {
          throw new Error(
            `MySQL service "${stoppedSvc.Name}" is stopped and Windows requires Administrator permission to start services.\nPlease open Windows Services (services.msc) or an Administrator terminal and run:\n  net start ${stoppedSvc.Name}\nThen run Start_CA_Nexus.bat again.`
          );
        }
        throw new Error(
          `Unable to start MySQL service "${stoppedSvc.Name}".\nStart MySQL manually and verify it listens on ${config.dbHost}:${config.dbPort}.`
        );
      }

      const deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        portOpen = await checkLocalPortOpen(config.dbPort, config.dbHost);
        if (portOpen) {
          break;
        }
        await sleep(500);
      }
    }
  }

  if (!portOpen) {
    throw new Error(
      `MySQL is unreachable on ${config.dbHost}:${config.dbPort}.\nEnsure the MySQL Server service is running before starting CA Nexus.`
    );
  }

  try {
    await verifyDatabaseViaPrisma(rootDir, config.databaseUrl);
  } catch (err) {
    throw new Error(
      `MySQL is listening on ${config.dbHost}:${config.dbPort}, but database "${config.dbName}" failed verification:\n${sanitizeDbMessage(err?.message)}`
    );
  }

  console.log(`      Database "${config.dbName}" is reachable on ${config.dbHost}:${config.dbPort}.`);
}

function getPidFilePath(rootDir) {
  return path.join(rootDir, 'logs', 'ca-nexus-pids.json');
}

function readTrackedPids(rootDir) {
  const pidFile = getPidFilePath(rootDir);
  if (!fs.existsSync(pidFile)) {
    return { rootDir, backend: null, frontend: null };
  }
  try {
    const data = JSON.parse(fs.readFileSync(pidFile, 'utf8'));
    return {
      rootDir,
      backend: data?.backend || null,
      frontend: data?.frontend || null,
    };
  } catch {
    return { rootDir, backend: null, frontend: null };
  }
}

function writeTrackedPids(rootDir, state) {
  const logsDir = path.join(rootDir, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const pidFile = getPidFilePath(rootDir);
  if (!state.backend && !state.frontend) {
    if (fs.existsSync(pidFile)) {
      fs.unlinkSync(pidFile);
    }
    return;
  }
  fs.writeFileSync(pidFile, JSON.stringify(state, null, 2), 'utf8');
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readLogTail(logPath, maxLines = 15) {
  if (!fs.existsSync(logPath)) {
    return '';
  }
  const lines = fs.readFileSync(logPath, 'utf8').trim().split(/\r?\n/);
  return lines.slice(-maxLines).join('\n');
}

function resolveNpmRunner(workspacePrefix) {
  const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (fs.existsSync(npmCli)) {
    return {
      command: process.execPath,
      args: [npmCli, '--prefix', workspacePrefix, 'run', 'dev'],
    };
  }
  return {
    command: 'cmd.exe',
    args: ['/d', '/c', 'npm', '--prefix', workspacePrefix, 'run', 'dev'],
  };
}

function spawnDetachedNpmDev({ rootDir, workspaceFolder, logFilePath }) {
  const logsDir = path.dirname(logFilePath);
  fs.mkdirSync(logsDir, { recursive: true });
  const header = `\n=== CA Nexus ${workspaceFolder} started at ${new Date().toISOString()} ===\n`;
  fs.appendFileSync(logFilePath, header, 'utf8');

  const logFd = fs.openSync(logFilePath, 'a');
  let exitedEarly = false;
  let exitCode = null;
  const workspacePrefix = path.join(rootDir, workspaceFolder);
  const runner = resolveNpmRunner(workspacePrefix);

  const child = spawn(runner.command, runner.args, {
    cwd: workspacePrefix,
    env: CLEAN_BASE_ENV,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', logFd, logFd],
  });

  child.on('exit', (code) => {
    exitedEarly = true;
    exitCode = code;
  });

  child.unref();
  fs.closeSync(logFd);

  return {
    pid: child.pid,
    hasExited: () => exitedEarly,
    getExitCode: () => exitCode,
  };
}

function doesPidBelongToLauncher(pid, rootDir, workspaceFolder) {
  try {
    const expectedPrefix = path.join(rootDir, workspaceFolder).toLowerCase();
    const ps = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `$p = Get-CimInstance Win32_Process -Filter "ProcessId = ${Number(pid)}" -ErrorAction SilentlyContinue; if ($p) { Write-Output $p.CommandLine }`,
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 4000 }
    );
    const cmdLine = (ps.stdout || '').trim().toLowerCase();
    if (!cmdLine) {
      return false;
    }
    return cmdLine.includes(expectedPrefix) || (cmdLine.includes('npm') && cmdLine.includes(workspaceFolder));
  } catch {
    return true;
  }
}

function killProcessTree(pid, rootDir = null, workspaceFolder = null) {
  if (!isPidAlive(pid)) {
    return { stopped: false, alreadyStopped: true };
  }
  if (rootDir && workspaceFolder && !doesPidBelongToLauncher(pid, rootDir, workspaceFolder)) {
    return { stopped: false, alreadyStopped: false, skippedUnrelated: true };
  }
  const res = spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
  });
  return {
    stopped: res.status === 0 || !isPidAlive(pid),
    alreadyStopped: false,
    output: `${res.stdout || ''} ${res.stderr || ''}`.trim(),
  };
}

function openBrowserUrl(url) {
  if (process.env.CA_NEXUS_NO_BROWSER === '1') {
    return;
  }
  const child = spawn('cmd.exe', ['/d', '/c', 'start', '', url], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  });
  child.unref();
}

async function startCommand(rootDir) {
  const config = await ensureEnvironment(rootDir);
  await ensureDatabaseReady(rootDir, config);

  const tracked = readTrackedPids(rootDir);
  const backendLogPath = path.join(rootDir, 'logs', 'backend.log');
  const frontendLogPath = path.join(rootDir, 'logs', 'frontend.log');

  // Step 3: Backend
  console.log('[3/5] Starting backend server...');
  const backendProbe = await probeBackendIdentity(config);
  if (backendProbe.status === 'port_conflict') {
    const owner = getPortOwnerDescription(config.backendPort);
    throw new Error(
      `Port ${config.backendPort} is already occupied by ${owner}.\nFree port ${config.backendPort} or adjust server/.env PORT before starting CA Nexus.`
    );
  }

  if (backendProbe.status === 'running_ca_nexus') {
    if (!backendProbe.ready) {
      throw new Error(
        `Backend on port ${config.backendPort} is running, but database readiness failed.\nCheck logs/backend.log or restart CA Nexus using Stop_CA_Nexus.bat then Start_CA_Nexus.bat.`
      );
    }
    console.log(`      Backend server is already running on port ${config.backendPort}.`);
  } else {
    const launchedBackend = spawnDetachedNpmDev({
      rootDir,
      workspaceFolder: 'server',
      logFilePath: backendLogPath,
    });
    tracked.backend = {
      pid: launchedBackend.pid,
      port: config.backendPort,
      startedAt: new Date().toISOString(),
    };
    writeTrackedPids(rootDir, tracked);

    const deadline = Date.now() + 35000;
    let backendReady = false;
    while (Date.now() < deadline) {
      if (launchedBackend.hasExited()) {
        const tail = readLogTail(backendLogPath);
        writeTrackedPids(rootDir, { ...tracked, backend: null });
        throw new Error(
          `Backend server exited unexpectedly (code ${launchedBackend.getExitCode()}).\nLog tail (${backendLogPath}):\n${tail || '(no output)'}`
        );
      }
      const check = await probeBackendIdentity(config);
      if (check.status === 'running_ca_nexus' && check.ready) {
        backendReady = true;
        break;
      }
      await sleep(400);
    }

    if (!backendReady) {
      killProcessTree(launchedBackend.pid);
      writeTrackedPids(rootDir, { ...tracked, backend: null });
      const tail = readLogTail(backendLogPath);
      throw new Error(
        `Backend server did not pass readiness check within 35s on port ${config.backendPort}.\nCheck ${backendLogPath}:\n${tail || '(no output)'}`
      );
    }
    console.log(`      Backend server is ready on http://localhost:${config.backendPort}.`);
  }

  // Step 4: Frontend
  console.log('[4/5] Starting frontend server...');
  const frontendProbe = await probeFrontendIdentity(config);
  if (frontendProbe.status === 'port_conflict') {
    const owner = getPortOwnerDescription(config.frontendPort);
    throw new Error(
      `Port ${config.frontendPort} is already occupied by ${owner}.\nFree port ${config.frontendPort} before starting CA Nexus frontend.`
    );
  }

  if (frontendProbe.status === 'running_ca_nexus') {
    console.log(`      Frontend server is already running on port ${config.frontendPort}.`);
  } else {
    const launchedFrontend = spawnDetachedNpmDev({
      rootDir,
      workspaceFolder: 'client',
      logFilePath: frontendLogPath,
    });
    tracked.frontend = {
      pid: launchedFrontend.pid,
      port: config.frontendPort,
      startedAt: new Date().toISOString(),
    };
    writeTrackedPids(rootDir, tracked);

    const deadline = Date.now() + 35000;
    let frontendReady = false;
    while (Date.now() < deadline) {
      if (launchedFrontend.hasExited()) {
        const tail = readLogTail(frontendLogPath);
        writeTrackedPids(rootDir, { ...tracked, frontend: null });
        throw new Error(
          `Frontend server exited unexpectedly (code ${launchedFrontend.getExitCode()}).\nLog tail (${frontendLogPath}):\n${tail || '(no output)'}`
        );
      }
      const check = await probeFrontendIdentity(config);
      if (check.status === 'running_ca_nexus') {
        frontendReady = true;
        break;
      }
      await sleep(400);
    }

    if (!frontendReady) {
      killProcessTree(launchedFrontend.pid);
      writeTrackedPids(rootDir, { ...tracked, frontend: null });
      const tail = readLogTail(frontendLogPath);
      throw new Error(
        `Frontend server did not respond within 35s on port ${config.frontendPort}.\nCheck ${frontendLogPath}:\n${tail || '(no output)'}`
      );
    }
    console.log(`      Frontend server is ready on ${config.frontendUrl}.`);
  }

  // Step 5: Open Browser
  console.log('[5/5] Opening CA Nexus...');
  openBrowserUrl(config.frontendUrl);
  console.log('');
  console.log('CA Nexus is ready!');
  console.log(`  App URL    : ${config.frontendUrl}`);
  console.log(`  API Health : http://localhost:${config.backendPort}/api/v1/health/ready`);
  console.log(`  Logs       : ${path.join(rootDir, 'logs')}`);
  console.log('  Stop App   : Double-click Stop_CA_Nexus.bat');
}

async function stopCommand(rootDir) {
  console.log('Stopping CA Nexus launcher-managed servers...');
  const tracked = readTrackedPids(rootDir);

  if (!tracked.backend?.pid && !tracked.frontend?.pid) {
    let externalNote = '';
    try {
      const config = resolveRuntimeConfig(rootDir);
      const [bProbe, fProbe] = await Promise.all([
        probeBackendIdentity(config),
        probeFrontendIdentity(config),
      ]);
      const runningPorts = [];
      if (bProbe.status === 'running_ca_nexus') runningPorts.push(`backend:${config.backendPort}`);
      if (fProbe.status === 'running_ca_nexus') runningPorts.push(`frontend:${config.frontendPort}`);
      if (runningPorts.length > 0) {
        externalNote = ` (externally started CA Nexus server(s) on ${runningPorts.join(', ')} were left untouched)`;
      }
    } catch {
      // Ignore config errors during stop when already stopped
    }
    console.log(`No active launcher-managed servers to stop${externalNote}.`);
    console.log('MySQL database service was left untouched.');
    return;
  }

  let stoppedCount = 0;

  if (tracked.frontend?.pid) {
    const res = killProcessTree(tracked.frontend.pid, rootDir, 'client');
    if (res.skippedUnrelated) {
      console.log(`- Skipped PID ${tracked.frontend.pid} (no longer matches CA Nexus frontend process).`);
    } else if (res.alreadyStopped) {
      console.log(`- Frontend server (PID ${tracked.frontend.pid}) is already stopped.`);
    } else if (res.stopped) {
      console.log(`- Frontend server (PID ${tracked.frontend.pid}) stopped cleanly.`);
      stoppedCount += 1;
    } else {
      console.log(`- Warning: could not fully verify frontend PID ${tracked.frontend.pid} stop.`);
    }
  }

  if (tracked.backend?.pid) {
    const res = killProcessTree(tracked.backend.pid, rootDir, 'server');
    if (res.skippedUnrelated) {
      console.log(`- Skipped PID ${tracked.backend.pid} (no longer matches CA Nexus backend process).`);
    } else if (res.alreadyStopped) {
      console.log(`- Backend server (PID ${tracked.backend.pid}) is already stopped.`);
    } else if (res.stopped) {
      console.log(`- Backend server (PID ${tracked.backend.pid}) stopped cleanly.`);
      stoppedCount += 1;
    } else {
      console.log(`- Warning: could not fully verify backend PID ${tracked.backend.pid} stop.`);
    }
  }

  writeTrackedPids(rootDir, { rootDir, backend: null, frontend: null });

  console.log('');
  if (stoppedCount > 0) {
    console.log(`Shutdown complete (${stoppedCount} CA Nexus server process tree(s) stopped).`);
  } else {
    console.log('CA Nexus is already stopped.');
  }
  console.log('MySQL service and unrelated applications were left running.');
}

async function main() {
  const { command, rootDir } = parseArgs(process.argv.slice(2));
  if (command === 'stop') {
    await stopCommand(rootDir);
  } else {
    await startCommand(rootDir);
  }
}

main().catch((err) => {
  console.error('');
  console.error('[ERROR] CA Nexus launcher failed:');
  console.error(err?.message || String(err));
  process.exit(1);
});
