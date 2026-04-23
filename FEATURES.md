# Quick Studio - Features & Architecture

## Overview

Quick Studio 现在是一个面向第三方中转 API 的图片生成网站。
用户在左侧输入协议、Base URL、API Key、模型和提示词，服务端按协议转发生图请求，右侧直接展示生成结果与调试信息。

**Tech Stack:** Next.js 16 (App Router), React 19, Tailwind CSS 4, shadcn/ui, Zod

---

## Core Features

### 1. 双协议接入

- **OpenAI 协议**：服务端转发到 `/images/generations`，使用 `Authorization: Bearer` 鉴权
- **Gemini 协议**：服务端转发到 `models/{model}:generateContent`，使用 `x-goog-api-key` 鉴权
- **第三方中转友好**：左侧 Base URL 可直接替换成任意兼容这两类协议的中转服务

### 2. 左侧即时配置

左侧面板支持配置以下参数：

- 协议类型
- Base URL
- API Key
- 模型下拉（根据当前协议、Base URL 与 API Key 动态拉取）
- 画幅比例
- 分辨率档位
- 生成数量（OpenAI 协议）
- 提示词

用户自己的生图参数仍会保存在当前浏览器的 `localStorage` 中，便于刷新后继续使用。
管理员配置则会落到站点服务端，由所有访问者共享。

### 3. 管理员页面

- 提供独立的 `/admin` 页面
- 可控制输入项是否显示、是否可编辑
- 可控制 OpenAI / Gemini 协议是否开放
- 可控制调试面板、下载按钮、缩略图、徽标等前台功能
- 可配置默认协议、默认分辨率、默认数量，以及 Base URL / API Key / Prompt 等兜底值
- 管理员修改后会通过站点级接口写入服务端配置文件，对所有访问者统一生效

### 4. 面向图片的生成体验

- 不再生成 SVG 文本，而是直接返回图片结果
- 生成中显示模拟进度和当前请求状态
- 生成完成后在右侧展示主图与多图缩略图切换
- 支持直接下载当前选中的结果图片

### 5. 调试视图

右侧 `调试` 面板会输出当前请求的关键信息：

- 请求协议
- 最终命中的接口地址
- 模型名
- 画幅比例
- 解析后的目标尺寸
- 结果 MIME 类型
- 返回时间
- Gemini 附带文本 / OpenAI 修订提示词（如有）

---

## Architecture

### File Structure

```text
app/
  admin/
    page.tsx            # 管理员页面
  api/
    admin-config/
      route.ts           # 读写站点级管理员配置
    generate-image/
      route.ts           # 根据协议转发生图请求
    list-models/
      route.ts           # 按协议代理模型列表
  globals.css            # 全局样式与设计 token
  layout.tsx             # 根布局与 metadata
  page.tsx               # 首页壳层 + Hero + ImageGenerator
components/
  admin-console.tsx      # 管理员控制台
  image-generator.tsx    # 主工作台组件
  ui/                    # shadcn/ui 原子组件
lib/
  admin-config-client.ts # 前端管理员配置请求封装
  admin-config.server.ts # 管理员配置文件读写
  admin-config.ts        # 管理员配置结构、默认值、校验
  image-generation.ts    # 协议常量、尺寸映射、Zod 校验
```

### Data Flow

```text
User input
  |
  v
[Client] 录入协议 / Base URL / API Key / model / prompt
  |
  v
[Client] POST /api/generate-image
  |
  v
[Server] 按 protocol 分发：
         - OpenAI 协议 -> /images/generations
         - Gemini 协议 -> models/{model}:generateContent
  |
  v
[Server] 统一整理为 images[] + 调试元数据
  |
  v
[Client] 渲染主图预览 / 缩略图切换 / 调试信息 / 下载

管理员配置流：

[Admin]
  |
  v
[Client] PUT /api/admin-config
  |
  v
[Server] 写入 .data/admin-config.json
  |
  v
[Client] 首页加载时 GET /api/admin-config 并应用到工作台
```

---

## Notes

- OpenAI 协议会把画幅比例和分辨率映射成具体尺寸，例如 `16:9 + 2K -> 2048x1152`
- OpenAI 协议支持通过 `n` 参数一次返回多张图片
- Gemini 协议会把画幅比例与分辨率写入 `generationConfig.imageConfig`
- 为了减少浏览器直接暴露第三方接口细节，真正的生图请求都经由服务端路由代理
