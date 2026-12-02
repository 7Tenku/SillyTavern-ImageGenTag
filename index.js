/**
 * Image Gen Tag: renders <image_gen>prompt</image_gen> in chat messages as images
 * generated through Stable Diffusion WebUI (reForge / Forge / A1111), via
 * SillyTavern's own /api/sd proxy, so the WebUI needs no CORS settings.
 */

const MODULE = 'image_gen_tag';
const PROMPT_KEY = 'image_gen_tag_instructions';
const LOG = '[Image Gen Tag]';

const TAG_RE = /<image_gen\s*>([\s\S]*?)<\/image_gen\s*>/gi;
const OPEN_TAG_RE = /<image_gen\s*>(?![\s\S]*<\/image_gen\s*>)[\s\S]*$/i;
const TOKEN_RE = /IGENTOKEN(\d+)N(\d+)X/g;

const DEFAULT_INSTRUCTION = [
    'You can show pictures in your replies. When a scene, an outfit, a place or a moment is worth showing, write <image_gen>...</image_gen> with either comma-separated Danbooru tags',
    '(for example: <image_gen>1girl, silver hair, blue eyes, school uniform, cherry blossoms, smiling, outdoors</image_gen>)',
    'or a short description of what is visible. Describe only what can be seen: characters, appearance, clothing, pose, expression, setting, lighting.',
    'Use at most one image per reply, and keep writing the reply normally around it.',
].join(' ');

const defaults = {
    enabled: true,
    auto: true,
    user_messages: true,
    show_caption: false,
    inject: true,
    instruction: DEFAULT_INSTRUCTION,
    inject_depth: 1,
    url: 'http://127.0.0.1:7860',
    auth: '',
    model: '',
    sampler: 'Euler',
    scheduler: 'Simple',
    width: 1024,
    height: 1024,
    steps: 30,
    cfg: 4,
    seed: -1,
    prefix: 'masterpiece, best quality',
    negative: 'worst quality, low quality, blurry, jpeg artifacts, watermark, signature',
    save_in_webui: false,
};

const PRESETS = {
    anima: { steps: 30, cfg: 4, sampler: 'Euler', scheduler: 'Simple' },
    sdxl: { steps: 28, cfg: 5.5, sampler: 'Euler a', scheduler: 'Automatic' },
};

/** Messages whose images are queued or being generated: WeakMap<message, Map<prompt, 'pending'|'failed'>> */
const runtime = new WeakMap();
/** Prompts captured between the two formatter stages of one messageFormatting call. */
const stash = new Map();
let stashCounter = 0;
let queue = Promise.resolve();

const ctx = () => SillyTavern.getContext();
const settings = () => ctx().extensionSettings[MODULE];

