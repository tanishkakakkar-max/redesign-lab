// fetch() for the app's own API. If the deployment has an ACCESS_CODE, the server answers 401
// { accessCode: true }; we ask once, remember the code in this browser, and retry.

const KEY = "redesign-lab:access-code";
let asking: Promise<string | null> | null = null;

function stored(): string {
  try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; }
}

function ask(): Promise<string | null> {
  // One prompt even when several requests hit 401 at once.
  asking ??= Promise.resolve().then(() => {
    const code = window.prompt("Claude and saved designs need an access code. No code? Press Cancel to carry on without them.\nAccess code:");
    if (code) { try { localStorage.setItem(KEY, code); } catch { /* private mode: keep for this request only */ } }
    setTimeout(() => { asking = null; }, 0);
    return code || null;
  });
  return asking;
}

/** `prompt: false` for background loads: return the 401 instead of asking (the user hasn't clicked anything). */
export async function apiFetch(url: string, init: RequestInit = {}, opts: { prompt?: boolean } = {}): Promise<Response> {
  const send = (code: string) => fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), ...(code ? { "x-access-code": code } : {}) } });
  const res = await send(stored());
  if (res.status !== 401) return res;
  const body = await res.clone().json().catch(() => ({}));
  if (!(body as { accessCode?: boolean }).accessCode || opts.prompt === false) return res;
  const code = await ask();
  return code ? send(code) : res;
}
