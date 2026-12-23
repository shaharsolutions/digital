'use strict';
const {inflateSync, crc32} = require('node:zlib');

// Only accept the fixed resolution of the signing canvas. Cap compressed and
// decompressed bytes independently before inspecting any pixels.
const WIDTH = 720;
const HEIGHT = 220;
const HEADER = Buffer.from('89504e470d0a1a0a', 'hex');

function paeth(a, b, c) {
  const p = a + b - c;
  const da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
  return da <= db && da <= dc ? a : db <= dc ? b : c;
}

function visibleStroke(raw, channels) {
  const stride = WIDTH * channels + 1;
  if (raw.length !== HEIGHT * stride) return false;
  let ink = 0;
  for (let row = 0; row < raw.length; row += stride) {
    const filter = raw[row];
    if (filter > 4) return false;
    for (let i = row + 1; i < row + stride; i++) {
      const left = i > row + channels ? raw[i - channels] : 0;
      const up = row ? raw[i - stride] : 0;
      const corner = row && i > row + channels ? raw[i - stride - channels] : 0;
      if (filter === 1) raw[i] += left;
      if (filter === 2) raw[i] += up;
      if (filter === 3) raw[i] += (left + up) >> 1;
      if (filter === 4) raw[i] += paeth(left, up, corner);
    }
    for (let i = row + 1; i < row + stride; i += channels) {
      const alpha = channels === 4 ? raw[i + 3] : 255;
      if (alpha * (765 - raw[i] - raw[i + 1] - raw[i + 2]) > 255 * 120) ink++;
    }
  }
  // The pen is 4px wide. Ignore taps and near-uniform fills.
  return ink >= 48 && ink < WIDTH * HEIGHT * 0.95;
}

function signedCanvas(encoded) {
  if (typeof encoded !== 'string' || encoded.length > 512 * 1024 || encoded.length % 4 !== 0) return false;
  try {
    const data = Buffer.from(encoded, 'base64');
    if (!data.subarray(0, 8).equals(HEADER) || data.toString('base64') !== encoded) return false;
    let channels;
    const chunks = [];
    for (let pos = 8; pos + 12 <= data.length;) {
      const size = data.readUInt32BE(pos);
      const end = pos + 8 + size;
      if (end + 4 > data.length) return false;
      const type = data.toString('latin1', pos + 4, pos + 8);
      if (crc32 && crc32(data.subarray(pos + 4, end)) !== data.readUInt32BE(end)) return false;
      if (pos === 8) {
        if (type !== 'IHDR' || size !== 13 || data.readUInt32BE(16) !== WIDTH ||
            data.readUInt32BE(20) !== HEIGHT || data[24] !== 8 || ![2, 6].includes(data[25]) ||
            data[26] || data[27] || data[28]) return false;
        channels = data[25] === 6 ? 4 : 3;
      } else if (type === 'IDAT') {
        chunks.push(data.subarray(pos + 8, end));
      } else if (type === 'IEND') {
        if (size || end + 4 !== data.length || !chunks.length) return false;
        const limit = HEIGHT * (WIDTH * channels + 1);
        return visibleStroke(inflateSync(Buffer.concat(chunks), {maxOutputLength: limit}), channels);
      } else if (!/^[a-z][A-Za-z]{3}$/.test(type) || ['tRNS', 'acTL', 'fcTL', 'fdAT'].includes(type)) {
        return false;
      }
      pos = end + 4;
    }
  } catch {
    return false;
  }
  return false;
}

function signingError(signature) {
  const name = signature?.name;
  if (typeof name !== 'string' || name.length > 240 ||
      name.trim().split(/\s+/u).filter(part => /\p{L}/u.test(part)).length < 2) {
    return {field: 'signer-name', error: 'יש להזין שם פרטי ושם משפחה של החותם.'};
  }
  if (!signedCanvas(signature.png)) {
    return {field: 'signature', error: 'יש לחתום על המסך. לחיצה בודדת אינה מספיקה.'};
  }
  if (signature.accepted !== true) {
    return {field: 'accept-terms', error: 'יש לאשר את תנאי ההסכם.'};
  }
  return null;
}

module.exports = {signingError};
