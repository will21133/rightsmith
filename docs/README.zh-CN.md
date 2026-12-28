# Rightsmith：游戏素材版权检查

游戏快做完了。`hit_03.ogg` 是从哪里来的？带着它能卖吗？

Rightsmith 读取游戏文件夹里的每张图片、每段声音、字体、3D 模型和代码库，把文件自己写明的来历找出来，再对照许可和你的发布计划。它会留下来源台账、生成致谢名单，并起草 Steam 要求的 AI 内容申报。[English](../README.md)

![示例游戏：不能商用的音乐、来源不明的图片、致谢名单和 Steam 申报草稿](images/demo-zh.gif)

所有规则背后只有一条：**没有写明来源的文件，一律不放行。**

## 它能发现什么

- 直接拷进游戏的 Windows 或 macOS 自带字体。微软对“能否嵌入游戏”的回答是“不能”。
- 要卖的游戏里用了禁止商用（CC BY-NC）的音乐。
- 文件里带着 AI 工具标记，却登记成手绘的图片。
- 叫 `shutterstock_184467.jpg`、又没有收据的文件。
- 不开源的游戏里用了 GPL 许可的 npm 库。
- 你确认来源之后又被换掉的文件。
- 游戏运行时从别的网站加载的字体、脚本和图片。

线索来自：文件内部信息（EXIF、XMP、IPTC、ID3、字体表、glTF）、macOS 和 Windows 的下载记录、素材旁边的许可和说明文件、Unity 商店在 `.meta` 里留下的标记、依赖清单，以及项目自己的素材记录，例如 `ART_SOURCES.json` 或下载清单。

## 它做不到什么

- **看不出“像不像”。** 旋律、角色是否和别人的作品相似，它判断不了。
- **多数文件什么都没写。** 我试过的五个开源游戏里，很多素材都是“来源不明”。这时只能靠人回忆，想不起来就换掉。
- 看不到打包文件内部；AI 图片的标记被去掉后，也认不出来。
- 只管素材版权，不查游戏名、商标、隐私和分级。
- 它不是法律意见。“已登记，未见问题”不等于一定不侵权。

## 配合 AI 助手

支持 MCP 的助手（例如 Claude）可以逐个查几百个文件、打开来源页面、读许可、填好记录，省时间主要在这里。

但它不能批准自己填的内容。每条记录都要由人在界面或终端里确认。会让检查变宽松的设置，例如“游戏不赚钱”“忽略这个文件夹”，你同意之前不生效。没确认的内容也不会写进致谢名单。文件里写着禁止商用，助手却填“自己制作”，这个文件照样被拦下。[连接方法](ai-assistants.zh-CN.md)

## 命令行

```bash
rightsmith check 游戏文件夹            # 有必须更换的素材时，退出码为 1
rightsmith check 游戏文件夹 --strict   # 只要还有没查清的，退出码为 2
rightsmith confirm 游戏文件夹
rightsmith credits 游戏文件夹
rightsmith report 游戏文件夹 --out report.html
```

`check` 不改动游戏文件夹。台账是游戏旁边的 `rightsmith.json`，可以和游戏一起纳入版本管理。

## 安装

在[下载页](https://github.com/will21133/rightsmith/releases)选文件：M 系列芯片的 Mac 用 `arm64.dmg`，Intel 的 Mac 用 `x86_64.dmg`，Windows 10 / 11 用 `x64-setup.exe`，Linux 有 `.deb`（Ubuntu 22.04 或更新）和 `.AppImage`。第一次打开时系统会警告，因为我没有买开发者证书：Mac 到“系统设置 → 隐私与安全性”点“仍要打开”，Windows 点“更多信息 → 仍要运行”。

想用命令行，请从源码运行，需要 Node.js 22.18 或更新版本：

```bash
git clone https://github.com/will21133/rightsmith.git
cd rightsmith && npm install
npm run app        # 打开 http://127.0.0.1:6088
npm link           # 之后可以直接使用 rightsmith 命令
```

全部在你的电脑上运行，程序本身不上传任何东西；AI 助手会把它读到的内容发给自己的服务。

## 支持的引擎

任何文件夹都能查。能识别 Unity、Godot、Unreal、网页和 Electron 项目；项目里写明不打包的文件会自动排除。

## 怎么验证的

用 fontTools、mutagen 和 Pillow 对照了 95 个真实字体和声音文件，没有差异。关于许可的说法都来自官方页面，出处和日期见 [SOURCES.md](SOURCES.md)，读不到的也列在里面。

## 怎么做出来的

我是学生，开发时大量借助了 AI 编程工具。它还很新，没有在真正上架的游戏上用过；发现结果不对，欢迎告诉我。

GPL-3.0-or-later。用它检查游戏，不会让你的游戏变成 GPL。
