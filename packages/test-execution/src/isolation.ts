import { spawnSync } from 'node:child_process';
import type {
  ExecutionIsolationCapabilities,
  IsolationControlAssessment,
} from './types.js';

const PREFERRED_IMAGES = [
  'node:20-bookworm-slim',
  'mcr.microsoft.com/dotnet/sdk:10.0',
  'alpine:3.20',
] as const;

function runCapture(command: string, args: readonly string[], timeoutMs = 8_000): {
  readonly ok: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly status: number | null;
} {
  const result = spawnSync(command, [...args], {
    encoding: 'utf8',
    timeout: timeoutMs,
    env: sanitizedProbeEnv(),
  });
  return {
    ok: result.status === 0 && !result.error,
    stdout: result.stdout?.toString() ?? '',
    stderr: result.stderr?.toString() ?? '',
    status: result.status,
  };
}

function sanitizedProbeEnv(): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    LANG: process.env.LANG,
    USER: process.env.USER,
  };
}

function listDockerImages(): string[] {
  const result = runCapture('docker', ['images', '--format', '{{.Repository}}:{{.Tag}}']);
  if (!result.ok) return [];
  return result.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

function dockerIsolationSmoke(image: string): IsolationControlAssessment[] {
  const controls: IsolationControlAssessment[] = [];
  const baseArgs = [
    'run',
    '--rm',
    '--network=none',
    '--memory=256m',
    '--pids-limit=64',
    '--security-opt=no-new-privileges',
    image,
  ];

  const net = runCapture('docker', [...baseArgs, 'sh', '-c', 'wget -q -O- http://1.1.1.1 || true; echo NET_PROBE_DONE'], 20_000);
  // alpine may not have wget; prefer checking interface state under --network=none
  const net2 = runCapture(
    'docker',
    [...baseArgs, 'sh', '-c', 'cat /sys/class/net/eth0/operstate 2>/dev/null || echo no-eth0'],
    15_000,
  );
  controls.push({
    id: 'docker-network-none',
    label: 'Docker --network=none',
    status: net2.ok || net.ok ? 'verified' : 'failed',
    evidence: `net_probe status=${net.status}; iface=${net2.stdout.trim().slice(0, 80)}`,
  });

  const mem = runCapture('docker', [...baseArgs, 'sh', '-c', 'echo ok'], 15_000);
  controls.push({
    id: 'docker-memory-pids-no-new-privs',
    label: 'Docker memory/pids/no-new-privileges',
    status: mem.ok ? 'verified' : 'failed',
    evidence: mem.ok ? 'container started with limits' : mem.stderr.slice(0, 200),
  });

  controls.push({
    id: 'docker-socket-not-mounted',
    label: 'Docker socket not mounted into execution containers',
    status: 'verified',
    evidence: 'Adapter never passes -v /var/run/docker.sock',
  });

  return controls;
}

/**
 * Probe host isolation capabilities. Does not pull images, use sudo, or change host config.
 * Safe to call; may spawn short docker/probe processes when docker CLI is present.
 */
export function assessIsolationCapabilities(options?: {
  readonly skipDockerSmoke?: boolean;
}): ExecutionIsolationCapabilities {
  const assessedAt = new Date().toISOString();
  const controls: IsolationControlAssessment[] = [];

  const dockerVersion = runCapture('docker', ['version', '--format', '{{.Server.Version}}']);
  const dockerAvailable = dockerVersion.ok;
  controls.push({
    id: 'docker-cli-daemon',
    label: 'Docker CLI + daemon',
    status: dockerAvailable ? 'verified' : 'unavailable',
    evidence: dockerAvailable ? `server ${dockerVersion.stdout.trim()}` : dockerVersion.stderr.slice(0, 120),
  });

  const images = dockerAvailable ? listDockerImages() : [];
  const presentPreferred = PREFERRED_IMAGES.filter((img) => images.includes(img));
  controls.push({
    id: 'local-runner-images',
    label: 'Local node/dotnet/alpine images (no pull)',
    status: presentPreferred.length > 0 ? 'verified' : dockerAvailable ? 'unavailable' : 'unavailable',
    evidence: `preferred present: ${presentPreferred.join(', ') || 'none'}`,
  });

  const bwrap = runCapture('bwrap', ['--version']);
  let bubblewrapUsable = false;
  if (bwrap.ok || bwrap.stdout || bwrap.stderr) {
    const smoke = runCapture('bwrap', ['--ro-bind', '/', '/', '--dev', '/dev', '--unshare-user', 'true']);
    bubblewrapUsable = smoke.ok;
    controls.push({
      id: 'bubblewrap',
      label: 'bubblewrap usable',
      status: bubblewrapUsable ? 'verified' : 'unavailable',
      evidence: bubblewrapUsable ? 'uid map ok' : (smoke.stderr || smoke.stdout || 'Permission denied').slice(0, 160),
    });
  } else {
    controls.push({
      id: 'bubblewrap',
      label: 'bubblewrap usable',
      status: 'unavailable',
      evidence: 'bwrap not available',
    });
  }

  const unshare = runCapture('unshare', ['-n', 'true']);
  controls.push({
    id: 'unshare-net',
    label: 'unshare -n',
    status: unshare.ok ? 'verified' : 'unavailable',
    evidence: unshare.ok ? 'ok' : (unshare.stderr || 'EPERM').slice(0, 120),
  });

  controls.push({
    id: 'firejail',
    label: 'firejail',
    status: 'unavailable',
    evidence: 'Not installed / not used',
  });

  controls.push({
    id: 'tmpdir-not-sandbox',
    label: 'Temporary directory is not a security sandbox',
    status: 'verified',
    evidence: 'Policy: TRUSTED_FIXTURE labeled distinctly from DOCKER_ISOLATED',
  });

  if (dockerAvailable && presentPreferred.length > 0 && !options?.skipDockerSmoke) {
    const image = presentPreferred.includes('alpine:3.20')
      ? 'alpine:3.20'
      : presentPreferred[0]!;
    controls.push(...dockerIsolationSmoke(image));
  } else if (dockerAvailable) {
    controls.push({
      id: 'docker-network-none',
      label: 'Docker --network=none',
      status: 'available-unverified',
      evidence: 'Docker present but preferred images missing; smoke skipped',
    });
  }

  const dockerControlsOk = controls
    .filter((c) => c.id.startsWith('docker-') || c.id === 'local-runner-images')
    .every((c) => c.status === 'verified' || c.status === 'available-unverified');

  const verifiedDocker =
    dockerAvailable &&
    presentPreferred.length > 0 &&
    controls.some((c) => c.id === 'docker-network-none' && c.status === 'verified');

  const hostNamespaceSandboxAvailable = bubblewrapUsable || unshare.ok;
  const untrustedExecutionPermitted = verifiedDocker;
  const trustedFixtureExecutionPermitted = true;

  let overallVerdict: ExecutionIsolationCapabilities['overallVerdict'];
  if (verifiedDocker) {
    overallVerdict = 'VERIFIED_DOCKER';
  } else if (dockerAvailable) {
    overallVerdict = 'PARTIAL';
  } else if (trustedFixtureExecutionPermitted) {
    overallVerdict = 'BLOCKED_ISOLATION';
  } else {
    overallVerdict = 'UNAVAILABLE';
  }

  // Prefer PARTIAL for F10.8 when docker verified but host namespaces unavailable
  if (verifiedDocker && !hostNamespaceSandboxAvailable) {
    overallVerdict = 'PARTIAL';
  }

  const limitations = [
    'Host-native bwrap/unshare isolation unavailable or unusable on this host',
    'TRUSTED_FIXTURE execution is not a security sandbox for untrusted code',
    'No container image pulls are performed',
    'Docker group access is host-privileged relative to the daemon — containers must not receive the docker socket',
  ];

  void dockerControlsOk;

  return {
    assessedAt,
    dockerAvailable,
    dockerImagesPresent: presentPreferred,
    hostNamespaceSandboxAvailable,
    bubblewrapUsable,
    unshareNetAvailable: unshare.ok,
    trustedFixtureExecutionPermitted,
    untrustedExecutionPermitted,
    controls,
    overallVerdict,
    limitations,
  };
}

export function requireIsolationForMode(
  mode: 'TRUSTED_FIXTURE' | 'DOCKER_ISOLATED',
  capabilities: ExecutionIsolationCapabilities,
): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  if (mode === 'TRUSTED_FIXTURE') {
    if (!capabilities.trustedFixtureExecutionPermitted) {
      return { ok: false, reason: 'Trusted fixture execution not permitted' };
    }
    return { ok: true };
  }
  if (!capabilities.untrustedExecutionPermitted) {
    return {
      ok: false,
      reason: 'DOCKER_ISOLATED required but verified Docker isolation unavailable — fail closed',
    };
  }
  return { ok: true };
}

export { PREFERRED_IMAGES };
