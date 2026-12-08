/**
 * API client for Interview Live Copilot REST and SSE endpoints.
 */

const TOKEN_KEY = "ilc_jwt_token";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function parseError(resp) {
  try {
    const data = await resp.json();
    if (typeof data.detail === "string") return data.detail;
    if (Array.isArray(data.detail) && data.detail[0]?.msg) return data.detail[0].msg;
  } catch {
    // fall through
  }
  return `Request failed (${resp.status})`;
}

export async function apiFetch(path, options = {}) {
  const token = getToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const resp = await fetch(path, { ...options, headers });
  if (!resp.ok) {
    const message = await parseError(resp);
    const err = new Error(message);
    err.status = resp.status;
    throw err;
  }

  if (resp.status === 204) return null;
  const contentType = resp.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return resp.json();
  }
  return resp.text();
}

export async function streamAnswerSSE(payload, handlers, abortSignal) {
  const token = getToken();
  const resp = await fetch("/api/copilot/answer", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
    signal: abortSignal,
  });

  if (!resp.ok) {
    throw new Error(await parseError(resp));
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() || "";

    for (const frame of frames) {
      if (!frame.trim()) continue;
      let eventName = "message";
      const dataLines = [];

      for (const line of frame.split("\n")) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trim());
        }
      }

      if (!dataLines.length) continue;
      let parsed;
      try {
        parsed = JSON.parse(dataLines.join("\n"));
      } catch {
        continue;
      }

      if (eventName === "meta" && handlers.onMeta) handlers.onMeta(parsed);
      else if (eventName === "reasoning" && handlers.onReasoning) handlers.onReasoning(parsed);
      else if (eventName === "delta" && handlers.onDelta) handlers.onDelta(parsed);
      else if (eventName === "saved" && handlers.onSaved) handlers.onSaved(parsed);
      else if (eventName === "done" && handlers.onDone) handlers.onDone(parsed);
      else if (eventName === "error" && handlers.onError) handlers.onError(parsed);
    }
  }
}
