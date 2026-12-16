// Inspect only ordinary single-disk ZIPs whose local and central directories agree.
// Unsupported encodings, extra fields and ambiguous layouts have no verdict.
function inspect(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u16 = (at) => view.getUint16(at, true);
  const u32 = (at) => view.getUint32(at, true);
  const end = bytes.length - 22;
  if (u32(end) !== 0x06054b50 || u32(end + 4) || u16(end + 20)) return null;
  const count = u16(end + 10);
  const central = u32(end + 16);
  if (count > 4096 || count !== u16(end + 8) || central + u32(end + 12) !== end) return null;
  let pos = central;
  let local = 0;
  let noLua = true;
  let noToc = true;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (let index = 0; index < count; index++) {
    if (u32(pos) !== 0x02014b50 || u32(pos + 42) !== local || u32(local) !== 0x04034b50) return null;
    const flags = u16(pos + 8);
    const method = u16(pos + 10);
    const size = u32(pos + 20);
    const nameSize = u16(pos + 28);
    if (flags & ~0x806 || ![0, 8].includes(method) || u16(pos + 30) || u16(pos + 34) || u16(local + 28)) return null;
    if (flags !== u16(local + 6) || method !== u16(local + 8) || nameSize !== u16(local + 26)) return null;
    if (u32(pos + 16) !== u32(local + 14) || size !== u32(local + 18) || u32(pos + 24) !== u32(local + 22)) return null;
    const nameBytes = bytes.subarray(pos + 46, pos + 46 + nameSize);
    if (nameBytes.length !== nameSize || !nameSize || !nameBytes.every((v, i) => v === bytes[local + 30 + i])) return null;
    const name = decoder.decode(nameBytes);
    if (name.includes("\0") || (!(flags & 0x800) && nameBytes.some((v) => v > 127))) return null;
    if (/\.lua$/i.test(name)) noLua = false;
    if (/\.toc$/i.test(name)) noToc = false;
    local += 30 + nameSize + size;
    pos += 46 + nameSize + u16(pos + 32);
  }
  return local === central && pos === end ? { noToc, noLua } : null;
}

export async function checkWowArchive(file) {
  try {
    let url = new URL(file.downloadUrl);
    const size = file.fileLength;
    const hash = file.hashes?.find((item) => item.algo === 1)?.value;
    if (!Number.isSafeInteger(size) || size < 22 || size > 8 * 1024 * 1024 || !/^[a-f0-9]{40}$/i.test(hash)) return null;
    const signal = AbortSignal.timeout(10000);
    let response;
    for (let hop = 0; hop <= 2; hop++) {
      if (url.protocol !== "https:" || !url.hostname.endsWith(".forgecdn.net") || url.port || url.username || url.password) return null;
      response = await fetch(url, { redirect: "manual", signal });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (!location) return null;
      url = new URL(location, url);
    }
    if (response.status !== 200 || !response.body) return null;
    const bytes = new Uint8Array(size);
    let written = 0;
    for await (const chunk of response.body) {
      bytes.set(chunk, written);
      written += chunk.length;
    }
    if (written !== size) return null;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
    if (Array.from(digest, (v) => v.toString(16).padStart(2, "0")).join("") !== hash.toLowerCase()) return null;
    try {
      return inspect(bytes) ?? "unsupported";
    } catch {
      return "unsupported";
    }
  } catch {
    return null;
  }
}
