function buildRequestInit(method, body, headers) {
  const init = { method, headers: { ...(headers || {}) } };

  if (body === undefined) {
    return init;
  }

  if (body instanceof FormData) {
    init.body = body;
    return init;
  }

  if (typeof body === "string") {
    init.body = body;
    return init;
  }

  init.headers["Content-Type"] = "application/json";
  init.body = JSON.stringify(body);
  return init;
}

async function parseResponseBody(response) {
  const contentType = response.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    return response.json().catch(() => null);
  }

  return response.text().catch(() => "");
}

export async function request(url, { method = "GET", body, headers } = {}) {
  const response = await fetch(url, buildRequestInit(method, body, headers));
  const parsed = await parseResponseBody(response);

  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`);
    error.status = response.status;
    error.body = parsed;
    throw error;
  }

  return parsed;
}

export function getJson(url) {
  return request(url);
}

export function postJson(url, body) {
  return request(url, { method: "POST", body });
}

export function postForm(url, formData) {
  return request(url, { method: "POST", body: formData });
}
