# 3DS Encrypted Save Tools

一组用于处理 Nintendo 3DS 加密及主机绑定存档的离线工具。所有存档都只在浏览器本地处理，不会上传到网络。

<p align="center">
  <img src="./doc/IMG_0084.jpeg" alt="Super Mario Maker for Nintendo 3DS course data after migration" width="32%">
  <img src="./doc/IMG_0085.jpeg" alt="Super Mario Maker for Nintendo 3DS progress after migration" width="32%">
  <img src="./doc/IMG_0086.jpeg" alt="Megami Meguri save data after migration and editing" width="32%">
</p>

## 项目

### [smm3ds-save-migrator-web](./smm3ds-save-migrator-web)

《超级马里奥制造 Nintendo 3DS 版》数字版跨主机存档迁移器。将来源主机的进度与自制关卡迁移到目标主机亲自创建的新存档中。

直接双击 `smm3ds-save-migrator-web/SMM3DS Save Migrator.html` 使用。完整步骤与注意事项见该目录内的 README。

### [megami-meguri-save-editor-web](./megami-meguri-save-editor-web)

《女神巡礼》存档修改与跨主机迁移器，可编辑当前存档，也可结合目标主机新建存档完成换绑。项目内附主机 ID 导出工具。

直接双击 `megami-meguri-save-editor-web/Megami Meguri Save Editor.html` 使用。完整步骤与注意事项见该目录内的 README。

## 开发与测试

两个子项目相互独立。在对应目录中运行：

```sh
npm install
npm test
```