function escapeHtml(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function normalizePrompt(text) {
    return String(text).replace(/\s+/g, ' ').trim();
}

function getPromptsFromText(text) {
    const prompts = [];
    for (const match of String(text ?? '').matchAll(TAG_RE)) {
        const prompt = normalizePrompt(match[1]);
        if (prompt) prompts.push(prompt);
    }
    return prompts;
}

function getStatus(message, prompt) {
    return runtime.get(message)?.get(prompt);
}

function setStatus(message, prompt, status) {
    if (!runtime.has(message)) runtime.set(message, new Map());
    const map = runtime.get(message);
    if (status) map.set(prompt, status); else map.delete(prompt);
}

function getResult(message, prompt) {
    return message?.extra?.image_gen?.[prompt];
}

function canHandle(message) {
    if (!message || message.is_system) return false;
    if (message.is_user && !settings().user_messages) return false;
    return true;
}

// ---------------------------------------------------------------------------
// Rendering (message formatter hooks)
// ---------------------------------------------------------------------------

function renderBlock(message, messageId, prompt, index) {
    const s = settings();
    const safePrompt = escapeHtml(prompt);
    const caption = s.show_caption ? `<span class="igen-caption">${safePrompt}</span>` : '';
    const result = message ? getResult(message, prompt) : null;
    const status = message ? getStatus(message, prompt) : null;
    const data = `data-mesid="${messageId}" data-idx="${index}"`;

    if (result?.url) {
        const url = escapeHtml(result.url);
        const busy = status === 'pending';
        const bar = busy
            ? '<span class="igen-bar igen-bar-busy"><span class="igen-btn"><i class="fa-solid fa-spinner fa-spin"></i> Generating…</span></span>'
            : `<span class="igen-bar"><button class="igen-btn igen-regen" ${data} title="Generate a new version"><i class="fa-solid fa-rotate"></i></button></span>`;
        return `<span class="igen-wrap${busy ? ' igen-busy' : ''}"><a class="igen-link" href="${url}" target="_blank"><img class="igen-img" src="${url}" alt="${safePrompt}" title="${safePrompt}"></a>`
            + `${bar}${caption}</span>`;
    }
    if (status === 'pending' || messageId < 0) {
        return `<span class="igen-wrap igen-placeholder"><i class="fa-solid fa-spinner fa-spin"></i> <span class="igen-label">Generating image…</span>${caption}</span>`;
    }
    if (status === 'failed') {
        return `<span class="igen-wrap igen-placeholder igen-failed"><i class="fa-solid fa-triangle-exclamation"></i> <span class="igen-label">Image generation failed</span>`
            + `<button class="igen-btn igen-regen" ${data} title="Try again"><i class="fa-solid fa-rotate"></i> Retry</button>${caption}</span>`;
    }
    return `<span class="igen-wrap igen-placeholder"><i class="fa-solid fa-image"></i> <span class="igen-label">${safePrompt}</span>`
        + `<button class="igen-btn igen-regen" ${data} title="Generate this image"><i class="fa-solid fa-paintbrush"></i> Generate</button></span>`;
}

function beforeRegexHook(mes, info) {
    if (!settings()?.enabled || info.isReasoning || typeof mes !== 'string' || !/<image_gen/i.test(mes)) return mes;

    const messageId = Number(info.messageId);
    const message = messageId >= 0 ? ctx().chat[messageId] : null;
    if (message && !canHandle(message)) return mes;

    const id = ++stashCounter;
    const blocks = [];
    let index = 0;
    let out = mes.replace(TAG_RE, (_match, inner) => {
        const prompt = normalizePrompt(inner);
        if (!prompt) return '';
        blocks.push(renderBlock(message, messageId, prompt, index++));
        return `IGENTOKEN${id}N${blocks.length - 1}X`;
    });
    // A tag that is still being streamed in: show a placeholder instead of the half-written prompt.
    out = out.replace(OPEN_TAG_RE, () => {
        blocks.push('<span class="igen-wrap igen-placeholder"><i class="fa-solid fa-pen-nib"></i> <span class="igen-label">Image prompt incoming…</span></span>');
        return `IGENTOKEN${id}N${blocks.length - 1}X`;
    });
    if (blocks.length) stash.set(id, blocks);
    return out;
}

function afterMarkdownHook(mes) {
    if (!stash.size || typeof mes !== 'string') return mes;
    const used = new Set();
    const out = mes.replace(TOKEN_RE, (match, id, n) => {
        const blocks = stash.get(Number(id));
        if (!blocks) return match;
        used.add(Number(id));
        return blocks[Number(n)] ?? '';
    });
    for (const id of used) stash.delete(id);
    // Drop stale entries (e.g. a regex script removed the token).
    if (stash.size > 50) stash.clear();
    return out;
}

function rerender(messageId) {
    const message = ctx().chat[messageId];
    if (message) ctx().updateMessageBlock(messageId, message);
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

function connectionBody() {
    const s = settings();
    return { url: s.url, auth: s.auth };
}

async function sdPost(path, body) {
    const response = await fetch(`/api/sd/${path}`, {
        method: 'POST',
        headers: ctx().getRequestHeaders(),
        body: JSON.stringify({ ...connectionBody(), ...body }),
    });
    if (!response.ok) {
        throw new Error(`${path} returned ${response.status} ${response.statusText}`);
    }
    return response.json();
}

function joinPrompt(prefix, prompt) {
    const p = String(prefix ?? '').trim().replace(/,\s*$/, '');
    return p ? `${p}, ${prompt}` : prompt;
}

async function generateImage(prompt) {
    const s = settings();
    const body = {
        prompt: joinPrompt(s.prefix, prompt),
        negative_prompt: s.negative,
        steps: Number(s.steps),
        cfg_scale: Number(s.cfg),
        width: Number(s.width),
        height: Number(s.height),
        seed: Number(s.seed),
        sampler_name: s.sampler,
        scheduler: s.scheduler,
        batch_size: 1,
        n_iter: 1,
        send_images: true,
        save_images: !!s.save_in_webui,
        override_settings: s.model ? { sd_model_checkpoint: s.model } : {},
        override_settings_restore_afterwards: false,
    };
    const data = await sdPost('generate', body);
    const image = data?.images?.[0];
    if (!image) throw new Error('The WebUI returned no image');
    let seed = null;
    try { seed = JSON.parse(data.info)?.seed ?? null; } catch { /* ignore */ }
    return { image, seed };
}

async function saveImage(base64, prompt) {
    const folder = ctx().name2 || 'image_gen';
    const slug = prompt.replace(/[^a-z0-9]+/gi, '_').slice(0, 40).replace(/^_|_$/g, '') || 'image';
    const response = await fetch('/api/images/upload', {
        method: 'POST',
        headers: ctx().getRequestHeaders(),
        body: JSON.stringify({ image: base64, format: 'png', ch_name: folder, filename: `igen_${Date.now()}_${slug}` }),
    });
    if (!response.ok) throw new Error(`Saving the image failed (${response.status})`);
    const { path } = await response.json();
    return path;
}

function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.catch(() => { });
    return run;
}

async function generateFor(messageId, prompt, { force = false } = {}) {
    const chat = ctx().chat;
    const message = chat[messageId];
    if (!message || !canHandle(message)) return;
    if (getStatus(message, prompt) === 'pending') return;
    if (!force && (getResult(message, prompt) || getStatus(message, prompt))) return;

    setStatus(message, prompt, 'pending');
    rerender(messageId);

    await enqueue(async () => {
        try {
            const { image, seed } = await generateImage(prompt);
            const url = await saveImage(image, prompt);
            message.extra ??= {};
            message.extra.image_gen ??= {};
            message.extra.image_gen[prompt] = { url, seed };
            setStatus(message, prompt, null);
            await ctx().saveChat();
        } catch (error) {
            console.error(LOG, error);
            setStatus(message, prompt, 'failed');
            toastr.error(String(error.message || error), 'Image Gen Tag');
        }
        // The message may have moved (e.g. deleted messages above it): find it again.
        const id = ctx().chat.indexOf(message);
        if (id >= 0) rerender(id);
    });
}

function processMessage(messageId) {
    const s = settings();
    if (!s.enabled || !s.auto) return;
    const chat = ctx().chat;
    const id = Number(messageId);
    // Only the newest messages generate on their own; older ones show a Generate button.
    if (!(id >= 0) || id < chat.length - 2) return;
    const message = chat[id];
    if (!canHandle(message)) return;
    for (const prompt of new Set(getPromptsFromText(message.mes))) {
        generateFor(id, prompt);
    }
}

function onRegenClick(event) {
    event.preventDefault();
    event.stopPropagation();
    const button = event.currentTarget;
    const messageId = Number(button.dataset.mesid);
    const index = Number(button.dataset.idx);
    const message = ctx().chat[messageId];
    if (!message) return;
    const prompt = getPromptsFromText(message.mes)[index];
    if (prompt) generateFor(messageId, prompt, { force: true });
}

// ---------------------------------------------------------------------------
// Prompt injection
// ---------------------------------------------------------------------------

function updateInjection() {
    const s = settings();
    const value = s.enabled && s.inject ? s.instruction : '';
    // position 1 = in-chat at depth, role 0 = system
    ctx().setExtensionPrompt(PROMPT_KEY, value, 1, Number(s.inject_depth) || 0, false, 0);
}

// ---------------------------------------------------------------------------
// Settings UI
// ---------------------------------------------------------------------------

const FIELDS = {
    igen_enabled: ['enabled', 'bool'],
    igen_auto: ['auto', 'bool'],
    igen_user_messages: ['user_messages', 'bool'],
    igen_show_caption: ['show_caption', 'bool'],
    igen_inject: ['inject', 'bool'],
    igen_instruction: ['instruction', 'text'],
    igen_inject_depth: ['inject_depth', 'number'],
    igen_url: ['url', 'text'],
    igen_auth: ['auth', 'text'],
    igen_model: ['model', 'text'],
    igen_sampler: ['sampler', 'text'],
    igen_scheduler: ['scheduler', 'text'],
    igen_width: ['width', 'number'],
    igen_height: ['height', 'number'],
    igen_steps: ['steps', 'number'],
    igen_cfg: ['cfg', 'number'],
    igen_seed: ['seed', 'number'],
    igen_prefix: ['prefix', 'text'],
    igen_negative: ['negative', 'text'],
    igen_save_in_webui: ['save_in_webui', 'bool'],
};

function setSelectOptions(select, values, current, emptyLabel) {
    const list = [...values];
    if (current && !list.includes(current)) list.unshift(current);
    select.innerHTML = '';
    if (emptyLabel !== undefined) select.append(new Option(emptyLabel, ''));
    for (const value of list) select.append(new Option(value, value));
    select.value = current ?? '';
}

function fillUi() {
    const s = settings();
    for (const [id, [key, type]] of Object.entries(FIELDS)) {
        const el = document.getElementById(id);
        if (!el) continue;
        if (type === 'bool') el.checked = !!s[key];
        else if (el.tagName === 'SELECT') {
            if (![...el.options].some(o => o.value === s[key])) {
                setSelectOptions(el, [], s[key], id === 'igen_model' ? '(whatever the WebUI has loaded)' : undefined);
            }
            el.value = s[key];
        } else el.value = s[key];
    }
}

function bindUi() {
    for (const [id, [key, type]] of Object.entries(FIELDS)) {
        const el = document.getElementById(id);
        if (!el) continue;
        el.addEventListener(type === 'bool' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
            const s = settings();
            s[key] = type === 'bool' ? el.checked : type === 'number' ? Number(el.value) : el.value;
            ctx().saveSettingsDebounced();
            if (['enabled', 'inject', 'instruction', 'inject_depth'].includes(key)) updateInjection();
            if (['enabled', 'show_caption', 'user_messages'].includes(key)) refreshVisibleMessages();
        });
    }
    document.getElementById('igen_connect').addEventListener('click', connect);
    document.getElementById('igen_test').addEventListener('click', testImage);
    for (const [name, preset] of Object.entries(PRESETS)) {
        document.getElementById(`igen_preset_${name}`).addEventListener('click', () => {
            Object.assign(settings(), preset);
            ctx().saveSettingsDebounced();
            fillUi();
        });
    }
}

