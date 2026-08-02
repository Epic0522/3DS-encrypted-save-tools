import { Blowfish } from "egoroof-blowfish";
import { sha1 } from "js-sha1";
import Encoding from "encoding-japanese";
import catalogData from "./costume-catalog.json";

export class MegamiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MegamiError";
  }
}

export type FileSet = {
  label: string;
  files: Map<string, Uint8Array>;
  totalBytes: number;
};

export type EditOptions = {
  completeCollection: boolean;
  maxIngredients: boolean;
  names: NameEdits | null;
  maxOrbs: boolean;
  coin: number | null;
};

export type NameEdits = {
  girlName: string;
  girlReading: string;
  playerAddress: string;
  playerReading: string;
};

type Kind = "main" | "word" | "tu1" | "tu2" | "wm";
type CatalogRecord = { record_index: number; name: string; type: number; save_id: number };

const TITLE_ID = "0004000000190A00";
const OUTER_HEADER_SIZE = 0x18;
const WINE_MASK = 0x656e6957;
const OUTER_KEY = new TextEncoder().encode("Washi Washi D.O Gande=Yoizo(720-)");
const BODY_SIZES: Record<Kind, number> = {
  main: 0x167d8,
  word: 0x10e020,
  tu1: 0x21d78,
  tu2: 0x184,
  wm: 0x288,
};
const KINDS: Record<string, Kind> = {
  "main1.dat": "main",
  "main2.dat": "main",
  "word1.dat": "word",
  "word2.dat": "word",
  "tu1_1.dat": "tu1",
  "tu1_2.dat": "tu1",
  "tu2_1.dat": "tu2",
  "tu2_2.dat": "tu2",
  "wm.dat": "wm",
};
const EXTDATA_FILES = [
  "main1.dat", "main2.dat", "tu1_1.dat", "tu1_2.dat",
  "tu2_1.dat", "tu2_2.dat", "word1.dat", "word2.dat",
];
const INVENTORY_AREAS = [0x5c, 0x85c, 0x185c, 0x205c];
const INVENTORY_COUNTS = [512, 512, 512, 512];
const INVENTORY_TYPE_OFFSETS: Record<number, number> = {
  0: 0x5c,
  1: 0x85c,
  2: 0x185c,
  3: 0x205c,
};
const ORB_OFFSET = 0x40;
const COIN_A_OFFSET = 0x44;
const COIN_B_OFFSET = 0x285c;
const COIN_CHECKSUM_OFFSET = 0x296c;
const INGREDIENT_OFFSET = 0x2973;
const INGREDIENT_SLOTS = 200;
const ORB_LEDGER_TAG = 0x756b7574;
const ORB_LEDGER_DIGEST_OFFSETS = [0x15fbc, 0x1181c, 0x11820, 0x11824, 0x11828];
const ORB_LEDGER_PART_A_OFFSET = 0x15fe8;
const ORB_LEDGER_PART_B_OFFSET = 0x15f70;
const ORB_LEDGER_CUMULATIVE_OFFSET = 0x15f6c;
const MAX_ORBS_WITH_ALL_DLC = 45330;

function fail(message: string): never {
  throw new MegamiError(message);
}

function basename(input: string) {
  return input.replaceAll("\\", "/").split("/").filter(Boolean).at(-1) ?? input;
}

function same(left: Uint8Array, right: Uint8Array) {
  if (left.byteLength !== right.byteLength) return false;
  for (let i = 0; i < left.byteLength; i += 1) if (left[i] !== right[i]) return false;
  return true;
}

