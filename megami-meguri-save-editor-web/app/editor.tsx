"use client";

import { ChangeEvent, useMemo, useState } from "react";
import JSZip from "jszip";
import { buildEditedSave, EditOptions, FileSet, inspectBackup, MegamiError, NameEdits, readBrowserFiles } from "@/lib/megami";

type BackupInfo = ReturnType<typeof inspectBackup>;

function byteSize(value: number) {
  return value < 1048576 ? `${(value / 1024).toFixed(1)} KB` : `${(value / 1048576).toFixed(1)} MB`;
}

function errorText(error: unknown) {
  return error instanceof MegamiError || error instanceof Error ? error.message : "发生了未知错误。";
}

function FolderInput({ label, value, onChange }: { label: string; value: FileSet | null; onChange: (value: FileSet | null) => void }) {
  const select = async (event: ChangeEvent<HTMLInputElement>) => {
    try {
      onChange(event.target.files?.length ? await readBrowserFiles(event.target.files) : null);
    } catch (error) {
      onChange(null);
      window.alert(errorText(error));
    }
  };
  return (
    <label className="folder-card">
      <span className="folder-index">{value ? "✓" : "+"}</span>
      <span className="folder-copy"><strong>{label}</strong><small>{value ? `${value.label} · ${byteSize(value.totalBytes)}` : "选择文件夹"}</small></span>
      <input type="file" multiple {...({ webkitdirectory: "" } as object)} onChange={select} />
    </label>
  );
}

