# 项目管理与会议录音历史联调

本目录记录早期真实接口试点。当前一期采用云家族自研项目服务，交付和切换范围以[项目管理 PRD](../prd/pages/工作中枢-项目.md#一期交付方案--云家族自研项目服务)为准。

本地命令行用来联调录音、LangGraph 审阅和 OpenProject API。使用测试项目、测试账号和合成录音。OpenProject API Token 作为服务端环境变量 `OPENPROJECT_API_TOKEN` 提供。

准备 ffmpeg、whisper.cpp 的 `whisper-cli`、支持中文的 Whisper 模型和 Python 3.11+。在虚拟环境安装 `pilot/requirements.txt` 后执行：

```sh
python pilot/meeting_to_tasks.py meeting.wav \
  --whisper-model /path/to/ggml-base.bin \
  --url http://127.0.0.1:8037 \
  --project 1 --existing-task 2 --task-type 1
```

参数使用试点实例中的实际 ID。脚本展示转写依据和新增行动项。确认后才追加任务活动并创建工作包。相同录音顺序重跑时复用之前写入的工作包和活动。

## 移动端和 PC

启动本地试点服务：

```sh
python pilot/server.py --project 3 --task-type 1 \
  --whisper-model /path/to/ggml-base.bin \
  --token-file /path/to/openproject.token
```

打开 `http://127.0.0.1:8038/index.html?review=project-agent-mobile&meetingApi=1`，从「会议录音」进入真实录音或上传入口。同一服务的 PC 入口为 `http://127.0.0.1:8038/index.html?review=project-agent-pc&meetingApi=1`，可打开 OpenProject 项目任务。录音和上传可先在页面回听，确认后把转写原文附到选定任务，并按填写的行动项创建工作包。

服务仅监听本机回环，默认读写指定试点项目。确认前的草稿保存在进程内，原录音保留在当前浏览器页面。线上推广需要接入企业身份与项目权限、HTTPS、草稿持久化及音频存储。

## 商务项目资料与待办

商务可在移动工作台的「项目」页进入自己创建的试点项目。资料支持 UTF-8 TXT、Markdown、含可复制文字的 PDF 或 DOCX，单文件最多 8 MB。PDF 使用 pdftotext，macOS 上的 DOCX 使用 textutil。资料作为首个项目任务的附件保存在 OpenProject。生成服务复用配置的线上分析模型或本地 Codex 试点。商务可核对、调整、选择并分派生成的待办，确认后在 OpenProject 创建任务。移动「待处理」按试点员工身份读取当前分派给该员工的未关闭任务。

## 移动端对接项目后端

移动端调用 AI获客 后端同源路径。OpenProject 的主地址和服务凭据由后端管理。任务详情页面使用详情接口返回的数据直接渲染。

| 接口 | 最少参数 |
| --- | --- |
| GET `/pilot/api/workflow` | `actor`，查看单个项目时加 `project` |
| POST `/pilot/api/workflow` | 创建时传 `action=create`、`actor`、`key`（32 位十六进制幂等键）、`name`。商务可省略 `task` |
| GET `/pilot/api/my-project-tasks` | `actor`，仅返回该试点身份的未关闭待办 |
| GET `/pilot/api/project-task` | `project`、`task`、`actor`，返回标题、项目名、状态、负责人、`start`、`due` 和 `description` |
| GET `/pilot/api/project-material` | `project`，返回资料与已创建任务 |
| POST `/pilot/api/project-material` | 原始文件字节，头部 `X-Project-Id`、`X-File-Name`（URL 编码），返回 `draft_id`、`attachment_id`、待确认的 `tasks` |
| POST `/pilot/api/project-material-confirm` | JSON `project`、`draft_id`、`tasks`。每条传 `index`（草稿数组下标）、`title`、`description`、`assignee`（角色或空字符串） |

本地的 `actor` 仅用于联调，合法值为 `manager`、`business`、`staff`、`qa`。生产环境需要由后端从已登录产品会话取身份，并校验企业与项目权限。资料及已确认任务写入 OpenProject，待确认的解析草稿在当前进程内保留一小时。

## 替换线上模型

每个提供方独立配置完整 HTTPS 接口地址、模型名和 API Key。服务端读取变量，浏览器继续调用同一组试点接口。当前支持以下响应格式。

| 变量前缀 | 请求 | 响应 |
| --- | --- | --- |
| `MEETING_TRANSCRIPTION` | multipart，`file`、`model`、`language` | JSON 对象的 `text` 字段 |
| `MEETING_EXTRACTION` | JSON，Chat Completions 兼容的 `model` 和 `messages` | `choices[0].message.content` 内含 `existing_task_id`、`action` 的 JSON 对象 |

各前缀使用 `_URL`、`_MODEL`、`_API_KEY`。设置线上转写后可以省略 `--whisper-model`。本地提取用明确的「新增行动项」和项目任务名称做建议，页面可以人工改正。线上提取只收到转写及试点项目任务候选。换其他接口协议时，在 `model_providers.py` 中实现相同输入和输出。

## 会议纪要 AI 插件

录音转写后，插件使用项目任务候选生成可编辑的纪要、任务关联和行动项。人工确认后，纪要和原始转写一起写入关联任务活动或新行动项描述。当前需要关联已有任务或确认新增行动项以完成归档。

设置 `MEETING_EXTRACTION_URL`、`MEETING_EXTRACTION_MODEL` 和 `MEETING_EXTRACTION_API_KEY` 调用兼容 Chat Completions 的模型。会议插件要求模型 JSON 额外返回 `summary`。本地试点也可以设置 `MEETING_AI_CODEX=1` 使用已登录的 Codex CLI，线上模型配置优先生效。两者都未配置时，页面显示基于转写的草稿。调整纪要生成规则可修改 `meeting_ai.py` 中的提示词。

## 多项目日报

启动时为每个额外试点项目传入一个 `--report-project ID`。默认会议试点项目也可填日报。移动工作台的「日报」入口可以在同一份日报中添加多条进展，逐条选择项目、核对任务和行动项，再确认写入。写入成功后可到相应的 OpenProject 项目或任务页面回读。相同项目、日期和正文重试复用原活动。当前接入的是日报正文，附件和历史版本仍由原型演示。

## 项目管理主流程

配置 `--workflow-users MANAGER STAFF QA`，值依次为三个 OpenProject 测试用户 ID。使用系统默认的 Task 类型、Project admin 和 Member 项目角色。PC 和移动工作台的「项目管理联调」入口打开同一页面。主管或已配置的商务创建项目，主管将开发任务分派给员工，员工报告卡点，主管处理后关闭开发任务和卡点并创建测试交接，测试人员确认接手。项目、成员、任务和状态均存于 OpenProject，页面重新访问时回读当前状态。

本地实例使用 `--workflow-users 5 6 7 --business-user 8`。商务新建时会加入该项目，可参与任务分派，并管理该项目的排期和资料。页面允许切换试点角色，后端按该角色及阶段验证操作顺序。实际 API 调用使用服务端试点令牌，部署时需要将角色绑定到企业登录账号，并换为相应权限的凭据。

## Codex 使用与项目工时

给本地服务追加 `--codex-usage-config /private/path/codex-usage.json`。配置只登记已获授权的会话目录、Codex 创建者 ID 与员工 ID，以及工作目录与 OpenProject 项目 ID 的对应关系。映射项目还需列在 `--project` 或 `--report-project` 中。配置放在服务端，勿提交真实账号标识。

```json
{
  "sessions": "~/.codex/sessions",
  "employees": {"<Codex 创建者 ID>": 6},
  "projects": [{"root": "/absolute/path/to/authorized/worktree", "project": 9}]
}
```

移动工作台打开「日报 → 从 Codex 生成日报」。PC 工作台打开「Codex 使用与项目工时」。选日期后按上海工作日读取本机已结束轮次。按员工与项目去重并合并并行时段，跨日运行时间按日截断，日志 Token 用量归轮次结束日。总 Token 包含日志中的缓存输入，界面另列缓存量。模型和来源标识随草稿展示，草稿文本来自所选轮次的完成摘要，员工可修改。

员工选择关联任务，独立填写实际投入分钟数。确认后将日报原文和会话来源附到任务，将确认工时写为 OpenProject 原生工时条目。相同请求重试复用条目。一名员工一个项目每日确认一份。当前仅覆盖配置的本机目录及已映射项目，企业身份、远端采集、已确认日报修订仍待接入。

「查看已提交日报」通过产品后端回读已保存的日报与工时，打开页面无需原项目系统会话。历史读取使用后端试点凭据，不依赖浏览器 Cookie 或原 Codex 会话仍留在本机。试点仅监听本地。客户上线前需将此读取和确认接口绑定产品登录、企业和项目权限。

项目联调页的「查看或调整排期」提供甘特图、日历和手机任务列表。主管可拖动甘特条再确认，也可从日历打开日期编辑器。两种入口共同读写 OpenProject 工作包日期；首次纳入试点排期时保留原定日期，后续改期不会覆盖快照。页面支持手工排期，自动依赖排期仍待验收。
