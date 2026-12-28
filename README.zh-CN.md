# Paste editor

[English](README.md) | [简体中文](README.zh-CN.md)

joshua.paste-editor 是一个非常简单的 Pi Roam 插件 —— 点击粘贴块即可把它展开成可编辑文本。

![点击粘贴块即可展开文本](https://raw.githubusercontent.com/sujoshua/pi-roam-paste/main/docs/demo.gif)

1. 在消息输入框中粘贴超过 10 行的文本，Pi Roam 会把它变成一个粘贴块。
2. 点击这个粘贴块，它会在原位置替换成可编辑文本。
3. 像普通文本一样编辑或发送，撤销一次即可恢复粘贴块。

**提示：** 键盘用户无需点击粘贴块。粘贴内容变成粘贴块后，按 `Ctrl+Z`（或 `Cmd+Z`），Pi Roam 会撤销创建粘贴块的操作，让粘贴内容直接保留为输入框中的文本。

## 安装

Pi Roam 1.11.0 或更高版本运行后，执行：

```sh
pi-roam plugin install npm:joshua-paste-editor --yes
```

## 开发

需要 Node.js 26.15.1 或更高版本以及 Chromium。执行 `npm ci --ignore-scripts` 安装依赖，然后运行 `npm run verify`。参见 [`package.json`](https://github.com/sujoshua/pi-roam-paste/blob/main/package.json) 和[测试指南](https://github.com/sujoshua/pi-roam-paste/blob/main/test/README.md)。

## 许可证

采用 MIT + No Capture License（MITNC-1.1）。这是源码可获取许可证，并非 OSI 认证的开源许可证。详见 [`LICENSE`](https://github.com/sujoshua/pi-roam-paste/blob/main/LICENSE)。SPDX 标识符：`LicenseRef-MITNC-1.1`。
