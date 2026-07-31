export const PROGRESS_SIZE = 0x8018;
export const COURSE_SIZE = 0x4301c;
export const COURSE220_SIZE = 0x1c1c;
export const COURSE_COUNT = 220;
const PAIR_OFFSET = 0x10;
const PAIR_SIZE = 8;
const TARGET_BINDING_OFFSET = 0x2258;
const TARGET_BINDING_SIZE = 12;
const SLOT_OFFSET = 0x2268;
const COURSE220_SLOT_OFFSET = 0x2c;

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationError";
  }
}

export type FileSet = {
  label: string;
  files: Map<string, Uint8Array>;
  totalBytes: number;
};

type Check = { label: string; ok: boolean; detail: string };

function fail(message: string): never {
  throw new MigrationError(message);
}

function basename(input: string) {
  return input.replaceAll("\\", "/").split("/").filter(Boolean).at(-1) ?? input;
}

function hex(data: Uint8Array) {
  return [...data].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function same(left: Uint8Array, right: Uint8Array) {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function sub(data: Uint8Array, start: number, length: number) {
  return data.subarray(start, start + length);
}

function u32(data: Uint8Array, offset: number) {
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(offset, true);
}

function setU32(data: Uint8Array, offset: number, value: number) {
  new DataView(data.buffer, data.byteOffset, data.byteLength).setUint32(offset, value >>> 0, true);
}

function u16(data: Uint8Array, offset: number) {
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getUint16(offset, true);
}

export function addcrc(data: Uint8Array, offset: number, length: number, diff: number) {
  if (length & 1) fail("内部错误：加法校验长度必须是偶数");
  let sum = 1;
  for (let pos = offset; pos < offset + length; pos += 2) {
    sum = (sum + u16(data, pos)) >>> 0;
  }
  return (sum + diff) >>> 0;
}

export function crc32(data: Uint8Array, offset: number, length: number, seed: number) {
  let value = seed >>> 0;
  for (let pos = offset; pos < offset + length; pos += 1) {
    value = (value ^ data[pos]) >>> 0;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? ((value >>> 1) ^ 0xedb88320) >>> 0 : value >>> 1;
    }
  }
  return value >>> 0;
}

async function sha256(data: Uint8Array) {
  const copy = new Uint8Array(data);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return hex(new Uint8Array(digest));
}

function requireFile(files: FileSet, name: string, expectedSize: number) {
  const data = files.files.get(name);
  if (!data) fail(`缺少 ${name}。请选择正确的 Checkpoint 导出目录。`);
  if (data.byteLength !== expectedSize) {
    fail(`${name} 大小错误：应为 ${expectedSize} 字节，实际为 ${data.byteLength} 字节。`);
  }
  return data;
}

function progress(files: FileSet) {
  return requireFile(files, "Progress", PROGRESS_SIZE);
}

function course(files: FileSet, index: number) {
  const name = `course${String(index).padStart(3, "0")}`;
  return requireFile(files, name, index === COURSE_COUNT ? COURSE220_SIZE : COURSE_SIZE);
}

function pairId(data: Uint8Array) {
  return sub(data, PAIR_OFFSET, PAIR_SIZE);
}

function slotTable(data: Uint8Array) {
  return sub(data, SLOT_OFFSET, COURSE_COUNT);
}

function activePhysicalCourses(data: Uint8Array) {
  const active = [...slotTable(data)].filter((value) => value !== 0xff);
  if (active.some((value) => value >= COURSE_COUNT)) {
    fail("Progress 引用了 course000～course219 范围外的物理课程。");
  }
  return [...new Set(active)].sort((left, right) => left - right);
}

function isBlankCourse(data: Uint8Array) {
  return sub(data, 0, 0x10).every((value) => value === 0);
}

function progressChecksumValid(data: Uint8Array) {
  return u32(data, 0) === addcrc(data, 0x18, PROGRESS_SIZE - 0x18, 0x8000);
}

function courseChecksumValid(data: Uint8Array) {
  return isBlankCourse(data) ||
    u32(data, 0) === addcrc(data, 0x1c, COURSE_SIZE - 0x1c, 0x4f014);
}

function course220Status(data: Uint8Array) {
  const inner = (~crc32(data, COURSE220_SLOT_OFFSET, 0x1c00 - 0x10, 0xffffffff)) >>> 0;
  const outer = addcrc(data, 0x1c, 0x1c00, 0x8c04);
  return { inner: u32(data, 0x24) === inner, outer: u32(data, 0) === outer };
}

export async function readBrowserFiles(input: FileList | File[]): Promise<FileSet> {
  const list = Array.from(input);
  const entries = await Promise.all(
    list.map(async (file) => {
      const relative = file.webkitRelativePath || file.name;
      return [basename(relative), new Uint8Array(await file.arrayBuffer()), relative] as const;
    }),
  );
  const files = new Map<string, Uint8Array>();
  for (const [name, data] of entries) {
    if (files.has(name)) fail(`目录中出现重复文件名：${name}`);
    files.set(name, data);
  }
  const firstPath = entries[0]?.[2]?.replaceAll("\\", "/") ?? "已选择文件";
  return {
    label: firstPath.includes("/") ? firstPath.split("/")[0] : firstPath,
    files,
    totalBytes: entries.reduce((total, [, data]) => total + data.byteLength, 0),
  };
}

export async function inspectBackup(saveFiles: FileSet, extFiles: FileSet) {
  const prog = progress(saveFiles);
  const dummy = course(extFiles, COURSE_COUNT);
  const active = activePhysicalCourses(prog);
  let blank = 0;
  let nonblank = 0;
  let pairMismatches = 0;
  let invalidCourseChecksums = 0;

  for (let index = 0; index < COURSE_COUNT; index += 1) {
    const data = course(extFiles, index);
    if (isBlankCourse(data)) blank += 1;
    else nonblank += 1;
    if (!same(pairId(data), pairId(prog))) pairMismatches += 1;
    if (!courseChecksumValid(data)) invalidCourseChecksums += 1;
  }

  const progressOk = progressChecksumValid(prog);
  const mirrorOk = same(sub(dummy, COURSE220_SLOT_OFFSET, COURSE_COUNT), slotTable(prog));
  const dummyPairOk = same(pairId(dummy), pairId(prog));
  const dummyChecksum = course220Status(dummy);
  const checks: Check[] = [
    { label: "Progress 校验和", ok: progressOk, detail: progressOk ? "有效" : "不匹配" },
    { label: "course220 槽位镜像", ok: mirrorOk, detail: mirrorOk ? "与 Progress 一致" : "不一致" },
    { label: "仓库配对号", ok: pairMismatches === 0 && dummyPairOk, detail: pairMismatches === 0 && dummyPairOk ? "221 个文件一致" : `${pairMismatches + (dummyPairOk ? 0 : 1)} 个不一致` },
    { label: "课程外层校验", ok: invalidCourseChecksums === 0, detail: invalidCourseChecksums === 0 ? "全部有效" : `${invalidCourseChecksums} 个无效` },
    { label: "course220 外层校验", ok: dummyChecksum.outer, detail: dummyChecksum.outer ? "有效" : "无效" },
    { label: "course220 内部 CRC32", ok: true, detail: dummyChecksum.inner ? "与 OCDM 算法一致" : "原游戏陈旧值；输出时会规范化" },
  ];

  return {
    pairId: hex(pairId(prog)),
    targetBinding: hex(sub(prog, TARGET_BINDING_OFFSET, TARGET_BINDING_SIZE)),
    visibleSlots: [...slotTable(prog)].filter((value) => value !== 0xff).length,
    activeCourses: active.length,
    nonblankCourses: nonblank,
    blankCourses: blank,
    progressSha256: await sha256(prog),
    checks,
    healthy: checks.every((check) => check.ok),
  };
}

export async function prepareMigration(sourceSave: FileSet, targetSave: FileSet) {
  const source = progress(sourceSave);
  const target = progress(targetSave);
  if (!progressChecksumValid(source)) fail("来源 Progress 校验失败。");
  if (!progressChecksumValid(target)) fail("目标 Progress 校验失败。");

  const output = new Uint8Array(source);
  output.set(sub(target, TARGET_BINDING_OFFSET, TARGET_BINDING_SIZE), TARGET_BINDING_OFFSET);
  setU32(output, 0, addcrc(output, 0x18, PROGRESS_SIZE - 0x18, 0x8000));
  if (!progressChecksumValid(output)) fail("第一阶段 Progress 输出校验失败。");

  return {
    progress: output,
    manifest: {
      stage: "prepare",
      sourceProgressSha256: await sha256(source),
      targetProgressSha256: await sha256(target),
      outputProgressSha256: await sha256(output),
      copiedTargetBinding: {
        offset: "0x2258",
        size: TARGET_BINDING_SIZE,
        value: hex(sub(output, TARGET_BINDING_OFFSET, TARGET_BINDING_SIZE)),
      },
      verification: "ok",
    },
  };
}

export async function finalizeMigration(
  sourceSave: FileSet,
  sourceExt: FileSet,
  pairedSave: FileSet,
  pairedExt: FileSet,
) {
  const source = progress(sourceSave);
  const paired = progress(pairedSave);
  if (!progressChecksumValid(source)) fail("来源 Progress 校验失败。");
  if (!progressChecksumValid(paired)) fail("目标重建 Progress 校验失败。");
  if (![...slotTable(paired)].every((value) => value === 0xff)) {
    fail("目标 Save 不是刚重建的空白课程仓库：槽位表并非全空。");
  }

  const sourceDummy = course(sourceExt, COURSE_COUNT);
  if (!same(sub(sourceDummy, COURSE220_SLOT_OFFSET, COURSE_COUNT), slotTable(source))) {
    fail("来源 course220 的槽位镜像与来源 Progress 不一致。");
  }

  const targetPair = pairId(paired);
  const pairedDummy = course(pairedExt, COURSE_COUNT);
  if (!same(pairId(pairedDummy), targetPair)) {
    fail("目标 course220 配对号与目标 Progress 不一致。");
  }
  if (!course220Status(pairedDummy).outer) {
    fail("目标 course220 外层校验失败。");
  }

  for (let index = 0; index < COURSE_COUNT; index += 1) {
    const data = course(pairedExt, index);
    if (!isBlankCourse(data)) {
      fail(`目标 ${String(index).padStart(3, "0")} 号课程文件不是空白，拒绝覆盖。`);
    }
    if (!same(pairId(data), targetPair)) {
      fail(`目标 course${String(index).padStart(3, "0")} 配对号不一致。`);
    }
  }

  const active = activePhysicalCourses(source);
  for (const index of active) {
    const data = course(sourceExt, index);
    if (isBlankCourse(data)) {
      fail(`来源 Progress 引用了空白 course${String(index).padStart(3, "0")}。`);
    }
    if (!courseChecksumValid(data)) {
      fail(`来源 course${String(index).padStart(3, "0")} 外层校验失败。`);
    }
  }

  const outputProgress = new Uint8Array(paired);
  outputProgress.set(slotTable(source), SLOT_OFFSET);
  setU32(outputProgress, 0, addcrc(outputProgress, 0x18, PROGRESS_SIZE - 0x18, 0x8000));

  const activeSet = new Set(active);
  const outputCourses = new Map<string, Uint8Array>();
  for (let index = 0; index < COURSE_COUNT; index += 1) {
    const data = new Uint8Array(activeSet.has(index) ? course(sourceExt, index) : course(pairedExt, index));
    if (activeSet.has(index)) data.set(targetPair, PAIR_OFFSET);
    outputCourses.set(`course${String(index).padStart(3, "0")}`, data);
  }

  const outputDummy = new Uint8Array(pairedDummy);
  outputDummy.set(slotTable(source), COURSE220_SLOT_OFFSET);
  setU32(
    outputDummy,
    0x24,
    (~crc32(outputDummy, COURSE220_SLOT_OFFSET, 0x1c00 - 0x10, 0xffffffff)) >>> 0,
  );
  setU32(outputDummy, 0, addcrc(outputDummy, 0x1c, 0x1c00, 0x8c04));
  outputCourses.set("course220", outputDummy);

  if (!progressChecksumValid(outputProgress)) fail("输出 Progress 校验失败。");
  if (!course220Status(outputDummy).inner || !course220Status(outputDummy).outer) {
    fail("输出 course220 校验失败。");
  }
  if (!same(sub(outputDummy, COURSE220_SLOT_OFFSET, COURSE_COUNT), slotTable(outputProgress))) {
    fail("输出 course220 槽位镜像校验失败。");
  }
  for (let index = 0; index <= COURSE_COUNT; index += 1) {
    const name = `course${String(index).padStart(3, "0")}`;
    const data = outputCourses.get(name)!;
    if (!same(pairId(data), targetPair)) fail(`输出 ${name} 配对号校验失败。`);
    if (index < COURSE_COUNT && !courseChecksumValid(data)) fail(`输出 ${name} 校验失败。`);
  }

  return {
    progress: outputProgress,
    courses: outputCourses,
    manifest: {
      stage: "finalize",
      source: {
        progressSha256: await sha256(source),
        pairId: hex(pairId(source)),
      },
      pairedTarget: {
        progressSha256: await sha256(paired),
        pairId: hex(targetPair),
      },
      output: {
        progressSha256: await sha256(outputProgress),
        course220Sha256: await sha256(outputDummy),
        visibleSlots: [...slotTable(source)].filter((value) => value !== 0xff).length,
        activeCourses: active.length,
        preservedBlankCourses: COURSE_COUNT - active.length,
      },
      verification: {
        progressChecksum: "ok",
        course220Checksums: "ok",
        slotMirror: "ok",
        allPairIds: "ok",
        activeCourseChecksums: "ok",
      },
    },
  };
}
