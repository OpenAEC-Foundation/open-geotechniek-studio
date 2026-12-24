import i18next from "i18next";
import type { Diagnostic } from "../validation/report";

const m = (key: string, nl: string, vars?: Record<string, unknown>) =>
  i18next.t(`import:${key}`, { defaultValue: nl, ...vars }) as string;
export interface DecodedSource {
  text: string;
  diagnostics: Diagnostic[];
}
// Windows-1252, bytes 0x80 to 0x9F. The other bytes are the same as in Unicode.
const C1 = "€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ";
function windows1252(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return parts.join("").replace(/[\x80-\x9f]/g, (char) => C1[char.charCodeAt(0) - 128]);
}
/** Not every place the reader runs in has a decoder that refuses wrong bytes or knows another encoding. */
function isUtf8(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; ) {
    const lead = bytes[i];
    if (lead < 0x80) { i++; continue; }
    const more = lead >= 0xc2 && lead <= 0xdf ? 1 : lead >= 0xe0 && lead <= 0xef ? 2 : lead >= 0xf0 && lead <= 0xf4 ? 3 : 0;
    const low = lead === 0xe0 ? 0xa0 : lead === 0xf0 ? 0x90 : 0x80;
    const high = lead === 0xed ? 0x9f : lead === 0xf4 ? 0x8f : 0xbf;
    if (!more || !(bytes[i + 1] >= low && bytes[i + 1] <= high)) return false;
    for (let k = 2; k <= more; k++) if (!(bytes[i + k] >= 0x80 && bytes[i + k] <= 0xbf)) return false;
    i += more + 1;
  }
  return true;
}
/** Fatal UTF-8 detection avoids replacement characters; legacy single-byte files
 * are decoded as Windows-1252 with an explicit, position-aware audit trail. */
export function decodeSource(bytes: Uint8Array): DecodedSource {
  if (
    (bytes[0] === 255 && bytes[1] === 254) ||
    (bytes[0] === 254 && bytes[1] === 255)
  )
    throw new Error(
      m("encoding.utf16Unsupported", "UTF-16 wordt niet ondersteund. Sla het bronbestand op als UTF-8."),
    );
  if (isUtf8(bytes))
    return { text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes), diagnostics: [] };
  const diagnostics: Diagnostic[] = [
    {
      severity: "warning",
      code: "SOURCE_ENCODING",
      message:
        m("encoding.notUtf8", "Bron is geen geldige UTF-8; gedecodeerd als Windows-1252. Controleer de oorspronkelijke tekst."),
      line: 1,
      column: 1,
    },
  ];
  let line = 1,
    column = 1;
  for (const value of bytes) {
    if (value >= 128)
      diagnostics.push({
        severity: "warning",
        code: "ENCODING_CHARACTER",
        message: m("encoding.byteConverted", "Windows-1252 byte 0x{{hex}} omgezet naar Unicode (bytekolom).", { hex: value.toString(16) }),
        line,
        column,
      });
    if (value === 10) {
      line++;
      column = 1;
    } else column++;
  }
  return {
    text: windows1252(bytes),
    diagnostics,
  };
}
export async function readSourceFile(path: string): Promise<DecodedSource> {
  const { readFile } = await import("@tauri-apps/plugin-fs");
  return decodeSource(await readFile(path));
}
