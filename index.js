/**
 * Image Gen Tag: renders <image_gen>prompt</image_gen> in chat messages as images.
 * Sources:
 *  - Stable Diffusion WebUI (reForge / Forge / A1111) through SillyTavern's /api/sd proxy,
 *    so the WebUI needs no CORS settings.
 *  - NovelAI through SillyTavern's /api/novelai proxy, which uses the NovelAI key saved in
 *    SillyTavern's API Connections. The key never reaches this extension.
 */

const MODULE = 'image_gen_tag';
const PROMPT_KEY = 'image_gen_tag_instructions';
const LOG = '[Image Gen Tag]';

const TAG_RE = /<image_gen\s*>([\s\S]*?)<\/image_gen\s*>/gi;
const RUN_RE = /<image_gen\s*>[\s\S]*?<\/image_gen\s*>(?:\s*<image_gen\s*>[\s\S]*?<\/image_gen\s*>)*/gi;
const OPEN_TAG_RE = /<image_gen\s*>(?![\s\S]*<\/image_gen\s*>)[\s\S]*$/i;
const TOKEN_RE = /IGENTOKEN(\d+)N(\d+)X/g;

const DEFAULT_INSTRUCTION = [
    'You can show pictures in your replies. When a scene, an outfit, a place or a moment is worth showing, write <image_gen>...</image_gen> with either comma-separated Danbooru tags',
    '(for example: <image_gen>1girl, silver hair, blue eyes, school uniform, cherry blossoms, smiling, outdoors</image_gen>)',
    'or a short description of what is visible. Describe only what can be seen: characters, appearance, clothing, pose, expression, setting, lighting.',
    'Each tag is one separate picture and must describe it completely on its own. You may use up to {max_images} tags in one reply, for example to show several moments, places or characters, and keep writing the reply normally around them.',
].join(' ');

/** The 1.0.0 default, replaced automatically if the user never edited it. */
const OLD_DEFAULT_INSTRUCTION = [
    'You can show pictures in your replies. When a scene, an outfit, a place or a moment is worth showing, write <image_gen>...</image_gen> with either comma-separated Danbooru tags',
    '(for example: <image_gen>1girl, silver hair, blue eyes, school uniform, cherry blossoms, smiling, outdoors</image_gen>)',
    'or a short description of what is visible. Describe only what can be seen: characters, appearance, clothing, pose, expression, setting, lighting.',
    'Use at most one image per reply, and keep writing the reply normally around it.',
].join(' ');

/** Generation settings are kept per source, so switching sources keeps each one's tuning. */
const PROFILE_KEYS = ['model', 'sampler', 'scheduler', 'width', 'height', 'steps', 'cfg', 'seed', 'prefix', 'negative'];

const PROFILE_DEFAULTS = {
    webui: {
        model: '',
        sampler: 'Euler',
        scheduler: 'Simple',
        width: 1024,
        height: 1024,
        steps: 30,
        cfg: 4,
        seed: -1,
        prefix: 'masterpiece, best quality, safe',
        negative: 'nsfw, explicit, nude, worst quality, low quality, blurry, jpeg artifacts, watermark, signature',
    },
    novelai: {
        model: 'nai-diffusion-4-5-full',
        sampler: 'k_euler_ancestral',
        scheduler: 'karras',
        width: 832,
        height: 1216,
        steps: 28,
        cfg: 5,
        seed: -1,
        prefix: 'very aesthetic, masterpiece, no text',
        negative: 'nsfw, lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page',
    },
};

const defaults = {
    enabled: true,
    auto: true,
    user_messages: true,
    show_caption: false,
    max_images: 4,
    inject: true,
    instruction: DEFAULT_INSTRUCTION,
    inject_depth: 1,
    source: 'webui',
    url: 'http://127.0.0.1:7860',
    auth: '',
    save_in_webui: false,
    nai_anlas_guard: true,
    nai_variety_boost: false,
    nai_decrisper: false,
};

