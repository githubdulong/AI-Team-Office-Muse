<div align="center">

<img src="assets/banner.png" alt="AI 团队办公室 · Muse 版" width="100%">

# 🏢 AI 团队办公室 · Muse 版

**董事长 MuTu 坐老板椅喝茶，指着谁派给谁；Muse 总经理往下派，成员回工位真干活。**

**Chairman MuTu points, Muse the GM delegates, and the team walks back to their desks to do real work.**

![Scene](https://img.shields.io/badge/场景-等距_3D_办公室-5ac8fa?style=flat-square)
![Dispatch](https://img.shields.io/badge/派单-真实执行-34c759?style=flat-square)
![Team](https://img.shields.io/badge/团队-OpenClaw_·_DeepSeek_Harness_·_Codex_·_Minis-af52de?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-ff9500?style=flat-square)

[中文](#-中文) · [English](#-english)

</div>

---

## 🇨🇳 中文

### 这是什么

一个运行在 **Muse Space** 里的 AI 团队办公室：按建模图重建的两层办公楼（一楼大、二楼一半俯瞰大厅），骨骼动画人物会自己走动。没任务时散步、运动、看书、喝咖啡；一派单，董事长指着人发话，成员走回工位办公。

### 组织架构

| 角色 | 说明 |
| --- | --- |
| 😎 董事长 **MuTu** | 墨镜西装，老板椅喝茶巡场；可单独直派，也可交给总经理往下派 |
| 🧭 总经理 **Muse** | 拆解任务、转派最合适的成员、验收结果再汇报 |
| 🦞 **OpenClaw** | 基本任务，图快 |
| 🐋 **DeepSeek Harness** | 复杂任务，图稳 |
| 💻 **Codex** | 写代码 |
| 📱 **Minis** | 手机端主控 |

### 功能

- 🎬 **活的办公室**：闲时自由活动（散步/运动/看书/咖啡），派单后回工位，动画丝滑
- 👉 **指人派单**：董事长指着谁、气泡发话，成员走过去接单
- 📋 **真实派单**：直派 / 经总经理转派两种模式；排队 → 执行 → 完成/失败状态实时回写，失败可重试，结果带证据
- 🚫 **不造假**：状态不能手动假装完成，通道不通就明确报失败
- 🏢 **两层办公楼**：2F 董事长办公室、会议室、屋顶露台、楼梯间；1F 开放办公区、财务室、卫生间、杂物间、茶水间、前台接待，多扇门可点开关
- 🐟 **鱼鱼小队 + 墨镜大熊**：全部可点对话下指令（气泡/粒子/涟漪/音效反馈），可传话给总经理
- 🪜 **召唤上楼**：点 Muse 或「召唤 Muse 上楼听令」，他走楼梯上二楼站到董事长面前等指令
- 🌗 **自动暗黑**：入夜或系统暗色自动切换并亮起办公室灯光，也可手动切换；全景/跟随视角、实况 ticker、派活筛选与结果展示
- 🎨 **黑白扁平 iOS 风 UI**（2026-12-25 改版）：系统灰底白卡 / 纯黑底深灰卡、细字重、状态绿/红小字、浅蓝胶囊选中态，无拟物、无渐变玻璃光晕；已去掉自选主题色，只留明暗跟随系统/手动与语言
- 💾 **设置服务端持久化**：场景（办公室/沙滩）、明暗、语言等设置存 Space 服务端数据库（settings 表），不靠浏览器缓存，换设备/隔天打开不还原
- 🏖️ **沙滩**：舞台右上角「🏢 办公室 / 🏖️ 沙滩」一键切换并记住选择；海滩下工作中是沙滩工位、休息是躺椅、闲时看海/看书/拉伸/聊天，董事长沙滩椅喝茶，点 Muse 走到面前听令，派活逻辑不变。海滩场景模型来自 [3dassets.dev](https://3dassets.dev)「Beach Surf and Paddle Kit」（CC0 1.0）
- 🖐️ **双场景丝滑手势**（2026-12-25）：办公室与沙滩都支持单击聚焦到点中成员/区域、双击放大再双击还原、两指捏合缩放、两指拖动平移（带轻旋），松手惯性滑行、阻尼缓动跟随，iOS 手感无跳变

### 教程

1. **建 Space**：把本仓库源码下载后发给你的 Muse，说：`按这个源码建 Space，名字 AI 团队办公室`。
2. **接你的团队**：成员通道按你自己的环境接（OpenClaw / DeepSeek Harness / Codex / Minis 各走各的真实通道）；没有的成员改名或删掉即可。
3. **派单**：打开 Space，选成员直派，或交给 Muse 总经理往下派，看着他们回工位干活。

> 源码已脱敏：无真实地址、密码、账号、派单记录。董事长形象与名字是 MuTu 本人设定，复用请换成你自己的。

### 参考与致谢

等距微缩办公室的呈现思路参考了开源项目 [Gaurav2693/ai-office](https://github.com/Gaurav2693/ai-office)（MIT）与 [atlassian-labs/roving-office](https://github.com/atlassian-labs/roving-office)（Apache-2.0），本仓库为 Muse Space 内的独立实现，致谢原作者的灵感。

---

## 🇬🇧 English

### What is this

An AI team office that lives in a **Muse Space**: a two-storey office building (big ground floor, half-size upper floor overlooking the hall) with skeletal-animated characters. Idle members stroll, work out, read, or grab coffee; dispatch a task and the chairman points, a speech bubble pops, and the member walks back to their desk.

### Org chart

| Role | Description |
| --- | --- |
| 😎 Chairman **MuTu** | Sunglasses and suit, sipping tea in the boss chair; dispatch directly or via the GM |
| 🧭 GM **Muse** | Breaks tasks down, delegates to the best member, verifies before reporting |
| 🦞 **OpenClaw** | Everyday tasks, fast |
| 🐋 **DeepSeek Harness** | Complex tasks, steady |
| 💻 **Codex** | Coding |
| 📱 **Minis** | Phone-side control |

### Features

- 🎬 **A living office**: idle wandering, workouts, reading, coffee; back to desks when dispatched
- 👉 **Point-to-dispatch**: the chairman points at a member with a speech bubble
- 📋 **Real execution**: direct or via-GM dispatch; queued → running → done/failed written back live, retry on failure, results with evidence
- 🚫 **No faking**: status can't be manually faked; broken channels report failure honestly
- 🌗 Day/night mode, panorama/follow camera, live ticker, dispatch filtering
- 🎨 **Flat black-and-white iOS-style UI** (2026-12-25 redesign): system-gray/white cards, pure-black dark mode, fine type weights, green/red status text, light-blue capsule selection; no skeuomorphism, gradients, or glass effects; custom theme colors removed, only light/dark (system or manual) and language remain
- 💾 **Server-side persisted settings**: scene (office/beach), appearance, and language are stored in the Space server database (settings table), not browser cache, so they survive across devices and days
- 🏖️ **Beach**: one-tap office/beach scene switch (top-right, remembered); beach desks for work, loungers for rest, sea-gazing/reading/stretching when idle, chairman sipping tea on a beach chair, summon Muse to stand before him. Beach scene model: [3dassets.dev](https://3dassets.dev) "Beach Surf and Paddle Kit" (CC0 1.0)
- 🖐️ **Silky gestures in both scenes** (2026-12-25): tap to focus a member/area, double-tap to zoom in/out, two-finger pinch to zoom, two-finger drag to pan (with slight rotation), inertia glide with damped easing on release — iOS feel, no jumps

### Getting started

1. **Create the Space**: download this repo, send it to your Muse, and say: `Build a Space from this source, named AI Team Office`.
2. **Wire your team**: connect each member through your own real channels (OpenClaw / DeepSeek Harness / Codex / Minis); rename or remove members you don't have.
3. **Dispatch**: open the Space, dispatch directly or let Muse the GM delegate, and watch them work.

> Source is sanitized: no real addresses, passwords, accounts, or dispatch records. The chairman persona is MuTu's own; swap in yours when reusing.

### Credits

The isometric miniature-office presentation was inspired by [Gaurav2693/ai-office](https://github.com/Gaurav2693/ai-office) (MIT) and [atlassian-labs/roving-office](https://github.com/atlassian-labs/roving-office) (Apache-2.0). This repo is an independent implementation inside a Muse Space; thanks to the original authors for the inspiration.

---

<div align="center">

**MuTu 利用 Muse app 制作 · Made by MuTu using the Muse app**

</div>