function concat(...parts: Uint8Array[]) {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function view(data: Uint8Array) {
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

function u32(data: Uint8Array, offset: number) {
  return view(data).getUint32(offset, true);
}

function setU32(data: Uint8Array, offset: number, value: number) {
  view(data).setUint32(offset, value >>> 0, true);
}

function packU32(...values: number[]) {
  const output = new Uint8Array(values.length * 4);
  values.forEach((value, index) => setU32(output, index * 4, value));
  return output;
}

function sha1Game(data: Uint8Array) {
  const raw = new Uint8Array(sha1.arrayBuffer(data));
  const output = new Uint8Array(raw.length);
  for (let offset = 0; offset < raw.length; offset += 4) {
    output[offset] = raw[offset + 3];
    output[offset + 1] = raw[offset + 2];
    output[offset + 2] = raw[offset + 1];
    output[offset + 3] = raw[offset];
  }
  return output;
}

export function crc32Raw(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = (crc ^ byte) >>> 0;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? ((crc >>> 1) ^ 0xedb88320) >>> 0 : crc >>> 1;
    }
  }
  return crc >>> 0;
}

function reverseBlockWords(data: Uint8Array) {
  if (data.byteLength % 8) fail("内部错误：Blowfish 数据没有按 8 字节对齐。");
  const output = new Uint8Array(data.byteLength);
  for (let offset = 0; offset < data.byteLength; offset += 8) {
    output[offset] = data[offset + 3];
    output[offset + 1] = data[offset + 2];
    output[offset + 2] = data[offset + 1];
    output[offset + 3] = data[offset];
    output[offset + 4] = data[offset + 7];
    output[offset + 5] = data[offset + 6];
    output[offset + 6] = data[offset + 5];
    output[offset + 7] = data[offset + 4];
  }
  return output;
}

type RawBlowfish = {
  _encodeECB(data: Uint8Array): Uint8Array;
  _decodeECB(data: Uint8Array): Uint8Array;
};

const outerCipher = new Blowfish(
  OUTER_KEY,
  Blowfish.MODE.ECB,
  Blowfish.PADDING.NULL,
) as unknown as RawBlowfish;

function blowfishTransform(data: Uint8Array, decrypt: boolean) {
  const prepared = reverseBlockWords(data);
  const transformed = decrypt
    ? outerCipher._decodeECB(prepared)
    : outerCipher._encodeECB(prepared);
  return reverseBlockWords(transformed);
}

function unpackOuter(encrypted: Uint8Array) {
  const outer = blowfishTransform(encrypted, true);
  if (outer.byteLength < OUTER_HEADER_SIZE) fail("存档外层过短。");
  const bodySize = u32(outer, 0x14);
  const end = OUTER_HEADER_SIZE + bodySize;
  if (end > outer.byteLength) fail("存档外层长度字段无效。");
  const body = outer.slice(OUTER_HEADER_SIZE, end);
  if (!same(outer.slice(0, 20), sha1Game(body))) fail("存档外层 SHA-1 校验失败。");
  return { body, tail: outer.slice(end) };
}

function packOuter(body: Uint8Array, tail: Uint8Array) {
  const outer = new Uint8Array(OUTER_HEADER_SIZE + body.byteLength + tail.byteLength);
  setU32(outer, 0x14, body.byteLength);
  outer.set(body, OUTER_HEADER_SIZE);
  outer.set(tail, OUTER_HEADER_SIZE + body.byteLength);
  outer.set(sha1Game(body), 0);
  if (outer.byteLength % 8) fail("重建后的外层没有按 8 字节对齐。");
  return blowfishTransform(outer, false);
}

export function parseConsoleId(text: string) {
  const normalized = text.trim();
  if (!/^[0-9a-f]{16}$/i.test(normalized)) {
    fail("主机 ID 必须是 16 位十六进制字符。");
  }
  let value = BigInt(`0x${normalized}`);
  const output = new Uint8Array(8);
  for (let index = 0; index < 8; index += 1) {
    output[index] = Number(value & 0xffn);
    value >>= 8n;
  }
  return output;
}

export class MegamiPrng {
  state = new Uint32Array([0x075bcd15, 0x159a55e5, 0x1f123bb5, 0x05491333]);

