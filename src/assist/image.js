// @ts-check
/**
 * 畫面辨識用的影像工具（零依賴，Node 與瀏覽器共用的部分只有純函式；PNG 解碼用 Node 的 zlib）。
 *
 * 影像一律是 {width, height, data}，data 是 RGBA 每像素 4 bytes（與瀏覽器的 ImageData 相同）。
 */

/** @typedef {{width:number, height:number, data:Uint8Array|Uint8ClampedArray}} Image */

/**
 * 解 PNG（8 位元、非交錯；色彩類型 RGB、RGBA、灰階、灰階＋透明）。瀏覽器 canvas.toBlob 存的就是這種。
 * @param {Uint8Array} buf
 * @param {(data: Uint8Array) => Uint8Array} inflate  zlib inflate（Node：zlib.inflateSync）
 * @returns {Image}
 */
export function decodePng(buf, inflate) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) throw new Error('不是 PNG');
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  /** @type {Uint8Array[]} */
  const idat = [];
  while (pos < buf.length) {
    const len = view.getUint32(pos);
    const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = view.getUint32(pos + 8);
      height = view.getUint32(pos + 12);
      const depth = body[8];
      colorType = body[9];
      if (depth !== 8 || body[12] !== 0) throw new Error('只支援 8 位元、非交錯的 PNG');
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`不支援的 PNG 色彩類型 ${colorType}`);
  let total = 0;
  for (const c of idat) total += c.length;
  const packed = new Uint8Array(total);
  let off = 0;
  for (const c of idat) {
    packed.set(c, off);
    off += c.length;
  }
  const raw = inflate(packed);
  const stride = width * channels;
  const cur = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  const data = new Uint8Array(width * height * 4);
  let p = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[p++];
    for (let i = 0; i < stride; i++) {
      const x = raw[p++];
      const a = i >= channels ? cur[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let v;
      switch (filter) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: {
          const pp = a + b - c;
          const pa = Math.abs(pp - a);
          const pb = Math.abs(pp - b);
          const pc = Math.abs(pp - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`PNG 濾波 ${filter} 不正確`);
      }
      cur[i] = v & 255;
    }
    for (let xx = 0; xx < width; xx++) {
      const o = (y * width + xx) * 4;
      const s = xx * channels;
      if (channels >= 3) {
        data[o] = cur[s];
        data[o + 1] = cur[s + 1];
        data[o + 2] = cur[s + 2];
        data[o + 3] = channels === 4 ? cur[s + 3] : 255;
      } else {
        data[o] = data[o + 1] = data[o + 2] = cur[s];
        data[o + 3] = channels === 2 ? cur[s + 1] : 255;
      }
    }
    prev.set(cur);
  }
  return { width, height, data };
}

/**
 * 依 point(u, v) 把一塊區域取樣成 w×h 的 RGB 向量（0..1）：(u, v) ∈ [0,1]² 是區域裡的相對位置，
 * point 回傳邏輯座標，map 再換成像素（像素 = 邏輯 × s + o）。
 * @param {Image} img
 * @param {(u:number, v:number) => [number, number]} point
 * @param {{sx:number, sy:number, ox?:number, oy?:number}} map
 * @param {number} w @param {number} h
 * @returns {Float32Array}
 */
export function sampleGrid(img, point, map, w, h) {
  const out = new Float32Array(w * h * 3);
  const ox = map.ox ?? 0;
  const oy = map.oy ?? 0;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const [lx, ly] = point((i + 0.5) / w, (j + 0.5) / h);
      bilinear(img, lx * map.sx + ox - 0.5, ly * map.sy + oy - 0.5, out, (j * w + i) * 3);
    }
  }
  return out;
}

/**
 * @param {Image} img @param {number} x @param {number} y @param {Float32Array} out @param {number} o
 */
function bilinear(img, x, y, out, o) {
  const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(img.height - 1, Math.floor(y)));
  const x1 = Math.min(img.width - 1, x0 + 1);
  const y1 = Math.min(img.height - 1, y0 + 1);
  const fx = Math.max(0, Math.min(1, x - x0));
  const fy = Math.max(0, Math.min(1, y - y0));
  const d = img.data;
  const W = img.width;
  for (let c = 0; c < 3; c++) {
    const a = d[(y0 * W + x0) * 4 + c];
    const b = d[(y0 * W + x1) * 4 + c];
    const e = d[(y1 * W + x0) * 4 + c];
    const f = d[(y1 * W + x1) * 4 + c];
    out[o + c] = ((a * (1 - fx) + b * fx) * (1 - fy) + (e * (1 - fx) + f * fx) * fy) / 255;
  }
}

/**
 * 減去平均、除以長度（對亮度與對比不敏感的比對用）。
 * @param {Float32Array} v
 * @returns {Float32Array}
 */
export function normalize(v) {
  let mean = 0;
  for (const x of v) mean += x;
  mean /= v.length;
  let ss = 0;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) {
    out[i] = v[i] - mean;
    ss += out[i] * out[i];
  }
  const n = Math.sqrt(ss) || 1;
  for (let i = 0; i < v.length; i++) out[i] /= n;
  return out;
}

/** @param {Float32Array} a @param {Float32Array} b */
export function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
