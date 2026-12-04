# Image Gen Tag for SillyTavern

Shows generated images right inside chat messages. Whenever a message contains

```
<image_gen>1girl, silver hair, school uniform, cherry blossoms, smiling</image_gen>
```

the tag is replaced by an image generated with your local **Stable Diffusion WebUI** (reForge, Forge or AUTOMATIC1111) or with **NovelAI**. Inside the tag you can write Danbooru tags or a plain description, whichever your model understands. Anima understands both.

- The image appears exactly where the tag is in the message.
- One message can hold several images: each tag becomes its own picture. Tags written right after each other (separated only by spaces or line breaks) are shown together in a grid. Even identical tags get separate images.
- It can teach the AI the tag for you: an optional instruction is added to the prompt so the model knows when and how to write `<image_gen>`.
- Images are saved with the chat (in SillyTavern's `user/images/<character>/`), so they're still there after a reload.
- Hover an image to generate a new version. Click it to open it full size.
- Tags that are still being streamed show a placeholder instead of the half-written prompt.
- Older messages, or new ones when auto-generation is off, get a **Generate** button instead.

Requires **SillyTavern 1.19.0 or newer**.

## Install

1. In SillyTavern, open **Extensions** (the cubes icon) and click **Install extension**.
2. Paste this repository's URL and install:
   ```
   https://github.com/7Tenku/SillyTavern-ImageGenTag
   ```
3. Open the **Image Gen Tag** panel in the Extensions list, choose the **Image source**, and click **Connect**.

## Set up the WebUI

Start the WebUI with the API enabled. In `webui-user.bat`:

```
set COMMANDLINE_ARGS=--api
```

Requests go through SillyTavern's server (its `/api/sd` proxy), so the WebUI needs no CORS settings.

- **WebUI on another computer:** start it with `--api --listen` and set the URL to `http://<that-pc-ip>:7860`.
- **Password-protected WebUI:** enter the login (`user:password`) under **Image source**.

## Set up NovelAI

1. In SillyTavern, open **API Connections**, choose **NovelAI**, paste your NovelAI key and connect once. The key is stored by SillyTavern's server, and this extension never sees it.
2. In the Image Gen Tag panel, set **Image source** to **NovelAI** and click **Connect**. It shows your subscription tier and Anlas.

**Models:** NAI Diffusion **V5** (Full, Full with Medium effort, Curated), V4.5 (Full, Curated), V4, V3 and Furry V3. The **NovelAI V5** and **NovelAI V4.5** buttons set suitable defaults.

**V5 and your Opus allowance:** V4.5 and older are unlimited on Opus. V5's free images instead come from a usage bar that refills over time (about 7,000 images a month at default settings). When the bar is empty, V5 images cost Anlas. If you generate a lot, V4.5 is the safe default. Medium effort (V5 Full only) always runs 14 steps of Euler Ancestral and ignores the negative prompt, but uses less of the bar.

**Anlas guard** (on by default) keeps every request within what Opus generates for free: at most 28 steps and 1 megapixel. Larger sizes are scaled down, keeping the aspect ratio, to multiples of 64. Turn it off only if you mean to spend Anlas, since auto-generation can produce many images.

The WebUI and NovelAI each keep their own generation settings (model, sampler, size, prompts), so switching back and forth doesn't overwrite either one. **NovelAI V5** sets V5 Full, 23 steps, CFG 5, Euler Ancestral, Karras, 832×1216. **NovelAI V4.5** sets V4.5 Full with 28 steps.

## Settings

| Setting | What it does |
|---|---|
| Generate automatically for new messages | Generates as soon as a reply that contains a tag finishes. When off, you get a Generate button instead. |
| Also handle tags in my own messages | Lets you write `<image_gen>` yourself. |
| Images generated automatically per message | Default 4. Tags beyond the limit get a Generate button. 0 = no limit. |
| Add instructions to the prompt | Injects the editable instruction text at the chosen depth, so the AI writes tags. |
| Image source | Stable Diffusion WebUI or NovelAI. Each has its own generation settings. |
| Checkpoint / Model | WebUI: the checkpoint (empty = whatever is loaded). NovelAI: the NAI model. |
| Sampler, Schedule, Steps, CFG, Size, Seed | Standard txt2img settings. Presets: **Anima** (30 steps, CFG 4, Euler, Simple), **MOSS-Image** (25 steps, CFG 2.5, ER SDE, Simple), **SDXL**, **NovelAI V5**, **NovelAI V4.5**. |
| Always add before the prompt | Quality tags added in front of every prompt. |
| Negative prompt | Sent with every image. |

## Tips

- Keep the instruction short and concrete. Models follow a clear limit ("up to 4 tags in one reply") much better than vague rules. `{max_images}` in the instruction is filled in from the setting.
- The defaults ask for safe images (`safe` in the prefix, `nsfw, explicit, nude` in the negative prompt), because some anime fine-tunes drift toward explicit pictures even for harmless prompts. Change them if you want something else. For models other than Anima, remove `safe` if the model doesn't know rating tags.
- With Anima, booru tags and natural language can be mixed: `1girl, red hair, reading a book by a rainy window, warm lamp light`.
- Want the image to match a character's look every time? Put their fixed appearance tags in the character card and ask the AI, in the instruction, to repeat them.

## License

MIT
