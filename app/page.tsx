"use client";

import { ChangeEvent, DragEvent, ReactNode, useMemo, useState } from "react";
import JSZip from "jszip";
import {
  COURSE_COUNT,
  FileSet,
  MigrationError,
  finalizeMigration,
  inspectBackup,
  prepareMigration,
  readBrowserFiles,
} from "../lib/smm3ds";

type Mode = "inspect" | "prepare" | "finalize";
type Notice = { kind: "success" | "error" | "info"; text: string } | null;

const modes: Array<{ id: Mode; number: string; label: string; hint: string }> = [
  { id: "inspect", number: "00", label: "检查备份", hint: "只读，不生成文件" },
  { id: "prepare", number: "01", label: "建立目标身份", hint: "生成第一阶段 Progress" },
  { id: "finalize", number: "02", label: "迁移课程", hint: "生成最终恢复包" },
];

function bytesLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function FilePicker({
  label,
  detail,
  value,
  onChange,
  acceptDirectory = true,
}: {
  label: string;
  detail: string;
  value: FileSet | null;
  onChange: (files: FileSet) => void;
  acceptDirectory?: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const id = `picker-${label.replaceAll(/\s/g, "-")}`;

  async function receive(files: FileList | File[]) {
    if (!files.length) return;
    onChange(await readBrowserFiles(files));
  }

  return (
    <div
      className={`file-picker ${dragging ? "is-dragging" : ""} ${value ? "has-value" : ""}`}
      onDragEnter={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={() => setDragging(false)}
      onDrop={(event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        setDragging(false);
        void receive(event.dataTransfer.files);
      }}
    >
      <div className="picker-copy">
        <span className="picker-kicker">{value ? "READY" : "INPUT"}</span>
        <strong>{label}</strong>
        <span>{value ? value.label : detail}</span>
      </div>
      {value ? (
        <div className="file-stats" aria-label="已选择文件信息">
          <b>{value.files.size}</b>
          <span>个文件</span>
          <i>{bytesLabel(value.totalBytes)}</i>
        </div>
      ) : (
        <label className="select-button" htmlFor={id}>
          选择{acceptDirectory ? "文件夹" : "文件"}
        </label>
      )}
      <input
        id={id}
        className="sr-only"
        type="file"
        multiple={acceptDirectory}
        {...(acceptDirectory ? ({ webkitdirectory: "" } as object) : {})}
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          if (event.target.files) void receive(event.target.files);
          event.target.value = "";
        }}
      />
      {value && (
        <label className="replace-button" htmlFor={id}>
          更换
        </label>
      )}
    </div>
  );
}

function Panel({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="work-panel">
      <div className="panel-heading">
        <span>{eyebrow}</span>
        <h2>{title}</h2>
      </div>
      {children}
    </section>
  );
}

