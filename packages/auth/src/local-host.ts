const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Whether a URL's host is this machine, where plain HTTP is acceptable. */
export function isLocalHost(url: URL): boolean {
  return LOCAL_HOSTS.has(url.hostname);
}