  constructor(seed: number) {
    const mixer = 0x00ac9365;
    let value = (seed ^ mixer) >>> 0;
    const spread = (mixer | (mixer << 24)) >>> 0;
    for (let index = 0; index < 100; index += 1) {
      value = (value ^ (spread >>> (value & 3))) >>> 0;
      value = (value ^ (value >>> 4) ^ (value >>> 3) ^ (value << 3) ^ (value << 4)) >>> 0;
      const mixed = (value ^ (value << 15)) >>> 0;
      const last = this.state[3];
      this.state.set([this.state[1], this.state[2], last, (mixed ^ (mixed >>> 4) ^ last ^ (last >>> 21)) >>> 0]);
    }
  }

  next() {
    const first = this.state[0];
    const last = this.state[3];
    let value = (first ^ (first << 15)) >>> 0;
    value = (value ^ (value >>> 4) ^ last ^ (last >>> 21)) >>> 0;
    this.state.set([this.state[1], this.state[2], last, value]);
    return value;
  }
}

function cryptInner(kind: Kind, body: Uint8Array, consoleId: Uint8Array) {
  if (body.byteLength !== BODY_SIZES[kind]) fail(`${kind} 内层大小错误。`);
  if (kind === "word") return body.slice();
  let prng = new MegamiPrng(crc32Raw(consoleId));
  const output = new Uint8Array(body.byteLength);
  if (kind === "main") {
    for (let i = 0; i < 0x12; i += 1) prng.next();
    for (let i = 0; i < body.byteLength; i += 1) output[i] = body[i] ^ (prng.next() & 0xff);
    return output;
  }
  if (kind === "tu1" || kind === "tu2") {
    for (let i = 0; i < 0x12; i += 1) prng.next();
    prng = new MegamiPrng(prng.next());
    for (let i = 0; i < 0x1c; i += 1) prng.next();
    for (let i = 0; i < body.byteLength; i += 1) output[i] = body[i] ^ (prng.next() & 0xff);
    return output;
  }
  for (let i = 0; i < 0x41; i += 1) prng.next();
  for (let i = 0; i < body.byteLength; i += 1) {
    prng.next();
    output[i] = body[i] ^ (prng.next() & 0xff);
  }
  return output;
}

function unpackFile(data: Uint8Array, kind: Kind, consoleId: Uint8Array) {
  const { body, tail } = unpackOuter(data);
  if (body.byteLength !== BODY_SIZES[kind]) fail(`${kind} 文件大小错误。`);
  return { plain: cryptInner(kind, body, consoleId), tail };
}

function packFile(plain: Uint8Array, kind: Kind, consoleId: Uint8Array, tail: Uint8Array) {
  return packOuter(cryptInner(kind, plain, consoleId), tail);
}

function updateInnerIntegrity(kind: Kind, source: Uint8Array) {
  const data = source.slice();
  if (kind === "main") data.set(sha1Game(data.slice(0x28, 0x28 + 0x167b0)), 4);
  if (kind === "word") data.set(sha1Game(data.slice(0x18, 0x18 + 0x167b0)), 4);
  if (kind === "tu1") {
    const digest = sha1Game(data.slice(0x18, 0x18 + 0x21d48));
    data.set(digest, 4);
    for (let i = 0; i < 5; i += 1) setU32(data, 0x21d60 + i * 4, u32(digest, i * 4) ^ WINE_MASK);
  }
  if (kind === "tu2") {
    const digest = sha1Game(data.slice(0x2c, 0x2c + 0x158));
    data.set(digest, 4);
    for (let i = 0; i < 5; i += 1) setU32(data, 0x18 + i * 4, u32(digest, i * 4) ^ WINE_MASK);
  }
  return data;
}

function verifyInner(kind: Kind, data: Uint8Array) {
  if (data.byteLength !== BODY_SIZES[kind]) return false;
  if (kind === "wm") return true;
  const rebuilt = updateInnerIntegrity(kind, data);
  if (!same(data.slice(4, 24), rebuilt.slice(4, 24))) return false;
  if (kind === "tu1" && !same(data.slice(0x21d60, 0x21d74), rebuilt.slice(0x21d60, 0x21d74))) return false;
  if (kind === "tu2" && !same(data.slice(0x18, 0x2c), rebuilt.slice(0x18, 0x2c))) return false;
  return true;
}