function NoticeBox({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return (
    <div className={`notice notice-${notice.kind}`} role="status">
      <span>{notice.kind === "error" ? "!" : notice.kind === "success" ? "✓" : "i"}</span>
      <p>{notice.text}</p>
    </div>
  );
}

export default function Home() {
  const [mode, setMode] = useState<Mode>("inspect");
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);

  const [inspectSave, setInspectSave] = useState<FileSet | null>(null);
  const [inspectExt, setInspectExt] = useState<FileSet | null>(null);
  const [inspection, setInspection] = useState<Awaited<ReturnType<typeof inspectBackup>> | null>(null);

  const [sourceSave, setSourceSave] = useState<FileSet | null>(null);
  const [targetSave, setTargetSave] = useState<FileSet | null>(null);

  const [finalSourceSave, setFinalSourceSave] = useState<FileSet | null>(null);
  const [finalSourceExt, setFinalSourceExt] = useState<FileSet | null>(null);
  const [pairedSave, setPairedSave] = useState<FileSet | null>(null);
  const [pairedExt, setPairedExt] = useState<FileSet | null>(null);

  const activeMode = useMemo(() => modes.find((item) => item.id === mode)!, [mode]);

  function switchMode(next: Mode) {
    setMode(next);
    setNotice(null);
  }

  async function runInspect() {
    if (!inspectSave || !inspectExt) return;
    setBusy(true);
    setNotice({ kind: "info", text: "正在读取并校验 221 个课程文件……" });
    try {
      const result = await inspectBackup(inspectSave, inspectExt);
      setInspection(result);
      setNotice({ kind: "success", text: "检查完成。没有修改任何输入文件。" });
    } catch (error) {
      setInspection(null);
      setNotice({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  }

  async function runPrepare() {
    if (!sourceSave || !targetSave) return;
    setBusy(true);
    setNotice({ kind: "info", text: "正在生成目标机第一阶段恢复包……" });
    try {
      const result = await prepareMigration(sourceSave, targetSave);
      const zip = new JSZip();
      zip.file("save/Progress", result.progress);
      zip.file("manifest.json", JSON.stringify(result.manifest, null, 2) + "\n");
      zip.file(
        "下一步.txt",
        [
          "第一阶段：让目标 3DS 建立自己的合法 Extdata 仓库",
          "",
          "1. 保留来源机和目标机的原始 Checkpoint 备份。",
          "2. 在目标机上仅恢复 save/Progress，不要恢复来源机 Extdata。",
          "3. 启动游戏；第一道“存档属于另一台 3DS”提示应当消失。",
          "4. 出现“SD 卡未配对，需要重新建立追加数据”时选择 Yes。",
          "5. 进入游戏后不要制作或保存新课程，立即退出。",
          "6. 用 Checkpoint 分别导出此时的 Save 和 Extdata。",
          "7. 回到本页面进行第二阶段。",
          "",
        ].join("\n"),
      );
      saveBlob(await zip.generateAsync({ type: "blob", compression: "DEFLATE" }), "SMM3DS-stage1.zip");
      setNotice({ kind: "success", text: "第一阶段恢复包已生成。按 ZIP 内的说明在目标机重建 Extdata。" });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  }

  async function runFinalize() {
    if (!finalSourceSave || !finalSourceExt || !pairedSave || !pairedExt) return;
    setBusy(true);
    setNotice({ kind: "info", text: "正在迁移课程、换绑仓库并重新计算校验……" });
    try {
      const result = await finalizeMigration(
        finalSourceSave,
        finalSourceExt,
        pairedSave,
        pairedExt,
      );
      const zip = new JSZip();
      zip.file("save/Progress", result.progress);
      for (const [name, data] of result.courses) zip.file(`extdata/${name}`, data);
      zip.file("manifest.json", JSON.stringify(result.manifest, null, 2) + "\n");
      zip.file(
        "导入说明.txt",
        [
          "最终阶段迁移包",
          "",
          "1. 完全退出《超级马里奥制造 Nintendo 3DS 版》。",
          "2. 在目标机用 Checkpoint 恢复 save/Progress。",
          "3. 再恢复 extdata/course000-course220。",
          "4. 两部分都恢复完成后再启动游戏。",
          "5. 不要混用第一阶段或其他备份中的文件。",
          "",
          `目标仓库配对号：${result.manifest.pairedTarget.pairId}`,
          `迁移可见槽位：${result.manifest.output.visibleSlots}`,
          `迁移有效课程：${result.manifest.output.activeCourses}`,
          "",
        ].join("\n"),
      );
      saveBlob(
        await zip.generateAsync({ type: "blob", compression: "DEFLATE" }),
        "SMM3DS-final-migration.zip",
      );
      setNotice({
        kind: "success",
        text: `最终包已生成：迁移 ${result.manifest.output.visibleSlots} 个可见槽位、${result.manifest.output.activeCourses} 个有效课程。`,
      });
    } catch (error) {
      const message = error instanceof MigrationError || error instanceof Error
        ? error.message
        : String(error);
      setNotice({ kind: "error", text: message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <header className="hero">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true"><span /><span /><span /></div>
          <div>
            <p>SAVE WORKSHOP / 001</p>
            <h1>SMM3DS<br /><em>MIGRATOR</em></h1>
          </div>
        </div>
        <div className="privacy-seal">
          <span className="pulse-dot" />
          <div><b>LOCAL PROCESSING</b><small>存档不会离开这台设备</small></div>
        </div>
        <p className="hero-copy">
          《超级马里奥制造 Nintendo 3DS 版》数字版跨主机迁移器。
          将来源进度与课程安全换绑到目标机亲自建立的新仓库。
        </p>
      </header>

      <nav className="mode-nav" aria-label="迁移步骤">
        {modes.map((item) => (
          <button
            key={item.id}
            className={mode === item.id ? "active" : ""}
            onClick={() => switchMode(item.id)}
          >
            <span>{item.number}</span>
            <div><b>{item.label}</b><small>{item.hint}</small></div>
          </button>
        ))}
      </nav>

      <div className="workspace">
        <aside className="step-rail">
          <span>ACTIVE MODULE</span>
          <b>{activeMode.number}</b>
          <p>{activeMode.label}</p>
          <div className="rail-line" />
          <small>
            支持 Checkpoint 导出的 Save 与 Extdata。原始文件始终保持只读。
          </small>
        </aside>

        {mode === "inspect" && (
          <Panel eyebrow="BACKUP DIAGNOSTICS" title="检查一组 Save / Extdata">
            <div className="picker-grid">
              <FilePicker label="Save 文件夹" detail="包含 Progress" value={inspectSave} onChange={setInspectSave} />
              <FilePicker label="Extdata 文件夹" detail="包含 course000～course220" value={inspectExt} onChange={setInspectExt} />
            </div>
            <button className="primary-action" disabled={!inspectSave || !inspectExt || busy} onClick={() => void runInspect()}>
              <span>{busy ? "读取中" : "开始检查"}</span><i>→</i>
            </button>
            <NoticeBox notice={notice} />
            {inspection && (
              <div className="result-board">
                <div className="result-title">
                  <span>ANALYSIS COMPLETE</span>
                  <b>{inspection.healthy ? "备份结构正常" : "发现异常"}</b>
                  <code>{inspection.pairId}</code>
                </div>
                <div className="metric-grid">
                  <article><small>可见槽位</small><strong>{inspection.visibleSlots}</strong><span>/ 220</span></article>
                  <article><small>有效课程</small><strong>{inspection.activeCourses}</strong><span>files</span></article>
                  <article><small>非空文件</small><strong>{inspection.nonblankCourses}</strong><span>courses</span></article>
                  <article><small>空白文件</small><strong>{inspection.blankCourses}</strong><span>courses</span></article>
                </div>
                <ul className="checks">
                  {inspection.checks.map((check) => (
                    <li key={check.label} className={check.ok ? "ok" : "bad"}>
                      <span>{check.ok ? "✓" : "!"}</span><b>{check.label}</b><small>{check.detail}</small>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>
        )}

        {mode === "prepare" && (
          <Panel eyebrow="STAGE 01 / CONSOLE IDENTITY" title="让目标机接受来源进度">
            <div className="stage-note">
              <b>这一步只生成一个 Progress</b>
              <p>恢复后由目标 3DS 亲自重新建立空白 Extdata。目标机当前课程会被清除，务必先备份。</p>
            </div>
            <div className="picker-grid">
              <FilePicker label="来源机 Save" detail="要迁移的完整 Progress" value={sourceSave} onChange={setSourceSave} />
              <FilePicker label="目标机原始 Save" detail="用于提取目标机身份" value={targetSave} onChange={setTargetSave} />
            </div>
            <button className="primary-action" disabled={!sourceSave || !targetSave || busy} onClick={() => void runPrepare()}>
              <span>{busy ? "生成中" : "生成第一阶段 ZIP"}</span><i>↓</i>
            </button>
            <NoticeBox notice={notice} />
            <ol className="flow-list">
              <li><span>1</span><div><b>仅恢复 Progress</b><p>不要把来源 Extdata 一起恢复。</p></div></li>
              <li><span>2</span><div><b>允许游戏重建 Extdata</b><p>第二道 SD 卡配对提示选择 Yes。</p></div></li>
              <li><span>3</span><div><b>立即重新导出</b><p>得到目标机的新 Save 与空白 Extdata。</p></div></li>
            </ol>
          </Panel>
        )}

        {mode === "finalize" && (
          <Panel eyebrow="STAGE 02 / COURSE TRANSFER" title="把课程装入新配对仓库">
            <div className="stage-note safe">
              <b>目标输入必须是刚重建的空白仓库</b>
              <p>工具会严格检查 220 个物理课程文件；不是空仓库就会停止，不会冒险覆盖。</p>
            </div>
            <h3 className="group-label"><span>A</span> 来源机母本</h3>
            <div className="picker-grid">
              <FilePicker label="来源机 Save" detail="包含原课程槽位表" value={finalSourceSave} onChange={setFinalSourceSave} />
              <FilePicker label="来源机 Extdata" detail="包含要迁移的课程" value={finalSourceExt} onChange={setFinalSourceExt} />
            </div>
            <h3 className="group-label"><span>B</span> 目标机重建样本</h3>
            <div className="picker-grid">
              <FilePicker label="重建后的目标 Save" detail="选择新的 Progress" value={pairedSave} onChange={setPairedSave} />
              <FilePicker label="重建后的目标 Extdata" detail={`应有 ${COURSE_COUNT + 1} 个 course 文件`} value={pairedExt} onChange={setPairedExt} />
            </div>
            <button
              className="primary-action"
              disabled={!finalSourceSave || !finalSourceExt || !pairedSave || !pairedExt || busy}
              onClick={() => void runFinalize()}
            >
              <span>{busy ? "换绑与压缩中" : "生成最终迁移 ZIP"}</span><i>↓</i>
            </button>
            <NoticeBox notice={notice} />
          </Panel>
        )}
      </div>

      <footer>
        <b>SMM3DS SAVE WORKSHOP</b>
        <span>实机验证：完整进度 + 50 个课程跨主机恢复成功</span>
        <small>数字版 / 同区域与版本 · 实体版尚未验证</small>
      </footer>
    </main>
  );
}
