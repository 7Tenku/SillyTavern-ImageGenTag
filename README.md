# Image Gen Tag for SillyTavern

Shows generated images right inside chat messages. Whenever a message contains

```
<image_gen>1girl, silver hair, school uniform, cherry blossoms, smiling</image_gen>
```

the tag is replaced by an image generated with your local **Stable Diffusion WebUI** (reForge, Forge or AUTOMATIC1111). Inside the tag you can write Danbooru tags or a plain description, whichever your model understands. Anima understands both.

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
3. Open the **Image Gen Tag** panel in the Extensions list, check the WebUI URL, and click **Connect**.

## Set up the WebUI

Start the WebUI with the API enabled. In `webui-user.bat`:

```
set COMMANDLINE_ARGS=--api
```

Requests go through SillyTavern's server (its `/api/sd` proxy), so the WebUI needs no CORS settings.

- **WebUI on another computer:** start it with `--api --listen` and set the URL to `http://<that-pc-ip>:7860`.
- **Password-protected WebUI:** enter the login (`user:password`) under **Connection**.

## Settings

| Setting | What it does |
|---|---|
| Generate automatically for new messages | Generates as soon as a reply that contains a tag finishes. When off, you get a Generate button instead. |
| Also handle tags in my own messages | Lets you write `<image_gen>` yourself. |
| Images generated automatically per message | Default 4. Tags beyond the limit get a Generate button. 0 = no limit. |
| Add instructions to the prompt | Injects the editable instruction text at the chosen depth, so the AI writes tags. |
| Checkpoint | Model to use. Empty = whatever the WebUI currently has loaded. |
| Sampler, Schedule, Steps, CFG, Size, Seed | Standard txt2img settings. **Anima defaults** sets 30 steps, CFG 4, Euler, Simple. |
| Always add before the prompt | Quality tags added in front of every prompt. |
| Negative prompt | Sent with every image. |

## Tips

- Keep the instruction short and concrete. Models follow a clear limit ("up to 4 tags in one reply") much better than vague rules. `{max_images}` in the instruction is filled in from the setting.
- The defaults ask for safe images (`safe` in the prefix, `nsfw, explicit, nude` in the negative prompt), because some anime fine-tunes drift toward explicit pictures even for harmless prompts. Change them if you want something else. For models other than Anima, remove `safe` if the model doesn't know rating tags.
- With Anima, booru tags and natural language can be mixed: `1girl, red hair, reading a book by a rainy window, warm lamp light`.
- Want the image to match a character's look every time? Put their fixed appearance tags in the character card and ask the AI, in the instruction, to repeat them.

## License

MIT