function inventoryProtectedValue(consoleId: Uint8Array, itemId: number, quantity: number) {
  const item = packU32(itemId);
  const consoleCrc = crc32Raw(consoleId);
  let prng = new MegamiPrng((consoleCrc ^ crc32Raw(item)) >>> 0);
  let value = 0;
  for (let i = 0; i < 12; i += 1) value = prng.next();
  prng = new MegamiPrng((value ^ consoleCrc) >>> 0);
  value = prng.next();
  for (let i = 0; i < quantity; i += 1) value = prng.next();
  return value & 0xffffff;
}

function validateInventory(main: Uint8Array, consoleId: Uint8Array) {
  INVENTORY_AREAS.forEach((base, area) => {
    for (let itemId = 0; itemId < INVENTORY_COUNTS[area]; itemId += 1) {
      const value = u32(main, base + itemId * 4);
      const quantity = (value >>> 24) & 0x7f;
      if ((value & 0xffffff) !== inventoryProtectedValue(consoleId, itemId, quantity)) {
        fail(`库存保护值错误：0x${(base + itemId * 4).toString(16).toUpperCase()}`);
      }
    }
  });
}

function rebindInventory(main: Uint8Array, sourceId: Uint8Array, targetId: Uint8Array) {
  validateInventory(main, sourceId);
  const data = main.slice();
  let changed = 0;
  INVENTORY_AREAS.forEach((base, area) => {
    for (let itemId = 0; itemId < INVENTORY_COUNTS[area]; itemId += 1) {
      const offset = base + itemId * 4;
      const old = u32(data, offset);
      const quantity = (old >>> 24) & 0x7f;
      const next = ((old & 0xff000000) | inventoryProtectedValue(targetId, itemId, quantity)) >>> 0;
      setU32(data, offset, next);
      if (old !== next) changed += 1;
    }
  });
  return { data, changed };
}

function inventoryLocation(record: CatalogRecord) {
  let id = record.save_id;
  if (record.type === 3 && id >= 2000) id -= 2000;
  const base = INVENTORY_TYPE_OFFSETS[record.type];
  if (base === undefined || id < 0 || id >= 512) fail(`服装目录记录无效：${record.name}`);
  return { offset: base + id * 4, itemId: id };
}

function completeCollection(main: Uint8Array, consoleId: Uint8Array) {
  const data = main.slice();
  let changed = 0;
  for (const record of catalogData.records as CatalogRecord[]) {
    if (record.type === 3 && record.name === "なし") continue;
    const { offset, itemId } = inventoryLocation(record);
    const old = u32(data, offset);
    const oldQuantity = (old >>> 24) & 0x7f;
    const quantity = Math.max(oldQuantity, 1);
    const next = ((old & 0x80000000) | (quantity << 24) | inventoryProtectedValue(consoleId, itemId, quantity)) >>> 0;
    setU32(data, offset, next);
    if (old !== next) changed += 1;
  }
  return { data, changed };
}

function maxIngredients(main: Uint8Array) {
  const data = main.slice();
  let changed = 0;
  for (let id = 0; id < INGREDIENT_SLOTS; id += 1) {
    const offset = INGREDIENT_OFFSET + id;
    if (data[offset] !== 0xff && data[offset] !== 99) {
      data[offset] = 99;
      changed += 1;
    }
  }
  return { data, changed };
}

function encodeSjisField(text: string) {
  const bytes = Encoding.convert(Encoding.stringToCode(text), { from: "UNICODE", to: "SJIS" }) as number[];
  if (bytes.length >= 0x20) fail(`“${text}”编码后超过 31 字节。`);
  const roundTrip = Encoding.convert(bytes, { from: "SJIS", to: "UNICODE", type: "string" }) as string;
  if (roundTrip !== text) fail(`“${text}”含有游戏字符集不支持的字符。`);
  return bytes;
}

