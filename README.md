<!--
DRAFT of 2026-12-03, not published. Before this goes public:
  1. Demo video and its still picture in docs/ (see the block below the first paragraph).
  2. The fal.ai engine is removed from Setup and from the server, so "nothing you draw leaves your computer" is true without a footnote.
  3. The cloud section says what is really live that day (now: nothing is).
  4. The licence of the FLUX.2 VAE file is confirmed at its official source (see "The models").
  5. The coffee link and the page address work.
  6. The pages call themselves Storyreel (their titles still say "Storyboard").
-->

# Storyreel

Storyreel is a storyboard that completes your sketch while you draw.
It is not there to make a good drawing better. It is there to make a bad drawing look like something.

<!-- DEMO VIDEO: about 60 seconds, a scribble turning into a drawing, then the film playing over its music.
     Put the video on the project page and a still of it in docs/demo.jpg, then take this comment away. -->
[![A rough sketch on the left and the drawing the model made of it on the right](docs/demo.jpg)](https://storyreel.ch)

It is free and open source, and it runs on your own graphics card. Nothing you draw leaves your computer.

## What you can do with it

- **Draw a shot, roughly.** With Live on, the Result window follows every stroke and shows a pencil, ink or grey-tone drawing of what you meant. On an RTX 5070 Ti one picture takes about 1.3 seconds once the model is loaded.
- **Add to a finished drawing.** New lines are blue. Name them in the description ("a sun", "a second bird") and the model draws them in.
- **Cut it to music.** The shots sit in a strip over the track, the cuts snap to its bars, and the Film window plays the whole thing.
- **Colour it.** Add a Colour row under the sketches and describe its look in a sentence. The model colours each sketch in that look. Brush colour on by hand and it works your colours in.
- **Go inside a shot.** Split a shot into frames to show an action step by step.
- **Write it.** In the Script tab the film is text, and the shots follow what you write.
- **Make music for it.** Optional, with its own model: the music is made in parts and joined into one track.
- **Take it with you.** Export a video (1920 × 1080, with the music), a script that builds the film in After Effects, or a contact sheet to print.

A film is one folder on your disk. Copy the folder and you have a backup.

## Free on your own graphics card. The cloud is for convenience.

A graphics card costs money, and so does renting one. The board itself costs nothing: the code is open, and with your own NVIDIA card everything runs on your machine.

| | On your own computer | Storyreel cloud (not open yet) |
|---|---|---|
| What it costs | Nothing | Credits, paid per picture. No subscription. |
| What you need | An NVIDIA graphics card, ComfyUI and 12 GB of model files | A browser |
| Your drawings | Never leave your machine | Are sent to the cloud to be completed |
| Account | None | None. The board has its own ID, and there is no key to paste. |

The cloud is the same open model on a rented graphics card. It is there for a laptop, or for a day when you don't want to set anything up. It pays for the graphics card and a coffee. Nothing in the board is locked behind it.

<!-- When the cloud opens: take "(not open yet)" away and link the prices on the project page. Keep prices in one place, the page. -->

## Set it up on Windows

What you need:

- Windows 10 or 11.
- An NVIDIA graphics card. Storyreel was built and tested on an RTX 5070 Ti with 16 GB. Smaller cards are untested.
- [ComfyUI, the portable Windows version](https://docs.comfy.org/installation/comfyui_portable_windows), in a current version: the model needs one from 2026. No extra nodes are needed.
- 12 GB of disk space for the three model files that complete drawings. Describing a drawing in words takes another 5 GB, music 9 GB, and music in high quality another 19 GB. Install only what you want to use.
- Chrome or Edge. Other browsers are untested.

You don't need to install Python. The board's server is one file that runs with the Python inside ComfyUI.

Steps:

1. Unpack ComfyUI anywhere.
2. Download Storyreel: on this page, **Code > Download ZIP**, and unpack it anywhere. Or `git clone https://github.com/storyreel/storyreel.git`.
3. Drag your ComfyUI folder (the one that holds `python_embeded`) onto `start_board.bat`. The board opens at `http://127.0.0.1:8190` and asks for a folder for your first film. Pick one, or make a new one.
4. In the board, open **Setup** (top right). Enter the ComfyUI folder and save it. From now on a double click on `start_board.bat` is enough.
5. Setup lists the model files: which are there, which are missing, where each one goes, and its official download link. Download the three for "Complete drawings".
6. Start ComfyUI with the **ComfyUI** button at the top of the board, and draw.

macOS and Linux are untested. The server is plain Python (`python board_server.py`), but the buttons that start and stop ComfyUI only know the Windows version, so there you start ComfyUI yourself on port 8188.

## Where your film lives

A project is any folder you choose. The board keeps two things in it:

- `storyboard/v2/`: the board itself (`board.json`), one picture per sheet (`cards/`) and your exports (`export/`).
- `music/`: the film's track, and the parts it was made from.

Settings that belong to your computer (the ComfyUI folder, the projects you opened) are in `board_settings.json` beside the app, not in the project.

## The models

Storyreel downloads nothing by itself and ships no model. Setup links to the official files:

- [FLUX.2 klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8) by Black Forest Labs completes the drawings. Apache 2.0.
- Its text encoder, [Qwen3 4B](https://huggingface.co/Qwen/Qwen3-4B). Apache 2.0.
- The FLUX.2 VAE. <!-- TODO: confirm its licence at the official source and link that source; the repackaged file the board links to today sits in a repository tagged non-commercial. -->
- Optional: [Qwen3-VL](https://huggingface.co/Comfy-Org/Qwen3-VL) describes a drawing in words (Apache 2.0), and [ACE-Step 1.5](https://huggingface.co/ACE-Step/Ace-Step1.5) makes music (MIT).

## Licence

Storyreel is free software under the [GNU Affero General Public License, version 3](LICENSE). In short: use it, change it and share it. If you offer a changed version to others, also as a service over a network, you publish your changes under the same licence.

Made by 3dmedia. <!-- TODO: link 3dmedia's own site here -->

Project page: [storyreel.ch](https://storyreel.ch)

## Say thanks

If Storyreel saved you an afternoon: <!-- TODO: coffee link -->