function setStatusText(text, isError = false) {
    const el = document.getElementById('igen_status');
    el.textContent = text;
    el.classList.toggle('igen-error', isError);
}

async function connect() {
    setStatusText('Connecting…');
    try {
        const ping = await fetch('/api/sd/ping', {
            method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify(connectionBody()),
        });
        if (!ping.ok) throw new Error(`could not reach ${settings().url} (start the WebUI with --api)`);
        const [models, samplers, schedulers] = await Promise.all([
            sdPost('models', {}).catch(() => []),
            sdPost('samplers', {}).catch(() => []),
            sdPost('schedulers', {}).catch(() => []),
        ]);
        const s = settings();
        setSelectOptions(document.getElementById('igen_model'), models.map(m => m.value ?? m), s.model, '(whatever the WebUI has loaded)');
        setSelectOptions(document.getElementById('igen_sampler'), samplers, s.sampler);
        setSelectOptions(document.getElementById('igen_scheduler'), schedulers, s.scheduler);
        setStatusText(`Connected: ${models.length} checkpoints, ${samplers.length} samplers.`);
    } catch (error) {
        console.error(LOG, error);
        setStatusText(`Not connected: ${error.message || error}`, true);
    }
}

async function testImage() {
    const out = document.getElementById('igen_test_out');
    out.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Generating…';
    try {
        const { image } = await enqueue(() => generateImage('1girl, smiling, upper body, simple background'));
        out.innerHTML = '';
        const img = new Image();
        img.className = 'igen-test-img';
        img.src = `data:image/png;base64,${image}`;
        out.append(img);
    } catch (error) {
        out.textContent = `Failed: ${error.message || error}`;
    }
}