function decodeSjisField(data: Uint8Array, offset: number) {
  const field = data.slice(offset, offset + 0x20);
  const end = field.indexOf(0);
  return Encoding.convert([...field.slice(0, end < 0 ? field.length : end)], { from: "SJIS", to: "UNICODE", type: "string" }) as string;
}

function fixedText(data: Uint8Array, offset: number, text: string) {
  data.fill(0, offset, offset + 0x20);
  data.set(encodeSjisField(text), offset);
}

function editNames(main: Uint8Array, names: NameEdits) {
  const labels: Record<keyof NameEdits, string> = { girlName: "女神名字", girlReading: "名字发音", playerAddress: "玩家称呼", playerReading: "称呼发音" };
  for (const [key, value] of Object.entries(names) as [keyof NameEdits, string][]) {
    if (!value.trim()) fail(`${labels[key]}不能为空。`);
  }
  const data = main.slice();
  fixedText(data, 0x16018, names.girlName);
  fixedText(data, 0x16038, names.girlReading);
  fixedText(data, 0x160d8, names.playerAddress);
  fixedText(data, 0x160f8, names.playerReading);
  return data;
}

function coinChecksum(value: number) {
  return crc32Raw(packU32(value));
}

function readCoin(main: Uint8Array) {
  const value = (u32(main, COIN_A_OFFSET) | u32(main, COIN_B_OFFSET)) >>> 0;
  if (u32(main, COIN_CHECKSUM_OFFSET) !== coinChecksum(value)) fail("金币保护校验失败。");
  return value;
}

function setCoin(main: Uint8Array, value: number, consoleId: Uint8Array) {
  if (!Number.isInteger(value) || value < 0 || value > 999999) fail("金币必须在 0～999999 之间。");
  const data = main.slice();
  const oldA = u32(data, COIN_A_OFFSET);
  const oldB = u32(data, COIN_B_OFFSET);
  if (oldA & oldB) fail("金币拆分字段异常。");
  let first = value & oldA;
  let second = value & oldB;
  const unassigned = value & ~(oldA | oldB);
  const prng = new MegamiPrng((crc32Raw(consoleId) ^ value ^ 0x434f494e) >>> 0);
  for (let bit = 0; bit < 32; bit += 1) {
    const mask = (2 ** bit) >>> 0;
    if (unassigned & mask) {
      if (prng.next() & 1) first = (first | mask) >>> 0;
      else second = (second | mask) >>> 0;
    }
  }
  setU32(data, COIN_A_OFFSET, first);
  setU32(data, COIN_B_OFFSET, second);
  setU32(data, COIN_CHECKSUM_OFFSET, coinChecksum(value));
  return data;
}

function orbLedgerStream(consoleId: Uint8Array) {
  const seed = (crc32Raw(consoleId) ^ crc32Raw(packU32(ORB_LEDGER_TAG))) >>> 0;
  const prng = new MegamiPrng(seed);
  for (let i = 0; i < 0x12; i += 1) prng.next();
  return { seed, split: prng.next(), valueMask: prng.next(), discarded: prng.next(), finalMask: prng.next() };
}

function readOrbSpent(main: Uint8Array, consoleId: Uint8Array) {
  const stream = orbLedgerStream(consoleId);
  const digestWords = ORB_LEDGER_DIGEST_OFFSETS.map((offset) => u32(main, offset) ^ stream.seed);
  const digestAnchor = u32(main, ORB_LEDGER_DIGEST_OFFSETS[2]);
  const partA = (u32(main, ORB_LEDGER_PART_A_OFFSET) ^ digestAnchor ^ stream.seed) >>> 0;
  const partB = (u32(main, ORB_LEDGER_PART_B_OFFSET) ^ digestAnchor ^ stream.seed) >>> 0;
  const expected = sha1Game(packU32(partA, partB, partB, partA, partA, partB));
  if (!same(packU32(...digestWords), expected)) fail("宝玉防回档账本校验失败。");
  const protectedValue = (stream.finalMask ^ ((partA ^ stream.valueMask) | (partB ^ stream.valueMask))) >>> 0;
  return (protectedValue - Math.floor(crc32Raw(consoleId) / 5)) >>> 0;
}

