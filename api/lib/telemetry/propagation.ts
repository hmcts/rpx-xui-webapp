import { getConfigValue } from '../../configuration';

let cachedHosts: Set<string> | undefined;

function collectHosts(node: unknown, hosts: Set<string>): void {
  if (typeof node === 'string') {
    try {
      const url = new URL(node);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        hosts.add(url.host.toLowerCase());
      }
    } catch {
      // not a URL
    }
  } else if (node && typeof node === 'object') {
    Object.values(node).forEach((value) => collectHosts(value, hosts));
  }
}

/** Hosts of every URL under the `services` config section: the only places a traceparent is sent. */
export function getServiceHosts(): Set<string> {
  if (!cachedHosts) {
    const hosts = new Set<string>();
    try {
      collectHosts(getConfigValue<unknown>('services'), hosts);
    } catch {
      // no services configured
    }
    cachedHosts = hosts;
  }
  return cachedHosts;
}

export function resetServiceHostsCache(): void {
  cachedHosts = undefined;
}

export function isAllowedPropagationHost(url?: string, baseURL?: string): boolean {
  if (!url) {
    return false;
  }
  try {
    const target = new URL(url, baseURL);
    return getServiceHosts().has(target.host.toLowerCase());
  } catch {
    return false;
  }
}
