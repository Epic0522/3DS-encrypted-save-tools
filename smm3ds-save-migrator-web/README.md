# SMM3DS Save Migrator Web

《超级马里奥制造 Nintendo 3DS 版》数字版跨主机 Save/Extdata 两阶段迁移器。所有文件只在浏览器本地处理。

## 使用前准备

- 来源机与目标机使用同一区域、同一游戏版本的数字版。
- 两台主机均已安装 Checkpoint。
- 在来源机分别导出游戏 Save 和 Extdata：Save 中应有 `Progress`，Extdata 中应有 `course000`～`course220`。
- 在目标机启动一次游戏并建立可正常读取的初始存档，然后退出游戏，用 Checkpoint 导出目标机 Save。
- 保留以上原始备份。迁移过程中目标机当前的关卡仓库会被重建。

## 迁移步骤

### 第一阶段：让目标机建立自己的关卡仓库

1. 双击打开 `SMM3DS Save Migrator.html`，选择“准备迁移”。
2. 选择来源机 Save 文件夹和目标机原始 Save 文件夹。
3. 生成并解压 `SMM3DS-stage1.zip`。
4. 在目标机完全退出游戏，只用 Checkpoint 恢复 ZIP 中的 `save/Progress`。这一阶段不要恢复来源机 Extdata。
5. 启动游戏。第一道“存档属于另一台 3DS”的提示应当消失。
6. 游戏提示 SD 卡未配对、需要重新建立追加数据时，选择 `Yes`。这会清空目标机原有的自制关卡。
7. 进入游戏后不要制作或保存新关卡，立即退出。
8. 用 Checkpoint 重新导出此时目标机的 Save 和 Extdata。这一组就是第二阶段要求的“重建后目标样本”。

### 第二阶段：迁入来源机的全部关卡

1. 回到迁移器，选择“完成迁移”。
2. “来源机母本”选择最初导出的来源 Save 和来源 Extdata。
3. “目标机重建样本”选择第一阶段结束后重新导出的目标 Save 和空白 Extdata。
4. 生成并解压 `SMM3DS-final-migration.zip`。
5. 在目标机完全退出游戏，用 Checkpoint 恢复 ZIP 中的 `save/Progress`。
6. 再用 Checkpoint 恢复 ZIP 中 `extdata` 文件夹的 `course000`～`course220`。
7. 两部分都恢复完成后启动游戏，检查挑战进度、全部部件、徽章、关卡数量和关卡槽位。
8. 确认成功后，用 Checkpoint 另外建立一份新的完整备份。

不要混用第一阶段、第二阶段或其他备份中的 `Progress` 和 `course` 文件。马造不需要导入 FBI Secure Value。

## 直接使用

双击项目根目录的 `SMM3DS Save Migrator.html`。不需要联网或本地服务器。

## 开发与验证

```bash
npm install
npm test
```

测试覆盖类型检查、单文件 HTML 构建及离线资源检查。设置 `SMM3DS_FIXTURES` 后还会运行真实 W/G 样本、实机成功 v4 哈希一致性和非空目标仓库拒绝逻辑；仓库不会保存个人路径。

## 已验证范围

- 数字版
- 同区域、同版本
- 完整游戏进度
- 50 个有效关卡与原槽位排列

实体版及跨区域、跨版本迁移尚未验证。

## 作者

epicreds & codexaria