export default function Editor() {
  const [ext, setExt] = useState<FileSet | null>(null);
  const [normal, setNormal] = useState<FileSet | null>(null);
  const [targetNormal, setTargetNormal] = useState<FileSet | null>(null);
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [status, setStatus] = useState("等待存档");
  const [busy, setBusy] = useState(false);
  const [nameDraft, setNameDraft] = useState<NameEdits>({ girlName: "", girlReading: "", playerAddress: "", playerReading: "" });
  const [options, setOptions] = useState<EditOptions>({ completeCollection: true, maxIngredients: true, names: null, maxOrbs: false, coin: 999999 });
  const canRun = useMemo(() => Boolean(ext && normal && /^[0-9a-f]{16}$/i.test(sourceId.trim())), [ext, normal, sourceId]);
  const migrating = Boolean(targetId.trim() && sourceId.trim().toUpperCase() !== targetId.trim().toUpperCase());

  const inspect = () => {
    if (!ext || !normal) return;
    try {
      const parsed = inspectBackup(ext, normal, sourceId);
      setInfo(parsed);
      setNameDraft(parsed.names);
      setOptions((current) => ({ ...current, names: null }));
      setStatus("读取成功");
    } catch (error) {
      setInfo(null);
      setStatus(errorText(error));
    }
  };

  const setName = (key: keyof NameEdits, value: string) => {
    const next = { ...nameDraft, [key]: value };
    setNameDraft(next);
    if (options.names) setOptions({ ...options, names: next });
  };

  const build = async () => {
    if (!ext || !normal) return;
    setBusy(true);
    try {
      const result = buildEditedSave(ext, normal, targetNormal, sourceId, targetId, options);
      const zip = new JSZip();
      result.files.forEach((data, path) => zip.file(path, data));
      zip.file("manifest.json", JSON.stringify(result.manifest, null, 2));
      zip.file("导入说明.txt", [
        "1. 用 Checkpoint 导入 extdata 文件夹内的全部文件。",
        "2. 用 Checkpoint 将 save/wm.dat 导入普通存档。",
        "3. 用 FBI 导入 Secure Value/0004000000190A00.dat。",
        "4. 跨主机迁移时，目标机须安装相同的本体更新与 DLC。",
      ].join("\n"));
      const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 9 } });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = result.manifest.targetConsoleChanged ? "megami-meguri-migrated.zip" : "megami-meguri-edited.zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setStatus(`完成 · SV ${result.manifest.secureValueHex}`);
    } catch (error) {
      setStatus(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main>
      <header><div className="brand-mark">巡</div><div><p>MEGAMI MEGURI</p><h1>存档修改器</h1></div><span className="status">{status}</span></header>

      <section className="panel import-panel">
        <div className="section-title"><span>01</span><h2>读取存档</h2></div>
        <div className="folder-grid">
          <FolderInput label="Extdata 备份" value={ext} onChange={(value) => { setExt(value); setInfo(null); }} />
          <FolderInput label="普通存档备份" value={normal} onChange={(value) => { setNormal(value); setInfo(null); }} />
        </div>
        <label className="field wide"><span>来源主机 ID</span><input value={sourceId} onChange={(event) => { setSourceId(event.target.value); setInfo(null); }} maxLength={16} placeholder="16 位十六进制" spellCheck={false} /></label>
        <button className="secondary" disabled={!canRun} onClick={inspect}>读取</button>
      </section>

      {info && <section className="stats" aria-label="存档内容">
        <div><span>宝玉</span><strong>{info.orb.toLocaleString()}</strong></div>
        <div><span>金币</span><strong>{info.coin.toLocaleString()}</strong></div>
        <div><span>收集品</span><strong>{info.owned}<em> / {info.totalCollectibles}</em></strong></div>
        <div><span>食材</span><strong>{info.discoveredIngredients}<em> 种</em></strong></div>
      </section>}

      <section className="panel edit-panel">
        <div className="section-title"><span>02</span><h2>修改</h2></div>
        <div className="switch-list">
          <label><input type="checkbox" checked={options.completeCollection} onChange={(e) => setOptions({ ...options, completeCollection: e.target.checked })} /><i /><span><strong>全收集</strong><small>衣装与收集品全部拥有</small></span></label>
          <label><input type="checkbox" checked={options.maxIngredients} onChange={(e) => setOptions({ ...options, maxIngredients: e.target.checked })} /><i /><span><strong>食材 99</strong><small>已发现的做饭素材拉满</small></span></label>
          <label><input type="checkbox" disabled={!info} checked={options.names !== null} onChange={(e) => setOptions({ ...options, names: e.target.checked ? nameDraft : null })} /><i /><span><strong>名字与称呼</strong><small>读取后自定义文字与游戏发音</small></span></label>
          <label><input type="checkbox" checked={options.maxOrbs} onChange={(e) => setOptions({ ...options, maxOrbs: e.target.checked })} /><i /><span><strong>宝玉 45,330</strong><small>仅限已安装 DLC 1–5</small></span></label>
        </div>
        <label className="field coin-field"><span>金币</span><input type="number" min="0" max="999999" value={options.coin ?? ""} onChange={(e) => setOptions({ ...options, coin: e.target.value === "" ? null : Number(e.target.value) })} /></label>
        {options.names && <div className="name-editor">
          <label className="field"><span>女神名字</span><input value={nameDraft.girlName} onChange={(e) => setName("girlName", e.target.value)} /></label>
          <label className="field"><span>名字发音</span><input value={nameDraft.girlReading} onChange={(e) => setName("girlReading", e.target.value)} /></label>
          <label className="field"><span>玩家称呼</span><input value={nameDraft.playerAddress} onChange={(e) => setName("playerAddress", e.target.value)} /></label>
          <label className="field"><span>称呼发音</span><input value={nameDraft.playerReading} onChange={(e) => setName("playerReading", e.target.value)} /></label>
        </div>}
      </section>

      <section className="panel export-panel">
        <div className="section-title"><span>03</span><h2>输出</h2></div>
        <div className="export-fields">
          <label className="field wide"><span>目标主机 ID</span><input value={targetId} onChange={(event) => { setTargetId(event.target.value); setTargetNormal(null); }} maxLength={16} placeholder="留空为当前存档修改" spellCheck={false} /></label>
          {migrating && <FolderInput label="目标机新建普通存档" value={targetNormal} onChange={setTargetNormal} />}
        </div>
        <button className="primary" disabled={!canRun || busy || (!!targetId.trim() && !/^[0-9a-f]{16}$/i.test(targetId.trim())) || (migrating && !targetNormal)} onClick={build}>{busy ? "正在校验…" : "生成存档包"}</button>
      </section>
    </main>
  );
}
