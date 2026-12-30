const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])
const HEX = '0123456789abcdef'
const words = new Uint32Array(64)

const encodeUtf8 = (value: string): Uint8Array => {
  const length = value.length
  let ascii = true
  for (let index = 0; index < length; index++) {
    if (value.charCodeAt(index) > 0x7f) {
      ascii = false
      break
    }
  }
  let bytes: Uint8Array
  let offset = 0
  if (ascii) {
    const paddedLength = ((length + 72) >> 6) << 6
    bytes = new Uint8Array(paddedLength)
    for (let index = 0; index < length; index++) bytes[index] = value.charCodeAt(index)
    offset = length
  } else {
    bytes = new Uint8Array(length * 3 + 72)
    for (let index = 0; index < length; index++) {
      let codePoint = value.charCodeAt(index)
      if (codePoint >= 0xd800 && codePoint <= 0xdbff && index + 1 < length) {
        const next = value.charCodeAt(index + 1)
        if (next >= 0xdc00 && next <= 0xdfff) {
          codePoint = 0x10000 + ((codePoint - 0xd800) << 10) + (next - 0xdc00)
          index++
        }
      }
      if (codePoint <= 0x7f) {
        bytes[offset++] = codePoint
      } else if (codePoint <= 0x7ff) {
        bytes[offset++] = 0xc0 | (codePoint >>> 6)
        bytes[offset++] = 0x80 | (codePoint & 0x3f)
      } else if (codePoint <= 0xffff) {
        bytes[offset++] = 0xe0 | (codePoint >>> 12)
        bytes[offset++] = 0x80 | ((codePoint >>> 6) & 0x3f)
        bytes[offset++] = 0x80 | (codePoint & 0x3f)
      } else {
        bytes[offset++] = 0xf0 | (codePoint >>> 18)
        bytes[offset++] = 0x80 | ((codePoint >>> 12) & 0x3f)
        bytes[offset++] = 0x80 | ((codePoint >>> 6) & 0x3f)
        bytes[offset++] = 0x80 | (codePoint & 0x3f)
      }
    }
  }
  const paddedLength = ((offset + 72) >> 6) << 6
  bytes[offset] = 0x80
  const bitLength = offset * 8
  const high = Math.floor(bitLength / 0x100000000)
  const low = bitLength >>> 0
  const base = paddedLength - 8
  bytes[base] = (high >>> 24) & 0xff
  bytes[base + 1] = (high >>> 16) & 0xff
  bytes[base + 2] = (high >>> 8) & 0xff
  bytes[base + 3] = high & 0xff
  bytes[base + 4] = (low >>> 24) & 0xff
  bytes[base + 5] = (low >>> 16) & 0xff
  bytes[base + 6] = (low >>> 8) & 0xff
  bytes[base + 7] = low & 0xff
  return paddedLength === bytes.length ? bytes : bytes.subarray(0, paddedLength)
}

let cachedInput: string | null = null
let cachedResult = ''

const MAX_CACHED_LENGTH = 1024 * 1024

export const sha256Hex = (value: string) => {
  if (value === cachedInput) return cachedResult
  const bytes = encodeUtf8(value)
  const paddedLength = bytes.length
  let h0 = 0x6a09e667
  let h1 = 0xbb67ae85
  let h2 = 0x3c6ef372
  let h3 = 0xa54ff53a
  let h4 = 0x510e527f
  let h5 = 0x9b05688c
  let h6 = 0x1f83d9ab
  let h7 = 0x5be0cd19

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index++) {
      const start = offset + index * 4
      words[index] = (
        (bytes[start] << 24) |
        (bytes[start + 1] << 16) |
        (bytes[start + 2] << 8) |
        bytes[start + 3]
      ) >>> 0
    }
    for (let index = 16; index < 64; index++) {
      const w15 = words[index - 15]
      const w2 = words[index - 2]
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3)
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10)
      words[index] = (words[index - 16] + s0 + words[index - 7] + s1) >>> 0
    }

    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    let f = h5
    let g = h6
    let h = h7
    for (let index = 0; index < 64; index++) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
      const ch = (e & f) ^ (~e & g)
      const temp1 = (h + s1 + ch + K[index] + words[index]) >>> 0
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (s0 + maj) >>> 0
      h = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
    h5 = (h5 + f) >>> 0
    h6 = (h6 + g) >>> 0
    h7 = (h7 + h) >>> 0
  }

  let result = ''
  for (const value of [h0, h1, h2, h3, h4, h5, h6, h7]) {
    for (let shift = 28; shift >= 0; shift -= 4) result += HEX[(value >>> shift) & 0xf]
  }
  if (value.length <= MAX_CACHED_LENGTH) {
    cachedInput = value
    cachedResult = result
  } else {
    cachedInput = null
    cachedResult = ''
  }
  return result
}
