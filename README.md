# SMM3DS Save Migrator Web

《超级马里奥制造 Nintendo 3DS 版》数字版跨主机 Save/Extdata 两阶段迁移器。

整个迁移过程在浏览器内完成。选择的 `Progress` 和 `course000`～`course220`
不会上传到服务器，也不会写回原文件；输出为可供 Checkpoint 恢复的 ZIP。

`npm run build:standalone` 会生成一个完全自包含的
`standalone-dist/index.html`。它可以直接复制到任何电脑，双击后离线运行，
不需要本地服务器。

## 功能

- 检查备份结构、配对号、槽位、关卡和校验值。
- 生成第一阶段 `Progress`，让目标机接受来源进度。
- 读取目标机亲自重建的空白 Extdata，迁移来源关卡。
- 修复 `Progress`、`course220`、关卡仓库配对号和校验值。
- 拒绝非空目标仓库和异常输入。

## 本地运行

```bash
npm install
npm run dev
```

打开终端显示的本地地址。

## 验证

```bash
npm test
```

测试包括页面构建、纯本地处理约束、真实 W/G 样本、实机成功 v4 哈希一致性，
以及非空目标仓库拒绝逻辑。

## 已验证范围

- 数字版
- 同区域、同版本
- 完整游戏进度
- 50 个有效关卡与原槽位排列

实体版及跨区域/跨版本迁移尚未验证。
