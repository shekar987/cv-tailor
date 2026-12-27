const reserved = new Set(["www","app","api","support","docs","status"]);
export function pinpointHost(host: string) {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.pinpointhq\.com$/.test(host) &&
    !reserved.has(host.split(".")[0]);
}

export function pinpointId(path: string) {
  return /^\/en\/postings\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?:\/applications(?:\/new)?)?\/?$/i.exec(path)?.[1]?.toLowerCase();
}
