const textPrefix = /^\s*(?:<!doctype|<html|<head|<body|\{|\[)/i

const matchesAscii = (bytes: Uint8Array, offset: number, value: string) => {
  if (bytes.length < offset + value.length) return false
  for (let index = 0; index < value.length; index++) {
    if (bytes[offset + index] !== value.charCodeAt(index)) return false
  }
  return true
}

const isLikelyText = (bytes: Uint8Array) => {
  if (!bytes.length) return true
  let control = 0
  for (const byte of bytes) {
    if (byte === 0) return false
    if (byte < 0x09 || (byte > 0x0d && byte < 0x20)) control++
  }
  if (control > Math.max(1, Math.floor(bytes.length / 10))) return false
  const text = Array.from(bytes.slice(0, 128), byte => String.fromCharCode(byte)).join('')
  return textPrefix.test(text)
}

const validateFlacStreamInfo = (bytes: Uint8Array) => {
  if (bytes.length < 42 || !matchesAscii(bytes, 0, 'fLaC')) return false
  const metadataType = bytes[4] & 0x7f
  const metadataLength = (bytes[5] << 16) | (bytes[6] << 8) | bytes[7]
  if (metadataType !== 0 || metadataLength !== 34) return false
  const sampleRate = (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >>> 4)
  const channels = ((bytes[20] >>> 1) & 0x07) + 1
  const bitsPerSample = (((bytes[20] & 0x01) << 4) | (bytes[21] >>> 4)) + 1
  const totalSamples = ((bytes[21] & 0x0f) * 0x100000000) + (((bytes[22] << 24) | (bytes[23] << 16) | (bytes[24] << 8) | bytes[25]) >>> 0)
  return sampleRate >= 1 && sampleRate <= 655350 && channels >= 1 && channels <= 8 &&
    bitsPerSample >= 4 && bitsPerSample <= 32 && totalSamples > 0
}

export const validateAudioPrefix = (extension: string, bytes: Uint8Array, fileSize: number) => {
  if (fileSize <= 0 || bytes.length === 0 || isLikelyText(bytes)) return false
  switch (extension.toLowerCase()) {
    case 'flac':
      return validateFlacStreamInfo(bytes)
    case 'mp3': {
      if (matchesAscii(bytes, 0, 'ID3')) return true
      for (let index = 0; index < Math.min(bytes.length - 1, 4096); index++) {
        if (bytes[index] === 0xff && (bytes[index + 1] & 0xe0) === 0xe0) return true
      }
      return false
    }
    case 'ogg': {
      for (let index = 0; index <= Math.min(bytes.length - 4, 256); index++) {
        if (matchesAscii(bytes, index, 'OggS')) return true
      }
      return false
    }
    case 'wav':
      return matchesAscii(bytes, 0, 'RIFF') && matchesAscii(bytes, 8, 'WAVE')
    case 'm4a':
      return matchesAscii(bytes, 4, 'ftyp')
    case 'aac':
      return (bytes[0] === 0xff && (bytes[1] & 0xf0) === 0xf0) || matchesAscii(bytes, 4, 'ftyp')
    case 'ape':
      return matchesAscii(bytes, 0, 'MAC ')
    default:
      return true
  }
}

export const isRejectedTextContentType = (contentType: string) => {
  return /^(?:text\/|application\/(?:json|xml|xhtml\+xml))/i.test(contentType.trim())
}
