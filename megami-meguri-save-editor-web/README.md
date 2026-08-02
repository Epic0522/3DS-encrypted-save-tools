# megami-meguri-save-editor-web

《めがみめぐり》存档修改与跨主机迁移工具。所有文件只在浏览器本地处理。

## 使用前准备

- 来源机与目标机使用同一区域、同一游戏版本，并安装相同的更新和 DLC。
- 两台主机均已安装 Checkpoint、FBI 和用于读取本游戏主机 ID 的 `megami-console-id.3dsx`。
- 在来源机用 Checkpoint 分别导出 Extdata 和普通 Save：Extdata 应含 `main1.dat`、`main2.dat`、`tu1`、`tu2`、`word1`、`word2`，普通 Save 应含 `wm.dat`。
- 分别记录来源机和目标机的 16 位主机 ID。
- 在目标机启动游戏，建立新存档并一直进行到游戏实际自动保存；完全退出后，用 Checkpoint 导出目标机普通 Save。只进入取名界面而没有触发自动保存不算有效目标样本。
- 保留来源机和目标机的原始备份。

## 跨主机迁移

1. 双击打开 `Megami Meguri Save Editor.html`。
2. “Extdata 备份”选择来源机的 Extdata 文件夹；“普通存档备份”选择来源机含 `wm.dat` 的 Save 文件夹。
3. 输入来源主机 ID，点击“读取”，确认宝玉、金币、收集品、食材和名称显示正确。
4. 按需要选择全收集、食材、名字与称呼、宝玉或金币修改。只迁移而不修改的项目可以关闭。
5. 输入目标主机 ID。页面出现“目标机新建普通存档”后，选择目标机刚刚自动保存并导出的普通 Save 文件夹。
6. 点击“生成存档包”，下载并解压 `megami-meguri-migrated.zip`。
7. 在目标机完全退出游戏，用 Checkpoint 恢复 ZIP 中 `extdata` 文件夹的全部八个文件。本体与 DLC 0～5 的入口实际指向同一个 Extdata archive，只需成功恢复一次，不需要重复导入六遍。
8. 用 Checkpoint 恢复 ZIP 中的 `save/wm.dat` 到普通 Save。
9. 将 ZIP 中 `Secure Value/0004000000190A00.dat` 放入 FBI 使用的 Secure Value 目录，并在 FBI 中为 Title ID `0004000000190A00` 执行 `Import Secure Value`。Secure Value 必须最后导入。
10. 启动游戏，检查剧情位置、词语、称呼与发音、服装收藏和货币。首次确认成功前不要在失败提示上选择重建存档。
11. 确认成功后，用 Checkpoint 另外建立一份新的 Extdata 和普通 Save 完整备份，并用 FBI 导出一份新的 Secure Value。

目标机新 Save 的游戏进度不会混入结果；迁移器只保留其合法 `wm.dat` 防回档容器，并写入来源进度的新摘要、CRC 与 Secure Value。

## 当前主机修改

1. 选择当前主机的 Extdata、普通 Save 并输入该主机 ID。
2. 点击“读取”，选择修改项目。
3. 目标主机 ID 留空，生成 `megami-meguri-edited.zip`。
4. 按上面的第 7～11 步依次恢复 Extdata、`wm.dat` 和 Secure Value。

宝玉最大化只适用于安装 DLC 1～5 的存档，合法总额为 `45,330`；游戏在新存档检测到完整 DLC 时也会自动发放对应宝玉。

## 直接使用

双击项目根目录的 `Megami Meguri Save Editor.html`。不需要联网或本地服务器。

## 读取主机 ID

仓库的 `tools/megami-console-id/` 同时提供预编译的 `megami-console-id.3dsx` 与 C 源码。

1. 在 SD 卡的 `/3ds/` 下建立 `megami-console-id` 文件夹，将 `.3dsx` 放进去。
2. 从 Homebrew Launcher 启动 `Megami Console ID`。
3. 下屏会显示 16 位主机 ID，并同时写入 SD 卡根目录的 `megami-console-id.txt`。
4. 按 START 退出。

该 ID 由系统接口针对本游戏 Title ID `0004000000190A00` 生成，不是 3DS 的序列号。

## 开发与验证

```bash
npm install
npm test
```

`npm test` 会执行类型检查、生成并验证单文件 HTML。若要额外运行实机存档回归，需要提供 `MEGAMI_FIXTURES`、`MEGAMI_SOURCE_ID` 和 `MEGAMI_TARGET_ID` 环境变量；仓库不会保存个人路径或主机 ID。

修改主机 ID 导出器需要安装 devkitPro 3DS 开发环境，然后在 `tools/megami-console-id/` 中运行 `make`。

## 作者

epicreds & codexaria
