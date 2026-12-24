// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
// The ids of the things in a document. In an .ifcx the path of a node is a UUID (openaec/GIDS.md).
const format = (b: Uint8Array) => Array.from(b, (x, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + x.toString(16).padStart(2, "0")).join("");

/** A new id. `crypto.randomUUID` is only there on https and localhost. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 15) | 64;
  b[8] = (b[8]! & 63) | 128;
  return format(b);
}

/** The UUID for an id of an older file: the same every time that file is opened, so a script that read an id can use it
 * the next time. `within` is the id of the document, as `wall-1` is in every file. */
export function idFrom(old: string, within = ""): string {
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(old)) return old;
  const b = new Uint8Array(16);
  for (let part = 0; part < 4; part++) {
    let hash = 0x811c9dc5 ^ part;
    for (const c of `${part}|${within}|${old}`) hash = Math.imul(hash ^ c.codePointAt(0)!, 0x01000193);
    hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
    hash ^= hash >>> 13;
    new DataView(b.buffer).setUint32(part * 4, hash >>> 0);
  }
  b[6] = (b[6]! & 15) | 128;
  b[8] = (b[8]! & 63) | 128;
  return format(b);
}
