# QuizForge · 题铸

纯本地优先的跨平台智能刷题软件。导入 **PDF / Word (.docx) / 图片题库**，自动识别并拆分为可反复练习的结构化题库，支持 **单选、多选、填空、简答、会计分录** 五大题型。

基于 **Tauri 2 (React + TypeScript + Tailwind CSS + Rust)** 构建，一套代码通过 GitHub Actions 自动产出 **Windows / macOS / Android / iOS** 四端安装包。

---

## 核心特性

- **混合解析引擎（免费优先 + AI 兜底）**
  - **Word (`.docx`) / 文本型 PDF**：默认使用本地规则引擎免费、离线解析，支持识别题型分节、题干、选项、填空位、会计借/贷分录行。
  - **双文件合并导入**：支持同时上传「题目文件」+「答案/解析文件」，按题号自动对齐合并；同时也支持「题后附答案」与「文末集中答案」。
  - **图片 / 扫描版 PDF / 复杂排版**：按需调用用户自填的 AI API（**BYOK**，兼容 OpenAI / DeepSeek / Google Gemini / 本地 Ollama / 自定义 OpenAI 兼容接口）。
  - **导入前可视化校对页**：高亮提示缺答案、借贷不平衡、选项不足等异常题，支持单题编辑及一键 **AI 重解析此题**。
- **五大题型完整支持**
  - **单选题 / 多选题**：选项高亮、可选多选漏选给一半分。
  - **填空题**：支持多空占位 `{{blank}}` 及 `|` 分隔同义答案。
  - **简答题**：参考答案对照、手动自评（完全正确 / 部分正确 / 答错了），配置 AI 后支持 **AI 语义批改**（打分 + 评语 + 遗漏得分点）。
  - **会计分录题**：结构化借/贷表单（动态增删行、常见会计科目联想输入、实时借贷平衡校验），乱序智能判分并逐行标注 `正确 / 金额错误 / 方向错误 / 多写 / 漏写`。
- **完整学习闭环**
  - 顺序刷题 / 随机刷题 / 按题型与章节筛选
  - 背题模式（直接展开答案与解析）
  - 自动错题本（可设置连续答对 N 次自动移出）与收藏夹
  - **FSRS-4.5 间隔重复复习**（首页实时展示今日待复习队列）
  - 模拟考试（自定义题型题量/分值、倒计时、答题卡跳转、交卷自动出分与复盘）
- **纯本地数据 & `.qbank` 迁移**
  - 所有题库、配图、做题记录和密钥均存储在本地 IndexedDB，无自建后端服务器。
  - 支持导出/导入 `.qbank`（ZIP 压缩包，含题目、配图与可选复习进度），方便电脑整理题库后传到手机。

---

## 本地开发与测试

### 前置依赖
- Node.js >= 20
- （仅桌面/原生打包需要）Rust toolchain + 平台原生依赖（Windows 需 MSVC Build Tools / WebView2）

### 常用命令

```bash
npm install          # 安装前端依赖
npm run dev          # 启动 Web 开发模式 (http://localhost:1420)
npm run typecheck    # TypeScript 类型检查
npm test             # 运行 Vitest 单元测试
npm run build        # 构建生产静态包 dist/
npx tauri dev        # 启动 Tauri 桌面应用开发模式
npx tauri build      # 构建当前系统桌面安装包
```

---

## 四端安装包发布（GitHub Actions）

仓库已内置 [`.github/workflows/release.yml`](.github/workflows/release.yml)。推送版本标签即可自动构建并上传至 GitHub Releases：

```bash
git tag v1.0.0
git push origin v1.0.0
```

产物包括：
- **Windows**：`.exe`（NSIS 安装包）/ `.msi`
- **macOS**：`.dmg`
- **Android**：`.apk`（arm64-v8a）
- **iOS**：`QuizForge-iOS-unsigned.ipa`（未签名安装包）

> **iOS 未签名 `.ipa` 安装说明（无需 \$99 开发者账号）**
> 1. 下载 `QuizForge-iOS-unsigned.ipa`。
> 2. 使用 **AltStore**、**SideStore**、**Sideloadly** 或 **TrollStore** 导入并安装到 iPhone/iPad。
> 3. 若使用免费 Apple ID 自签（AltStore/SideStore），每 7 天续签一次即可。

---

## AI 配置参考（BYOK）

打开应用左侧/底部 **「设置」** 填写即可：

| 服务商 | Base URL | 推荐文本模型 | 推荐视觉模型 |
| --- | --- | --- | --- |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` | — |
| OpenAI 兼容 | `https://api.openai.com/v1` | `gpt-4o-mini` | `gpt-4o` |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | `gemini-2.5-flash` | `gemini-2.5-flash` |
| 本地 Ollama | `http://localhost:11434/v1` | `qwen2.5:7b` | `qwen2.5vl:7b` |

---

## License

MIT
