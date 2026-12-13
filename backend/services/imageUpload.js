const sharp = require('sharp');

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_PIXELS = 12_000_000;
const MAX_SIDE = 8192;
const MAX_FRAMES = 100;
const FORMATS = {
  jpeg: { extension: 'jpg', mime: 'image/jpeg' },
  png: { extension: 'png', mime: 'image/png' },
  webp: { extension: 'webp', mime: 'image/webp' },
  gif: { extension: 'gif', mime: 'image/gif' },
};
const PNG_CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

class ImageError extends Error {
  constructor(message, status = 415) {
    super(message);
    this.status = status;
  }
}

function detectFormat(data) {
  if (data.length < 12) return null;
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpeg';
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  const header = data.toString('ascii', 0, 12);
  if (header.startsWith('RIFF') && header.endsWith('WEBP')) return 'webp';
  if (header.startsWith('GIF87a') || header.startsWith('GIF89a')) return 'gif';
  return null;
}

function isCompleteImage(data, format) {
  if (format === 'jpeg') return data.readUInt16BE(data.length - 2) === 0xffd9;
  if (format === 'gif') return data[data.length - 1] === 0x3b;
  if (format === 'webp') return data.readUInt32LE(4) + 8 === data.length;

  for (let offset = 8; offset + 12 <= data.length;) {
    const length = data.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > data.length) return false;
    // The decoder may ignore CRC errors in ancillary PNG chunks.
    let crc = 0xffffffff;
    for (let i = offset + 4; i < end - 4; i += 1) {
      crc = (crc >>> 8) ^ PNG_CRC_TABLE[(crc ^ data[i]) & 0xff];
    }
    if (((crc ^ 0xffffffff) >>> 0) !== data.readUInt32BE(end - 4)) return false;
    if (data.toString('ascii', offset + 4, offset + 8) === 'IEND') {
      return length === 0 && end === data.length;
    }
    offset = end;
  }
  return false;
}

async function sanitizeImage(data, { legacy = false } = {}) {
  if (data.length > MAX_BYTES) throw new ImageError('Image must be 4MB or smaller', 413);
  const format = detectFormat(data);
  if (!format) throw new ImageError('Upload a JPG, PNG, WEBP or GIF image');
  if (!legacy && !isCompleteImage(data, format)) throw new ImageError('Image is invalid or corrupted');

  try {
    const input = { failOn: 'warning', limitInputPixels: MAX_PIXELS };
    const { format: decoded, width, height, pageHeight, pages = 1 } = await sharp(data, input).metadata();
    if (decoded !== format || !width || !height) throw new ImageError('Invalid image');
    const frameHeight = pageHeight || height;
    if (width > MAX_SIDE || frameHeight > MAX_SIDE || pages > MAX_FRAMES ||
        width * frameHeight * pages > MAX_PIXELS) {
      throw new ImageError('Image dimensions or animation exceed upload limits', 413);
    }

    // Encoding from pixels discards input metadata and any trailing bytes.
    const encoder = sharp(data, { ...input, animated: true }).autoOrient();
    const output = await encoder.toFormat(format, format === 'gif' ? { keepDuplicateFrames: true } : {}).toBuffer();
    if (output.length > MAX_BYTES) throw new ImageError('Encoded image must be 4MB or smaller', 413);
    return { data: output, ...FORMATS[format] };
  } catch (error) {
    if (error instanceof ImageError) throw error;
    if (error.message.includes('pixel limit')) {
      throw new ImageError('Image dimensions exceed upload limits', 413);
    }
    throw new ImageError('Image is invalid or corrupted');
  }
}

// Bound simultaneous multipart buffers and image decodes on each process.
let active = 0;
const waiting = [];

function releaseImageSlot() {
  const next = waiting.shift();
  if (next) next(releaseImageSlot);
  else active -= 1;
}

function tryAcquireImageSlot() {
  if (active >= 3) return null;
  active += 1;
  return releaseImageSlot;
}

function waitForImageSlot() {
  const release = tryAcquireImageSlot();
  if (release || waiting.length >= 24) return Promise.resolve(release);
  return new Promise((resolve) => waiting.push(resolve));
}

module.exports = { sanitizeImage, ImageError, MAX_BYTES, tryAcquireImageSlot, waitForImageSlot };
