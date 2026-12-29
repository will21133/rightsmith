# Rightsmith: check the rights to your game's assets

Your game is nearly done. Where did `hit_03.ogg` come from, and may you sell a game with it?

Rightsmith reads every picture, sound, font, 3D model and library in a game's folder, shows what each file says about its origin, and compares licences with your plans. It keeps a record of where everything comes from, writes the credits, and drafts the statement on AI content that Steam asks for. [中文](docs/README.zh-CN.md)

![An example game: music that must not be sold, a picture without a source, the credits, and the draft for Steam](docs/images/demo.gif)

One rule stands behind all others: **a file without a stated source never passes.**

## What it notices

- A font of Windows or macOS that was simply copied into the game. Microsoft answers "Can I embed the fonts into a game?" with "No".
- Music under CC BY-NC in a game that is sold.
- A picture whose metadata names an AI generator, recorded as hand-drawn.
- A file name like `shutterstock_184467.jpg` without a receipt.
- An npm library under the GPL in a game that is not open source.
- A file that was replaced after you confirmed its source.
- Fonts, scripts or pictures that the game loads from other websites.

It finds origins in metadata (EXIF, XMP, IPTC, ID3, font tables, glTF), the download record of macOS and Windows, licence files and readmes beside the assets, the Unity Asset Store mark in `.meta` files, package lists, and lists that the project keeps itself, such as `ART_SOURCES.json` or a table of downloads.

## What it cannot do

- **It cannot see likeness.** Whether a melody or a character resembles somebody else's work, no part of this program can tell.
- **Most files say nothing.** In five open-source games I tried, many assets came out as "source unknown". Then somebody has to remember, or the file has to go.
- It cannot look into packed archives, and it cannot detect AI pictures whose metadata was removed.
- It is no legal advice, it does not check names, trademarks, privacy or age ratings, and "recorded, no objection" is no proof that you are safe.

## With an AI assistant

This is where it saves time. An assistant that supports MCP, such as Claude, can go through hundreds of files, open source pages, read licences and fill in the records.

It cannot approve its own work. A person confirms each record in the app or in the terminal. Settings that would make the check milder, such as "the game earns no money" or "ignore this folder", have no effect until you agree. Only confirmed works go into the credits. If a file says CC BY-NC and the assistant records it as "own work", the file remains blocked. [How to connect it](docs/ai-assistants.md)

## Command line

```bash
rightsmith check path/to/game            # exit code 1 if something must go
rightsmith check path/to/game --strict   # exit code 2 if anything is still open
rightsmith confirm path/to/game
rightsmith credits path/to/game
rightsmith report path/to/game --out report.html
```

`check` changes nothing in the game's folder. Records live in `rightsmith.json` beside the game, so they can go into version control with it.

## Install

From the [download page](https://github.com/will21133/rightsmith/releases), take `arm64.dmg` for a Mac with an M-series chip, `x86_64.dmg` for a Mac with Intel, or `x64-setup.exe` for Windows 10 or 11. For Linux there is a `.deb` (Ubuntu 22.04 or newer) and an `.AppImage`. The first start brings a warning, because I have not bought a developer certificate. Mac: **System Settings → Privacy & Security → Open Anyway**. Windows: **More info → Run anyway**.

For the command line, use the source with Node.js 22.18 or newer:

```bash
git clone https://github.com/will21133/rightsmith.git
cd rightsmith && npm install
npm run app        # opens http://127.0.0.1:6088
npm link           # makes the command "rightsmith" available
```

Everything runs on your computer. The program itself sends nothing anywhere. If you ask it to check for a new version, it asks GitHub for the version number; an AI assistant sends what it reads to its own service.

## Engines

Any folder works. Unity, Godot, Unreal, web and Electron projects are recognised, and files that do not go into the game are left out where the project says so.

## How it was checked

Readers were compared with fontTools, mutagen and Pillow on 95 real fonts and sounds, without a difference. What the program says about licences comes from official pages, listed with their dates in [docs/SOURCES.md](docs/SOURCES.md), together with those that could not be read.

## How it was made

I am a student and wrote this with a lot of help from AI coding tools. It is new and has not been used for a real release yet, so reports of wrong results are very welcome.

GPL-3.0-or-later. Your game does not become GPL by being checked with it.
