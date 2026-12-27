const viteEnvironment = import.meta.env || {};
const configuredBase = viteEnvironment.VITE_API_BASE_URL?.trim() || '';
// Local requests stay same-origin and use Vite's proxy, including when its port changes.
export const API_BASE_URL = viteEnvironment.DEV ? '' : configuredBase.replace(/\/+$/, '');

export function apiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export function webSocketUrl(path, currentOrigin = globalThis.window?.location?.origin) {
  const address = new URL(path, API_BASE_URL || currentOrigin);
  address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
  return address.toString();
}
