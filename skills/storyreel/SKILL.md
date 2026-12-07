---
name: storyreel
description: Work on a Storyreel film, a storyboard made with the Storyreel board (its folder holds storyboard/board.json). List its shots, colour shots with the local image model, set how a colour row is painted, or let the model describe a shot, with the storyreel command instead of editing the film's files.
---

# Storyreel

Storyreel is a storyboard board that runs on this computer. A film is a folder. The board shows it as shots in rows: the Sketch row, colour rows that the image model paints, and render rows that show pictures or clips from other programs.

The `storyreel` command does the board's work from the command line, with the board's own code, so a picture comes out as it does from the board's buttons. The board itself does not have to be open.

## Running it

The app is in `{{APP}}`. Run the command from any folder:

{{RUN}}

```
storyreel list               the film's shots and rows, and what each frame holds
storyreel look               how each colour row is painted, and the named looks
storyreel look "WORDS"       set how the colour row is painted: a named look, or your own words
storyreel colour 4           colour shot 4; a colour frame it had goes onto the board's wall
storyreel colour 2 5 6       colour several shots
storyreel colour --rest      colour every shot that has a sketch but no colour frame yet
storyreel describe 4         let the model write shot 4's text from its sketch
storyreel help               all commands and options
```

Options: `--film FOLDER` (default: the film last opened in the board), `--row NAME` (which colour row, default the first), `--seed N` (another version of a picture), `--replace` (describe: write over a text the shot has).

## How to work with it

1. Start with `storyreel list`. Its first line names the film it works on. Check that this is the film the user means; if not, add `--film FOLDER`.
2. Name shots as the board does: `4` is the shot whose name starts with 4 ("4 Forest"), which need not be the fourth shot. `#5` is the fifth shot. If it is unclear which shot the user means, ask.
3. `colour` and `describe` need ComfyUI running on 127.0.0.1:8188. If it is not, the command says so: ask the user to start it with the ComfyUI button in the board. A frame takes seconds, or minutes when ComfyUI is busy with other work, so run a long batch in the background.
4. Run one storyreel command at a time.
5. After a change, tell the user to press F5 in the board if it is open. The board does not save over the change until then.

## Take care

- A row's look decides how every shot is painted from then on. Change it only when the user asks.
- `describe --replace` writes over a shot's text, which the user usually wrote. Do it only with their OK; the old text is printed, so it can be put back.
- Nothing is lost when a shot is coloured again: its old colour frame goes onto the board's wall.
- Never delete files in the film's `storyboard/cards/` or `shots/` folders. `shots/` holds renders from other programs.
- The running board (http://127.0.0.1:8190) belongs to the user: do not open, switch or close films there.
- What no command does yet (a shot's name, length or text) can be changed in `storyboard/board.json`: read it first, change only those fields, keep it valid JSON. Splitting shots, the script, music, blends and exports are done in the board.

## A film folder

- `storyboard/board.json`: the film.
  - `shots`: each has `id`, `name`, `dur` (seconds), `text`, optionally `tone` (mood and light) and `colour` (its colour plan), and `cards` (row key to picture id). A split shot has `beats`: frames with their own `cards`.
  - `rows`: `drawing` is the Sketch row. A colour row has a `style`, the sentence the model paints by. A render row's key is a folder name.
  - `cards` (picture id to its row and text), `wall`, `bin`.
- `storyboard/cards/<id>.png`: the pictures.
- `shots/<shot id>/<row key>/`: what a render row shows, the newest picture or clip in it.
- `music/`: the film's music. `storyboard/export/`: exports.

This page was put here by `storyreel skill`. The original is in the app folder; run that command again after moving the app.