function rebindOrbLedger(main: Uint8Array, sourceId: Uint8Array, targetId: Uint8Array) {
  const spent = readOrbSpent(main, sourceId);
  const stream = orbLedgerStream(targetId);
  const protectedValue = (spent + Math.floor(crc32Raw(targetId) / 5)) >>> 0;
  const value = (protectedValue ^ stream.finalMask) >>> 0;
  const partA = ((value & stream.split) ^ stream.valueMask) >>> 0;
  const partB = (stream.valueMask ^ (value & ~stream.split)) >>> 0;
  const digest = sha1Game(packU32(partA, partB, partB, partA, partA, partB));
  const words = Array.from({ length: 5 }, (_, index) => (u32(digest, index * 4) ^ stream.seed) >>> 0);
  const data = main.slice();
  ORB_LEDGER_DIGEST_OFFSETS.forEach((offset, index) => setU32(data, offset, words[index]));
  setU32(data, ORB_LEDGER_PART_A_OFFSET, (partA ^ stream.seed ^ words[2]) >>> 0);
  setU32(data, ORB_LEDGER_PART_B_OFFSET, (words[2] ^ partB ^ stream.seed) >>> 0);
  return { data, spent };
}

function setOrbLedger(main: Uint8Array, consoleId: Uint8Array, spent: number) {
  const currentSpent = readOrbSpent(main, consoleId);
  const stream = orbLedgerStream(consoleId);
  const protectedValue = (spent + Math.floor(crc32Raw(consoleId) / 5)) >>> 0;
  const value = (protectedValue ^ stream.finalMask) >>> 0;
  const partA = ((value & stream.split) ^ stream.valueMask) >>> 0;
  const partB = (stream.valueMask ^ (value & ~stream.split)) >>> 0;
  const digest = sha1Game(packU32(partA, partB, partB, partA, partA, partB));
  const words = Array.from({ length: 5 }, (_, index) => (u32(digest, index * 4) ^ stream.seed) >>> 0);
  const data = main.slice();
  ORB_LEDGER_DIGEST_OFFSETS.forEach((offset, index) => setU32(data, offset, words[index]));
  setU32(data, ORB_LEDGER_PART_A_OFFSET, (partA ^ stream.seed ^ words[2]) >>> 0);
  setU32(data, ORB_LEDGER_PART_B_OFFSET, (words[2] ^ partB ^ stream.seed) >>> 0);
  setU32(data, ORB_LEDGER_CUMULATIVE_OFFSET, (u32(data, ORB_LEDGER_CUMULATIVE_OFFSET) + spent - currentSpent) >>> 0);
  return data;
}

function updateWmForMain(wm: Uint8Array, main: Uint8Array) {
  const data = wm.slice();
  const seed = crc32Raw(data.slice(4, 4 + 0x43 * 4));
  const prng = new MegamiPrng(seed);
  for (let index = 0; index < 5; index += 1) {
    setU32(data, (0x44 + index) * 4, u32(main, 4 + index * 4) ^ prng.next());
  }
  setU32(data, 0, 0);
  setU32(data, 0, crc32Raw(data.slice(4)));
  return data;
}

function verifyWmMain(wm: Uint8Array, main: Uint8Array) {
  if (!verifyWmIntegrity(wm)) return false;
  const seed = crc32Raw(wm.slice(4, 4 + 0x43 * 4));
  const prng = new MegamiPrng(seed);
  for (let index = 0; index < 5; index += 1) {
    if (((u32(wm, (0x44 + index) * 4) ^ prng.next()) >>> 0) !== u32(main, 4 + index * 4)) return false;
  }
  return true;
}

function verifyWmIntegrity(wm: Uint8Array) {
  return wm.byteLength === BODY_SIZES.wm && u32(wm, 0) === crc32Raw(wm.slice(4));
}

