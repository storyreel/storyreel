<!--
DRAFT of 2026-12-04, not published. Before this goes public:
  1. The demo video is on the project page (its own repository, storyreel/website) and a still of it in docs/demo.jpg (see the block below the first paragraph).
  2. The cloud works. This text is written as if it were open; don't publish before it is.
  3. The licence of the FLUX.2 VAE file is confirmed at its official source (see "The models").
  4. The coffee link works, and hello@storyreel.ch receives mail.
  5. A GitHub release v1.0.0 has a file named exactly Storyreel.zip (step 2 of "Set it up on Windows" and the page's button link to it).
-->

# Storyreel

**Scribbles into film.**

Storyreel is a storyboard for the rough stage. Fast iterations with the help of AI: sketch a shot, rough details get added, time it to music.

<!-- DEMO VIDEO: about 60 seconds, a scribble turning into a drawing, then the film playing over its music.
     Put the video on the project page and a still of it in docs/demo.jpg, then take this comment away. -->
[![A rough sketch on the left and the drawing the model made of it on the right](docs/demo.jpg)](https://storyreel.ch)

## Why I made it

I needed a tool to get me going on a 3D film, but I'm not that into drawing storyboards. So Storyreel came to life. With the help of AI, it turns bad drawings into slightly less bad drawings. If you love drawing your boards by hand, this probably isn't for you.

It's free and open source. For the AI, it needs your own graphics card (12 GB or more) and ComfyUI (about 16 GB with its models). On a laptop, or if you want a simple setup, you can use cloud rendering instead. I sell packages for it. They're not free.

I made it for my own film. Maybe it helps with yours.

Support happens in my spare time, but I try.

## What you can do with it

- **Sketch.** Sketch on a wall and move the drawings around like sticky notes.
- **Writers.** Write a script and bring it together with your sketches.
- **Live.** Sketch it, say in a sentence what it is, and AI adds rough details and colour.
- **Actions.** Split a shot into smaller actions.
- **Music.** Time your sketches to music.
- **Export.** As a video, to After Effects or as a PDF.
- **Colour.** Describe the look in one sentence, and colour the whole film in it.
- **Renders.** Renders and clips from other programs show up in their shot and play in the film.
- **Agents.** Let Claude, Codex or another AI agent work on your film with you.

## Two ways to run it

You can draw in it without any AI. If you want AI to add details, that's free on your own graphics card.

For an easy setup or on a laptop, I opened a cloud renderer and offer render packs, which also support the project. The prices are on [storyreel.ch](https://storyreel.ch/#prices).

| | On your own computer | Storyreel cloud |
|---|---|---|
| What it costs | Nothing. | Paid by the hour of drawing. No subscription. |
| What you need | A graphics card with 12 GB of memory or more, and ComfyUI. | The board, a small download. No graphics card and no model files. |

## Set it up on Windows

What you need:

- Windows 10 or 11.
- A graphics card with 12 GB of memory or more.
- [ComfyUI, the portable Windows version](https://docs.comfy.org/installation/comfyui_portable_windows), in a current version: the model needs one from 2026. No extra nodes are needed.
- About 16 GB of disk space: 4 GB for ComfyUI and 12 GB for the three model files that complete drawings. Describing a drawing in words takes another 5 GB, music 9 GB, and music in high quality another 19 GB. Install only what you want to use.
- Chrome or Edge.

You don't need to install Python. The board's server is one file that runs with the Python inside ComfyUI.

<!-- TODO when the cloud opens: the steps for the cloud (no ComfyUI, no model files). -->

Steps:

1. Unpack ComfyUI anywhere.
2. Download [Storyreel.zip](https://github.com/storyreel/storyreel/releases/latest/download/Storyreel.zip), the newest version, and unpack it anywhere. Or `git clone https://github.com/storyreel/storyreel.git`.
3. Drag your ComfyUI folder (the one that holds `python_embeded`) onto `start_board.bat`. The board opens at `http://127.0.0.1:8190` and asks for a folder for your first film. Pick one, or make a new one.
4. In the board, open **Setup** (top right) and choose your ComfyUI folder. From now on a double click on `start_board.bat` is enough.
5. Press **Install**. Setup fetches the model files for "Complete drawings"; tick the other lines if you want them too. You can also download the files yourself: Setup lists them with their official links.
6. Start ComfyUI with the **ComfyUI** button at the top of the board, and draw.

## Where your film lives

A project is any folder you choose. The board keeps three things in it:

- `storyboard/`: the board itself (`board.json`), one picture per sheet (`cards/`) and your exports (`export/`).
- `music/`: the film's track, and the parts it was made from.
- `shots/`: a folder per shot for each render row. Another program saves its pictures or clips there; the board only shows them.

Copy the folder and you have a backup. Settings that belong to your computer (the ComfyUI folder, the projects you opened) are in `board_settings.json` beside the app, not in the project.

## The models

Storyreel ships no model. When you press Install, Setup fetches them from their official places:

- [FLUX.2 klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8) by Black Forest Labs completes the drawings. Apache 2.0.
- Its text encoder, [Qwen3 4B](https://huggingface.co/Qwen/Qwen3-4B). Apache 2.0.
- The FLUX.2 VAE. <!-- TODO: confirm its licence at the official source and link that source; the repackaged file the board links to today sits in a repository tagged non-commercial. -->
- Optional: [Qwen3-VL](https://huggingface.co/Comfy-Org/Qwen3-VL) describes a drawing in words (Apache 2.0), and [ACE-Step 1.5](https://huggingface.co/ACE-Step/Ace-Step1.5) makes music (MIT).

## Some time in the future

- Paper import
- More drawing styles
- iPad
- Keyboard shortcuts
- Mac

**Ideas, bugs, questions?** Write to [hello@storyreel.ch](mailto:hello@storyreel.ch) or [open an issue](https://github.com/storyreel/storyreel/issues).

## Licence

Storyreel is free software under the [GNU Affero General Public License, version 3](LICENSE). In short: use it, change it and share it. If you offer a changed version to others, also as a service over a network, you publish your changes under the same licence.

© 2026 [Moritz Köhler](https://moritzkoehler.ch). Made in Switzerland. Project page: [storyreel.ch](https://storyreel.ch)

If it helps you, a coffee is welcome. <!-- TODO: coffee link -->