const PRESETS = {
    anima: { source: 'webui', values: { steps: 30, cfg: 4, sampler: 'Euler', scheduler: 'Simple' } },
    moss: { source: 'webui', values: { steps: 25, cfg: 2.5, sampler: 'ER SDE', scheduler: 'Simple' } },
    sdxl: { source: 'webui', values: { steps: 28, cfg: 5.5, sampler: 'Euler a', scheduler: 'Automatic' } },
    nai: { source: 'novelai', values: { ...PROFILE_DEFAULTS.novelai, prefix: undefined, negative: undefined } },
    nai5: { source: 'novelai', values: { model: 'nai-diffusion-5-full', steps: 23, cfg: 5, sampler: 'k_euler_ancestral', scheduler: 'karras', width: 832, height: 1216 } },
};

const NAI_MODELS = [
    { value: 'nai-diffusion-5-full', text: 'NAI Diffusion V5 (Full)' },
    { value: 'nai-diffusion-5-full-medium', text: 'NAI Diffusion V5 (Full, Medium effort)' },
    { value: 'nai-diffusion-5-curated', text: 'NAI Diffusion V5 (Curated)' },
    { value: 'nai-diffusion-4-5-full', text: 'NAI Diffusion Anime V4.5 (Full)' },
    { value: 'nai-diffusion-4-5-curated', text: 'NAI Diffusion Anime V4.5 (Curated)' },
    { value: 'nai-diffusion-4-full', text: 'NAI Diffusion Anime V4 (Full)' },
    { value: 'nai-diffusion-4-curated-preview', text: 'NAI Diffusion Anime V4 (Curated)' },
    { value: 'nai-diffusion-3', text: 'NAI Diffusion Anime V3' },
    { value: 'nai-diffusion-furry-3', text: 'NAI Diffusion Furry V3' },
];
const NAI_SAMPLERS = ['k_euler_ancestral', 'k_euler', 'k_dpmpp_2m', 'k_dpmpp_2m_sde', 'k_dpmpp_sde', 'k_dpmpp_2s_ancestral', 'k_dpm_fast', 'ddim'];
/** V5 Full's Medium effort mode only runs 14 steps of Euler Ancestral and takes no custom negative prompt. */
const isNaiMediumEffort = (model) => /^nai-diffusion-5.*-medium$/.test(String(model));
const NAI_SCHEDULERS = ['karras', 'native', 'exponential', 'polyexponential'];
const NAI_TIERS = { 0: 'Paper', 1: 'Tablet', 2: 'Scroll', 3: 'Opus' };
const NAI_FREE_PIXELS = 1024 * 1024;
const NAI_FREE_STEPS = 28;

/** Messages whose images are queued or being generated: WeakMap<message, Map<key, 'pending'|'failed'>> */
const runtime = new WeakMap();
/** Prompts captured between the two formatter stages of one messageFormatting call. */
const stash = new Map();
let stashCounter = 0;
let queue = Promise.resolve();

const ctx = () => SillyTavern.getContext();
const settings = () => ctx().extensionSettings[MODULE];
const profile = () => settings().profiles[settings().source];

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

/**
 * Gives every tag a key. A repeated prompt gets "prompt #2", "#3"… so identical
 * tags in one message still become separate images.
 */
function makeKeyer() {
    const counts = new Map();
    return (prompt) => {
        const n = (counts.get(prompt) ?? 0) + 1;
        counts.set(prompt, n);
        return n > 1 ? `${prompt} #${n}` : prompt;
    };
}

/** @returns {{key: string, prompt: string}[]} the tags of a message, in order */
function getPromptsFromText(text) {
    const items = [];
    const keyOf = makeKeyer();
    for (const match of String(text ?? '').matchAll(TAG_RE)) {
        const prompt = normalizePrompt(match[1]);
        if (prompt) items.push({ key: keyOf(prompt), prompt });
    }
    return items;
}

function autoLimit() {
    const max = Number(settings().max_images);
    return max > 0 ? max : Infinity;
}

function getStatus(message, key) {
    return runtime.get(message)?.get(key);
}

function setStatus(message, key, status) {
    if (!runtime.has(message)) runtime.set(message, new Map());
    const map = runtime.get(message);
    if (status) map.set(key, status); else map.delete(key);
}

function getResult(message, key) {
    return message?.extra?.image_gen?.[key];
}

