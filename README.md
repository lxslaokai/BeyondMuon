# Research Agent Public Phase 1

这是一个面向文献研究的本地 Research Agent 公开阶段分支。它把公开检索、题录去重、候选假设、来源编号、本机 PDF 摘录、有限追问、报告导出和桌面/安卓界面放在同一套工作流中。

本分支用于展示研究 Agent 的软件开发过程和可复现的通用流程，不是完整内部研究仓库，也不承载任何专利授权结论。

## 功能

- 通过 Crossref、arXiv、Europe PMC 和公开专利入口查找候选来源。
- 区分论文、专利、失败请求和仅题录记录。
- 在本机导入 PDF 或手动摘录，使用片段编号回看引用位置。
- 生成待核验假设、对照问题和 Markdown 报告。
- 桌面工作台、移动网页和 Android 随身阅读入口共用来源编号规则。
- 本地保存研究设置；API 密钥不进入题录、报告或浏览器页面内容。
- 提供不依赖内部快照的公开演示回放，用于检查界面和导出流程。

## 快速开始

Windows 下可以双击 `启动研究Agent.cmd`。也可以在仓库根目录运行：

```powershell
python -X utf8 -m agent.web --no-browser
```

然后打开终端输出的 `http://127.0.0.1:<port>/`。研究任务默认使用本地规则；只有用户明确配置兼容的模型服务后才会发送有限的题录片段。

安卓页面可作为本机阅读和文件摘录入口使用。构建或连接手机前，先阅读 `docs/public-usage.md` 中的权限和数据边界。

## 公开边界

为了避免在申请前公开未定稿的研究材料，本分支不包含：

- 内部 `runs/`、完整证据快照、真机截图和答辩材料；
- 个人姓名、学号、密钥、令牌、私钥、Cookie 或本地绝对路径；
- 完整专利权利要求、技术交底、内部查新记录和未发布实验结果；
- 课程表格及其他人员信息。

未命中论文或专利不代表全球首创，也不代表具备专利新颖性、创造性或可授权性。正式研究应逐段打开原论文、附录或权利要求，并保留来源失败和未核对项。

## 相关项目

- 原始开源项目：[marcotchen/BeyondMuon](https://github.com/marcotchen/BeyondMuon)
- 本分支的公开阶段记录：[`docs/public-development.md`](docs/public-development.md)
- 使用与安全边界：[`docs/public-usage.md`](docs/public-usage.md)

## 许可证

上游许可证和第三方许可证仍以仓库中的 `LICENSE` 与 `licenses/` 为准。
