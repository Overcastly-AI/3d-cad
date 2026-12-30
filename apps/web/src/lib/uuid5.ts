/**
 * Name-based ids (RFC 9562, version 5): the id of a copy a component pattern or
 * mirror places, as `pattern_copy_id` and `mirror_copy_id` in loft_wire make
 * it. The browser's own SHA-1 is asynchronous and missing on plain http.
 */
const rotate = (value: number, by: number) =>
  (value << by) | (value >>> (32 - by));

function sha1(data: Uint8Array): Uint8Array {
  const size = ((data.length + 8) >> 6) + 1;
  const bytes = new Uint8Array(size * 64);
  bytes.set(data);
  bytes[data.length] = 0x80;
  const view = new DataView(bytes.buffer);
  view.setUint32(bytes.length - 4, data.length * 8);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const w = new Int32Array(80);
  for (let block = 0; block < bytes.length; block += 64) {
    for (let i = 0; i < 80; i += 1) {
      w[i] =
        i < 16
          ? view.getInt32(block + i * 4)
          : rotate(w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!, 1);
    }
    let [a, b, c, d, e] = h as [number, number, number, number, number];
    for (let i = 0; i < 80; i += 1) {
      const [f, k] =
        i < 20
          ? [(b & c) | (~b & d), 0x5a827999]
          : i < 40
            ? [b ^ c ^ d, 0x6ed9eba1]
            : i < 60
              ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc]
              : [b ^ c ^ d, 0xca62c1d6];
      const next = (rotate(a, 5) + f + e + k + w[i]!) | 0;
      [a, b, c, d, e] = [next, a, rotate(b, 30), c, d];
    }
    [a, b, c, d, e].forEach((value, i) => {
      h[i] = (h[i]! + value) | 0;
    });
  }
  const out = new DataView(new ArrayBuffer(20));
  h.forEach((value, i) => out.setInt32(i * 4, value));
  return new Uint8Array(out.buffer);
}

export function uuid5(namespace: string, name: string): string {
  const space = namespace.replaceAll("-", "").match(/../g) ?? [];
  const text = new TextEncoder().encode(name);
  const id = sha1(
    new Uint8Array([...space.map((byte) => parseInt(byte, 16)), ...text]),
  ).slice(0, 16);
  id[6] = (id[6]! & 0x0f) | 0x50;
  id[8] = (id[8]! & 0x3f) | 0x80;
  const hex = [...id].map((byte) => byte.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4),
    hex.slice(4, 6),
    hex.slice(6, 8),
    hex.slice(8, 10),
    hex.slice(10),
  ]
    .map((part) => part.join(""))
    .join("-");
}
