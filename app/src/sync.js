export const account = () =>
  JSON.parse(localStorage.getItem("xnm.account") || "null");
export async function request(payload, identity = account()) {
  if (!identity) throw Error("请先连接同步服务");
  const endpoint = new URL(identity.host);
  if (
    endpoint.protocol !== "https:" &&
    !(
      endpoint.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(endpoint.hostname)
    )
  )
    throw Error("远程服务需要 HTTPS");
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(new URL("/v1", endpoint), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${identity.code}`,
      },
      credentials: "omit",
      redirect: "error",
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await res.json();
    if (!res.ok) throw Error(data.error || "服务异常");
    return data;
  } finally {
    clearTimeout(timer);
  }
}
export function mediaKey(value) {
  let h1 = 2166136261,
    h2 = 5381;
  for (const c of value) {
    h1 = Math.imul(h1 ^ c.charCodeAt(0), 16777619);
    h2 = Math.imul(h2, 33) ^ c.charCodeAt(0);
  }
  return [h1, h2].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");
}