function refreshVisibleMessages() {
    const chat = ctx().chat;
    document.querySelectorAll('#chat .mes[mesid]').forEach(el => {
        const id = Number(el.getAttribute('mesid'));
        if (/<image_gen/i.test(chat[id]?.mes ?? '')) rerender(id);
    });
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

async function init() {
    const context = ctx();
    context.extensionSettings[MODULE] = Object.assign({}, defaults, context.extensionSettings[MODULE]);

    const html = await (await fetch(new URL('settings.html', import.meta.url))).text();
    const container = document.getElementById('extensions_settings2') ?? document.getElementById('extensions_settings');
    container.insertAdjacentHTML('beforeend', html);
    fillUi();
    bindUi();

    if (!context.messageFormatter) {
        toastr.error('Image Gen Tag needs SillyTavern 1.19.0 or newer.', 'Image Gen Tag');
        setStatusText('This SillyTavern version is too old (1.19.0+ needed).', true);
        return;
    }
    const { messageFormatter } = context;
    messageFormatter.addHook(beforeRegexHook, { stage: messageFormatter.stage.BEFORE_REGEX });
    messageFormatter.addHook(afterMarkdownHook, { stage: messageFormatter.stage.AFTER_MARKDOWN, order: 0 });

    const { eventSource, eventTypes } = context;
    eventSource.on(eventTypes.CHARACTER_MESSAGE_RENDERED, processMessage);
    eventSource.on(eventTypes.USER_MESSAGE_RENDERED, processMessage);
    eventSource.on(eventTypes.MESSAGE_EDITED, processMessage);
    eventSource.on(eventTypes.MESSAGE_SWIPED, (id) => setTimeout(() => processMessage(id), 0));
    eventSource.on(eventTypes.GENERATION_ENDED, () => processMessage(ctx().chat.length - 1));
    eventSource.on(eventTypes.CHAT_CHANGED, updateInjection);

    $(document).on('click', '#chat .custom-igen-regen', onRegenClick);

    updateInjection();
    refreshVisibleMessages();
    console.log(LOG, 'loaded');
}

jQuery(init);