function calculateSecureValue(main: Uint8Array, wm: Uint8Array) {
  const low = (u32(wm, 0) ^ u32(main, 8) ^ u32(main, 20)) >>> 0;
  const high = u32(main, 12);
  const output = new Uint8Array(8);
  setU32(output, 0, low);
  setU32(output, 4, high);
  return output;
}

function requireFile(set: FileSet, name: string) {
  const file = set.files.get(name);
  if (!file) fail(`缺少 ${name}。请选择正确的 Checkpoint 备份。`);
  return file;
}

export async function readBrowserFiles(input: FileList | File[]): Promise<FileSet> {
  const list = Array.from(input);
  const entries = await Promise.all(list.map(async (file) => {
    const relative = file.webkitRelativePath || file.name;
    return [basename(relative), new Uint8Array(await file.arrayBuffer()), relative] as const;
  }));
  const files = new Map<string, Uint8Array>();
  for (const [name, data] of entries) {
    if (files.has(name)) fail(`目录中出现重复文件名：${name}`);
    files.set(name, data);
  }
  const first = entries[0]?.[2]?.replaceAll("\\", "/") ?? "已选择文件";
  return {
    label: first.includes("/") ? first.split("/")[0] : first,
    files,
    totalBytes: entries.reduce((sum, [, data]) => sum + data.byteLength, 0),
  };
}

function decodeSet(ext: FileSet, normal: FileSet, consoleId: Uint8Array) {
  const plains = new Map<string, Uint8Array>();
  const tails = new Map<string, Uint8Array>();
  for (const name of EXTDATA_FILES) {
    const kind = KINDS[name];
    const decoded = unpackFile(requireFile(ext, name), kind, consoleId);
    if (!verifyInner(kind, decoded.plain)) fail(`${name} 内层校验失败：主机 ID 可能不正确。`);
    plains.set(name, decoded.plain);
    tails.set(name, decoded.tail);
  }
  const wm = unpackFile(requireFile(normal, "wm.dat"), "wm", consoleId);
  plains.set("wm.dat", wm.plain);
  tails.set("wm.dat", wm.tail);
  if (!same(plains.get("main1.dat")!, plains.get("main2.dat")!)) fail("main1.dat 与 main2.dat 不一致。");
  if (!verifyWmMain(plains.get("wm.dat")!, plains.get("main1.dat")!)) fail("wm.dat 与 main.dat 配对校验失败。");
  return { plains, tails };
}

export function inspectBackup(ext: FileSet, normal: FileSet, consoleIdText: string) {
  const consoleId = parseConsoleId(consoleIdText);
  const { plains } = decodeSet(ext, normal, consoleId);
  const main = plains.get("main1.dat")!;
  validateInventory(main, consoleId);
  const owned = (catalogData.records as CatalogRecord[]).filter((record) => {
    if (record.type === 3 && record.name === "なし") return false;
    const { offset } = inventoryLocation(record);
    return ((u32(main, offset) >>> 24) & 0x7f) > 0;
  }).length;
  const ingredients = Array.from(main.slice(INGREDIENT_OFFSET, INGREDIENT_OFFSET + INGREDIENT_SLOTS));
  return {
    orb: u32(main, ORB_OFFSET),
    orbSpent: readOrbSpent(main, consoleId),
    coin: readCoin(main),
    owned,
    totalCollectibles: (catalogData.records as CatalogRecord[]).length - 1,
    discoveredIngredients: ingredients.filter((value) => value !== 0xff).length,
    names: {
      girlName: decodeSjisField(main, 0x16018),
      girlReading: decodeSjisField(main, 0x16038),
      playerAddress: decodeSjisField(main, 0x160d8),
      playerReading: decodeSjisField(main, 0x160f8),
    },
  };
}

