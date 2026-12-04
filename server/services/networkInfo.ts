import os from 'node:os';

export interface NetworkInterfaceOption {
  name: string;
  address: string;
  url: string;
  isVirtual: boolean;
  preferred: boolean;
}

export interface ServerNetworkInfo {
  port: number;
  hostname: string;
  recommendedUrl: string | null;
  interfaces: NetworkInterfaceOption[];
}

const VIRTUAL_ADAPTER_REGEX =
  /vethernet|virtualbox|vbox|vmware|vmnet|docker|hyper-v|wsl|tun|tap|utun|wg|tailscale|zerotier|hamachi|loopback|bridge|br-/i;

function isPrivateLanIpv4(ip: string): boolean {
  if (ip.startsWith('192.168.')) return true;
  if (ip.startsWith('10.')) return true;
  const match172 = /^172\.(\d{1,3})\./.exec(ip);
  if (match172) {
    const second = Number(match172[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

function scoreInterface(name: string, address: string): number {
  let score = 0;
  const isVirtual = VIRTUAL_ADAPTER_REGEX.test(name);
  if (!isVirtual) score += 100;
  if (isPrivateLanIpv4(address)) score += 50;
  if (address.startsWith('192.168.')) score += 20;
  if (/wi-?fi|wlan|wireless|ethernet|eth\d|en\d|wlp|enp/i.test(name)) score += 15;
  return score;
}

export function getServerNetworkInfo(portOverride?: number): ServerNetworkInfo {
  const port = Number(portOverride || process.env.PORT || 3000);
  const hostname = os.hostname();
  const nets = os.networkInterfaces();

  const rawOptions: Array<NetworkInterfaceOption & { score: number }> = [];
  const seenAddresses = new Set<string>();

  for (const [name, entries] of Object.entries(nets)) {
    if (!entries) continue;
    for (const entry of entries) {
      const isIpv4 = entry.family === 'IPv4' || (entry.family as unknown) === 4;
      if (!isIpv4 || entry.internal) continue;
      if (!entry.address || entry.address.startsWith('169.254.')) continue;
      if (seenAddresses.has(entry.address)) continue;
      seenAddresses.add(entry.address);

      const isVirtual = VIRTUAL_ADAPTER_REGEX.test(name);
      const url = `http://${entry.address}:${port}`;
      rawOptions.push({
        name,
        address: entry.address,
        url,
        isVirtual,
        preferred: false,
        score: scoreInterface(name, entry.address),
      });
    }
  }

  rawOptions.sort((a, b) => b.score - a.score || a.address.localeCompare(b.address));

  const interfaces: NetworkInterfaceOption[] = rawOptions.map((item, idx) => ({
    name: item.name,
    address: item.address,
    url: item.url,
    isVirtual: item.isVirtual,
    preferred: idx === 0,
  }));

  return {
    port,
    hostname,
    recommendedUrl: interfaces[0]?.url || null,
    interfaces,
  };
}

export function isLocalhostUrl(urlOrHost: string): boolean {
  const raw = urlOrHost.trim().toLowerCase();
  if (!raw) return false;
  if (raw.startsWith('file://') || raw.startsWith('capacitor://')) return true;
  try {
    const parsed = new URL(raw.includes('://') ? raw : `http://${raw}`);
    const host = parsed.hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return raw.includes('localhost') || raw.includes('127.0.0.1');
  }
}