function canHandle(message) {
    if (!message || message.is_system) return false;
    if (message.is_user && !settings().user_messages) return false;
    return true;
}

// ---------------------------------------------------------------------------
// Rendering (message formatter hooks)
// ---------------------------------------------------------------------------

function renderBlock(message, messageId, { key, prompt }, index) {
    const s = settings();
    const safePrompt = escapeHtml(prompt);
    const caption = s.show_caption ? `<span class="igen-caption">${safePrompt}</span>` : '';
    const result = message ? getResult(message, key) : null;
    const status = message ? getStatus(message, key) : null;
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
    const keyOf = makeKeyer();
    // Tags separated only by whitespace form one run and are shown together as a grid.
    let out = mes.replace(RUN_RE, (run) => {
        const parts = [];
        for (const match of run.matchAll(TAG_RE)) {
            const prompt = normalizePrompt(match[1]);
            if (prompt) parts.push(renderBlock(message, messageId, { key: keyOf(prompt), prompt }, index++));
        }
        if (!parts.length) return '';
        blocks.push(parts.length > 1 ? `<span class="igen-gallery">${parts.join('')}</span>` : parts[0]);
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

function joinPrompt(prefix, prompt) {
    const p = String(prefix ?? '').trim().replace(/,\s*$/, '');
    return p ? `${p}, ${prompt}` : prompt;
}

// --- Stable Diffusion WebUI ---

function webuiConnection() {
    const s = settings();
    return { url: s.url, auth: s.auth };
}

async function sdPost(path, body) {
    const response = await fetch(`/api/sd/${path}`, {
        method: 'POST',
        headers: ctx().getRequestHeaders(),
        body: JSON.stringify({ ...webuiConnection(), ...body }),
    });
    if (!response.ok) {
        throw new Error(`${path} returned ${response.status} ${response.statusText}`);
    }
    return response.json();
}

async function generateWebui(prompt) {
    const s = settings();
    const p = s.profiles.webui;
    const body = {
        prompt: joinPrompt(p.prefix, prompt),
        negative_prompt: p.negative,
        steps: Number(p.steps),
        cfg_scale: Number(p.cfg),
        width: Number(p.width),
        height: Number(p.height),
        seed: Number(p.seed),
        sampler_name: p.sampler,
        scheduler: p.scheduler,
        batch_size: 1,
        n_iter: 1,
        send_images: true,
        save_images: !!s.save_in_webui,
        override_settings: p.model ? { sd_model_checkpoint: p.model } : {},
        override_settings_restore_afterwards: false,
    };
    const data = await sdPost('generate', body);
    const image = data?.images?.[0];
    if (!image) throw new Error('The WebUI returned no image');
    let seed = null;
    try { seed = JSON.parse(data.info)?.seed ?? null; } catch { /* ignore */ }
    return { image, seed };
}

// --- NovelAI ---

const roundTo64 = (n) => Math.max(64, Math.round(n / 64) * 64);

/** NovelAI wants sides in multiples of 64; the Anlas guard keeps to what Opus generates for free. */
function novelaiSize(p, guard) {
    let width = roundTo64(Number(p.width));
    let height = roundTo64(Number(p.height));
    let steps = Math.min(Math.max(1, Number(p.steps)), 50);
    if (guard) {
        steps = Math.min(steps, NAI_FREE_STEPS);
        if (width * height > NAI_FREE_PIXELS) {
            const ratio = Math.sqrt(NAI_FREE_PIXELS / (width * height));
            width = Math.floor(width * ratio / 64) * 64;
            height = Math.floor(height * ratio / 64) * 64;
        }
    }
    return { width, height, steps };
}

async function generateNovelai(prompt) {
    const s = settings();
    const p = s.profiles.novelai;
    const size = novelaiSize(p, s.nai_anlas_guard);
    const { width, height } = size;
    const medium = isNaiMediumEffort(p.model);
    const steps = medium ? 14 : size.steps;
    // Pick the seed here (instead of letting the server do it) so it can be recorded.
    const seed = Number(p.seed) >= 0 ? Number(p.seed) : Math.floor(Math.random() * 4294967295);
    const response = await fetch('/api/novelai/generate-image', {
        method: 'POST',
        headers: ctx().getRequestHeaders(),
        body: JSON.stringify({
            prompt: joinPrompt(p.prefix, prompt),
            negative_prompt: medium ? '' : p.negative,
            model: p.model,
            sampler: medium ? 'k_euler_ancestral' : p.sampler,
            scheduler: p.scheduler,
            steps,
            scale: Number(p.cfg),
            width,
            height,
            seed,
            variety_boost: !!s.nai_variety_boost,
            decrisper: !!s.nai_decrisper,
            upscale_ratio: 1,
        }),
    });
    if (response.status === 400) {
        throw new Error('No NovelAI key: in SillyTavern open API Connections, choose NovelAI, paste your key and connect.');
    }
    if (!response.ok) {
        const v5 = String(p.model).startsWith('nai-diffusion-5')
            ? ' V5 also stops being free once the Opus usage bar for V5 is empty; V4.5 stays unlimited.'
            : '';
        throw new Error(`NovelAI refused the request (${response.status}). Check your subscription and Anlas; the SillyTavern server console has the details.${v5}`);
    }
    const image = (await response.text()).trim();
    if (!image) throw new Error('NovelAI returned no image');
    return { image, seed };
}

async function novelaiStatus() {
    const response = await fetch('/api/novelai/status', {
        method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({}),
    });
    if (response.status === 400) throw new Error('no NovelAI key saved in API Connections → NovelAI');
    if (!response.ok) throw new Error(`status check failed (${response.status})`);
    const data = await response.json();
    if (data?.error) throw new Error('NovelAI rejected the saved key');
    return data;
}

function generateImage(prompt) {
    return settings().source === 'novelai' ? generateNovelai(prompt) : generateWebui(prompt);
}

// --- Saving and queueing ---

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

/** One generation at a time: the WebUI works through one job at a time, and NovelAI allows one at a time per account. */
function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.catch(() => { });
    return run;
}

async function generateFor(messageId, { key, prompt }, { force = false } = {}) {
    const chat = ctx().chat;
    const message = chat[messageId];
    if (!message || !canHandle(message)) return;
    if (getStatus(message, key) === 'pending') return;
    if (!force && (getResult(message, key) || getStatus(message, key))) return;

    setStatus(message, key, 'pending');
    rerender(messageId);

    await enqueue(async () => {
        try {
            const source = settings().source;
            const { image, seed } = await generateImage(prompt);
            const url = await saveImage(image, prompt);
            message.extra ??= {};
            message.extra.image_gen ??= {};
            message.extra.image_gen[key] = { url, seed, source };
            setStatus(message, key, null);
            await ctx().saveChat();
        } catch (error) {
            console.error(LOG, error);
            setStatus(message, key, 'failed');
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
    // Beyond the per-message limit, tags show a Generate button instead.
    for (const item of getPromptsFromText(message.mes).slice(0, autoLimit())) {
        generateFor(id, item);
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
    const item = getPromptsFromText(message.mes)[index];
    if (item) generateFor(messageId, item, { force: true });
}

// ---------------------------------------------------------------------------
// Prompt injection
// ---------------------------------------------------------------------------

function updateInjection() {
    const s = settings();
    const max = Number(s.max_images) > 0 ? String(s.max_images) : 'several';
    const value = s.enabled && s.inject ? String(s.instruction).replaceAll('{max_images}', max) : '';
    // position 1 = in-chat at depth, role 0 = system
    ctx().setExtensionPrompt(PROMPT_KEY, value, 1, Number(s.inject_depth) || 0, false, 0);
}

// ---------------------------------------------------------------------------
// Settings UI
// ---------------------------------------------------------------------------

/** id → [key, type, scope]; scope 'profile' means the active source's generation settings. */
const FIELDS = {
    igen_enabled: ['enabled', 'bool'],
    igen_auto: ['auto', 'bool'],
    igen_user_messages: ['user_messages', 'bool'],
    igen_show_caption: ['show_caption', 'bool'],
    igen_max_images: ['max_images', 'number'],
    igen_inject: ['inject', 'bool'],
    igen_instruction: ['instruction', 'text'],
    igen_inject_depth: ['inject_depth', 'number'],
    igen_source: ['source', 'text'],
    igen_url: ['url', 'text'],
    igen_auth: ['auth', 'text'],
    igen_save_in_webui: ['save_in_webui', 'bool'],
    igen_nai_anlas_guard: ['nai_anlas_guard', 'bool'],
    igen_nai_variety_boost: ['nai_variety_boost', 'bool'],
    igen_nai_decrisper: ['nai_decrisper', 'bool'],
    igen_model: ['model', 'text', 'profile'],
    igen_sampler: ['sampler', 'text', 'profile'],
    igen_scheduler: ['scheduler', 'text', 'profile'],
    igen_width: ['width', 'number', 'profile'],
    igen_height: ['height', 'number', 'profile'],
    igen_steps: ['steps', 'number', 'profile'],
    igen_cfg: ['cfg', 'number', 'profile'],
    igen_seed: ['seed', 'number', 'profile'],
    igen_prefix: ['prefix', 'text', 'profile'],
    igen_negative: ['negative', 'text', 'profile'],
};

const fieldTarget = (scope) => (scope === 'profile' ? profile() : settings());

/** @param {(string|{value: string, text: string})[]} values */
function setSelectOptions(select, values, current, emptyLabel) {
    const list = values.map(v => (typeof v === 'string' ? { value: v, text: v } : v));
    if (current && !list.some(o => o.value === current)) list.unshift({ value: current, text: current });
    select.innerHTML = '';
    if (emptyLabel !== undefined) select.append(new Option(emptyLabel, ''));
    for (const { value, text } of list) select.append(new Option(text, value));
    select.value = current ?? '';
}

const WEBUI_MODEL_EMPTY = '(whatever the WebUI has loaded)';

/** Fills the source-dependent lists: fixed ones for NovelAI, the last known ones for the WebUI. */
function fillSourceLists() {
    const p = profile();
    const isNai = settings().source === 'novelai';
    const model = document.getElementById('igen_model');
    const sampler = document.getElementById('igen_sampler');
    const scheduler = document.getElementById('igen_scheduler');
    if (isNai) {
        setSelectOptions(model, NAI_MODELS, p.model);
        setSelectOptions(sampler, NAI_SAMPLERS, p.sampler);
        setSelectOptions(scheduler, NAI_SCHEDULERS, p.scheduler);
    } else {
        const lists = webuiLists;
        setSelectOptions(model, lists.models, p.model, WEBUI_MODEL_EMPTY);
        setSelectOptions(sampler, lists.samplers, p.sampler);
        setSelectOptions(scheduler, lists.schedulers, p.scheduler);
    }
}

/** Lists fetched from the WebUI on Connect, kept while switching sources. */
const webuiLists = { models: [], samplers: [], schedulers: [] };

function updateSourceVisibility() {
    const isNai = settings().source === 'novelai';
    const show = (id, on) => { document.getElementById(id).style.display = on ? '' : 'none'; };
    show('igen_webui_box', !isNai);
    show('igen_webui_extra', !isNai);
    show('igen_nai_box', isNai);
    show('igen_nai_extra', isNai);
    document.getElementById('igen_model_label').textContent = isNai ? 'Model' : 'Checkpoint';
    document.getElementById('igen_profile_note').textContent = isNai ? '(NovelAI settings)' : '(WebUI settings)';
    for (const id of ['igen_width', 'igen_height']) document.getElementById(id).step = isNai ? '64' : '16';
}

function updateNaiNote() {
    const el = document.getElementById('igen_nai_model_note');
    const model = settings().profiles.novelai.model;
    let note = '';
    if (String(model).startsWith('nai-diffusion-5')) {
        note = 'V5: on Opus, free images (up to 28 steps and 1 megapixel) come from a usage bar that refills over time, about 7,000 a month. When it is empty, V5 costs Anlas. V4.5 stays unlimited.';
        if (isNaiMediumEffort(model)) note += ' Medium effort always runs 14 steps of Euler Ancestral and ignores the negative prompt.';
    }
    el.textContent = note;
}

function fillUi() {
    const s = settings();
    updateSourceVisibility();
    fillSourceLists();
    updateNaiNote();
    for (const [id, [key, type, scope]] of Object.entries(FIELDS)) {
        const el = document.getElementById(id);
        if (!el || el.tagName === 'SELECT' && ['igen_model', 'igen_sampler', 'igen_scheduler'].includes(id)) continue;
        const target = fieldTarget(scope);
        if (type === 'bool') el.checked = !!target[key];
        else el.value = target[key];
    }
    document.getElementById('igen_source').value = s.source;
}

function bindUi() {
    for (const [id, [key, type, scope]] of Object.entries(FIELDS)) {
        const el = document.getElementById(id);
        if (!el) continue;
        el.addEventListener(type === 'bool' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
            const target = fieldTarget(scope);
            target[key] = type === 'bool' ? el.checked : type === 'number' ? Number(el.value) : el.value;
            ctx().saveSettingsDebounced();
            if (key === 'source') {
                fillUi();
                setStatusText('Not connected.');
                document.getElementById('igen_test_out').innerHTML = '';
            }
            if (key === 'model') updateNaiNote();
            if (['enabled', 'inject', 'instruction', 'inject_depth', 'max_images'].includes(key)) updateInjection();
            if (['enabled', 'show_caption', 'user_messages'].includes(key)) refreshVisibleMessages();
        });
    }
    document.getElementById('igen_connect').addEventListener('click', connect);
    document.getElementById('igen_test').addEventListener('click', testImage);
    for (const [name, preset] of Object.entries(PRESETS)) {
        document.getElementById(`igen_preset_${name}`).addEventListener('click', () => {
            const target = settings().profiles[preset.source];
            for (const [k, v] of Object.entries(preset.values)) if (v !== undefined) target[k] = v;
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

async function connectWebui() {
    const ping = await fetch('/api/sd/ping', {
        method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify(webuiConnection()),
    });
    if (!ping.ok) throw new Error(`could not reach ${settings().url} (start the WebUI with --api)`);
    const [models, samplers, schedulers] = await Promise.all([
        sdPost('models', {}).catch(() => []),
        sdPost('samplers', {}).catch(() => []),
        sdPost('schedulers', {}).catch(() => []),
    ]);
    webuiLists.models = models.map(m => m.value ?? m);
    webuiLists.samplers = samplers;
    webuiLists.schedulers = schedulers;
    fillSourceLists();
    return `Connected: ${models.length} checkpoints, ${samplers.length} samplers.`;
}

async function connectNovelai() {
    const data = await novelaiStatus();
    const tier = NAI_TIERS[data?.tier] ?? `tier ${data?.tier ?? '?'}`;
    const steps = data?.trainingStepsLeft ?? {};
    const anlas = (Number(steps.fixedTrainingStepsLeft) || 0) + (Number(steps.purchasedTrainingSteps) || 0);
    const active = data?.active === false ? ', subscription inactive' : '';
    const freeNote = data?.tier === 3 && settings().nai_anlas_guard ? ' Anlas guard on: images are free on Opus.' : '';
    return `Connected to NovelAI: ${tier}${active}, ${anlas} Anlas.${freeNote}`;
}

async function connect() {
    setStatusText('Connecting…');
    try {
        setStatusText(settings().source === 'novelai' ? await connectNovelai() : await connectWebui());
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

/** Fills in defaults and moves 1.0/1.1 settings (one flat set of generation fields) into the WebUI profile. */
function loadSettings(saved) {
    const s = Object.assign({}, defaults, saved);
    if (s.instruction === OLD_DEFAULT_INSTRUCTION) s.instruction = DEFAULT_INSTRUCTION;
    const legacy = {};
    for (const key of PROFILE_KEYS) {
        if (key in s) {
            legacy[key] = s[key];
            delete s[key];
        }
    }
    const profiles = s.profiles ?? {};
    s.profiles = {
        webui: Object.assign({}, PROFILE_DEFAULTS.webui, profiles.webui ?? legacy),
        novelai: Object.assign({}, PROFILE_DEFAULTS.novelai, profiles.novelai),
    };
    if (!(s.source in s.profiles)) s.source = 'webui';
    return s;
}

async function init() {
    const context = ctx();
    context.extensionSettings[MODULE] = loadSettings(context.extensionSettings[MODULE]);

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