export function buildEditedSave(
  ext: FileSet,
  normal: FileSet,
  targetNormal: FileSet | null,
  sourceIdText: string,
  targetIdText: string,
  options: EditOptions,
) {
  const normalizedTargetIdText = targetIdText.trim() || sourceIdText.trim();
  const sourceId = parseConsoleId(sourceIdText);
  const targetId = parseConsoleId(normalizedTargetIdText);
  const targetConsoleChanged = sourceIdText.trim().toUpperCase() !== normalizedTargetIdText.toUpperCase();
  const { plains, tails } = decodeSet(ext, normal, sourceId);
  const sourceMain = plains.get("main1.dat")!;
  const oldOrb = u32(sourceMain, ORB_OFFSET);
  const oldCoin = readCoin(sourceMain);

  let { data: main, changed: rebound } = rebindInventory(sourceMain, sourceId, targetId);
  const ledger = rebindOrbLedger(main, sourceId, targetId);
  main = ledger.data;
  let collectibles = 0;
  let ingredients = 0;
  if (options.completeCollection) {
    const result = completeCollection(main, targetId);
    main = result.data;
    collectibles = result.changed;
  }
  if (options.maxIngredients) {
    const result = maxIngredients(main);
    main = result.data;
    ingredients = result.changed;
  }
  if (options.names) main = editNames(main, options.names);
  if (options.maxOrbs) {
    setU32(main, ORB_OFFSET, MAX_ORBS_WITH_ALL_DLC);
    main = setOrbLedger(main, targetId, 0);
  }
  if (options.coin !== null) main = setCoin(main, options.coin, targetId);
  main = updateInnerIntegrity("main", main);
  validateInventory(main, targetId);
  if (!verifyInner("main", main)) fail("重建后的 main 校验失败。");

  let wmScaffold = plains.get("wm.dat")!;
  let wmTail = tails.get("wm.dat")!;
  if (targetConsoleChanged) {
    if (!targetNormal) fail("跨主机迁移必须选择目标机亲自新建并保存的普通存档备份。");
    const targetWm = unpackFile(requireFile(targetNormal, "wm.dat"), "wm", targetId);
    if (!verifyWmIntegrity(targetWm.plain)) {
      fail("目标机 wm.dat 校验失败：目标主机 ID 可能不正确。");
    }
    wmScaffold = targetWm.plain;
    wmTail = targetWm.tail;
  }
  const wm = updateWmForMain(wmScaffold, main);
  if (!verifyWmMain(wm, main)) fail("重建后的 wm/main 联动校验失败。");
  const secure = calculateSecureValue(main, wm);
  const output = new Map<string, Uint8Array>();
  const packedMain = packFile(main, "main", targetId, tails.get("main1.dat")!);
  output.set("extdata/main1.dat", packedMain);
  output.set("extdata/main2.dat", packedMain);
  for (const name of EXTDATA_FILES) {
    if (name.startsWith("main")) continue;
    const kind = KINDS[name];
    output.set(`extdata/${name}`, packFile(plains.get(name)!, kind, targetId, tails.get(name)!));
  }
  output.set("save/wm.dat", packFile(wm, "wm", targetId, wmTail));
  output.set(`Secure Value/${TITLE_ID}.dat`, secure);

  // Decode every output again before allowing the browser to download it.
  for (const [path, bytes] of output) {
    if (path.includes("Secure Value")) continue;
    const name = basename(path);
    const kind = KINDS[name];
    const decoded = unpackFile(bytes, kind, targetId).plain;
    if (kind !== "wm" && !verifyInner(kind, decoded)) fail(`${name} 输出回读校验失败。`);
  }

  const newCoin = readCoin(main);
  return {
    files: output,
    manifest: {
      format: "Megami Meguri browser save editor package",
      targetConsoleChanged,
      wmScaffold: targetConsoleChanged ? "fresh-target" : "source",
      orb: { balance: options.maxOrbs ? MAX_ORBS_WITH_ALL_DLC : oldOrb, spentLedger: options.maxOrbs ? 0 : ledger.spent, preserved: !options.maxOrbs },
      coin: { before: oldCoin, after: newCoin },
      inventoryRecordsRebound: rebound,
      collectiblesEnabled: collectibles,
      ingredientsMaxed: ingredients,
      namesEdited: options.names !== null,
      secureValueHex: [...secure].reverse().map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase(),
      validation: "ok",
    },
  };
}
