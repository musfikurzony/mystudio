// AI command box: turn a plain Bengali/English instruction into editor actions.
// 1) Claude (when this page runs inside Claude and the viewer allows it) reads the request and
//    calls the editor's tools. 2) Everywhere else a built-in reader understands common commands.
const toAscii = s => s.replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const NUM = '(\\d+(?:\\.\\d+)?)';
const SEC = '\\s*(?:সেকেন্ড|সেকেন্ডের|সেকেন্ডে|সে\\.?|sec\\w*|s\\b)?';
const has = (s, ...w) => w.some(x => s.includes(x));

export const TOOLS = [
  { name: 'cut', description: 'Remove the part of the video between start and end (seconds) and close the gap. To remove the first N seconds use start=0,end=N; the last N seconds: start=duration-N.', inputSchema: { type: 'object', properties: { start: { type: 'number' }, end: { type: 'number' } }, required: ['start', 'end'] } },
  { name: 'keep', description: 'Keep only the part between start and end (seconds); everything else is removed.', inputSchema: { type: 'object', properties: { start: { type: 'number' }, end: { type: 'number' } }, required: ['start', 'end'] } },
  { name: 'speed', description: 'Change playback speed of the video/audio clips (0.25 to 4). Changes the pitch of the sound too.', inputSchema: { type: 'object', properties: { factor: { type: 'number' } }, required: ['factor'] } },
  { name: 'aspect', description: 'Change the frame shape: "9:16" (Shorts/Reels), "16:9" (YouTube), "1:1" (square), "4:5" (Facebook post).', inputSchema: { type: 'object', properties: { ratio: { type: 'string', enum: ['9:16', '16:9', '1:1', '4:5'] } }, required: ['ratio'] } },
  { name: 'title', description: 'Add on-screen text. position: top, middle or bottom. start/duration in seconds (default start 0, duration 5).', inputSchema: { type: 'object', properties: { text: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' }, position: { type: 'string', enum: ['top', 'middle', 'bottom'] } }, required: ['text'] } },
  { name: 'sound', description: 'Apply a sound preset to the voice: natural, studio, masjid (mosque reverb), bold (strong makhraj), haram (big dome), system (sound-system echo), podcast (clear speech, no reverb), off.', inputSchema: { type: 'object', properties: { preset: { type: 'string', enum: ['natural', 'studio', 'masjid', 'bold', 'haram', 'system', 'podcast', 'off'] } }, required: ['preset'] } },
  { name: 'look', description: 'Colour look for the video: none, vivid, warm, cool, cinema, fade, night, bw, vintage. Optional fine adjustments from -50 to 50: brightness, contrast, saturation, warmth.', inputSchema: { type: 'object', properties: { name: { type: 'string', enum: ['none', 'vivid', 'warm', 'cool', 'cinema', 'fade', 'night', 'bw', 'vintage'] }, brightness: { type: 'number' }, contrast: { type: 'number' }, saturation: { type: 'number' }, warmth: { type: 'number' } } } },
  { name: 'denoise', description: 'Remove background noise with the AI noise remover. amount 0-100 (default 80).', inputSchema: { type: 'object', properties: { amount: { type: 'number' } } } },
  { name: 'pauses', description: 'Shorten silent pauses longer than min_gap seconds down to keep seconds.', inputSchema: { type: 'object', properties: { min_gap: { type: 'number' }, keep: { type: 'number' } } } },
  { name: 'transition', description: 'Put a transition at every cut between video clips. type: fade, black, white, blur, zoom, zoomOut, circle, spin, wipeL, wipeR, wipeU, wipeD, slideL, slideR, slideU, slideD. seconds default 0.8.', inputSchema: { type: 'object', properties: { type: { type: 'string' }, seconds: { type: 'number' } }, required: ['type'] } },
  { name: 'volume', description: 'Set the loudness of all sound clips in percent (100 = unchanged, max 200).', inputSchema: { type: 'object', properties: { percent: { type: 'number' } }, required: ['percent'] } },
  { name: 'fade', description: 'Fade the whole video in at the start and out at the end, in seconds.', inputSchema: { type: 'object', properties: { in: { type: 'number' }, out: { type: 'number' } } } },
  { name: 'ayat', description: 'Add Quran ayah subtitles (Arabic + Bengali meaning) timed to the recitation. sura 1-114, from/to ayah numbers, taawwudh/basmala true if recited at the start.', inputSchema: { type: 'object', properties: { sura: { type: 'number' }, from: { type: 'number' }, to: { type: 'number' }, taawwudh: { type: 'boolean' }, basmala: { type: 'boolean' } }, required: ['sura'] } },
  { name: 'mute_video', description: 'Silence the sound that is inside the video clips (keep separate audio tracks).', inputSchema: { type: 'object', properties: {} } },
  { name: 'undo', description: 'Undo the last change.', inputSchema: { type: 'object', properties: {} } },
];

// --- built-in reader ---
export const SURA_BN = 'ফাতিহা|বাকারা|আলে ইমরান|নিসা|মায়িদা,মায়েদা|আনআম|আরাফ|আনফাল|তাওবা|ইউনুস|হুদ|ইউসুফ|রাদ|ইবরাহিম,ইব্রাহিম|হিজর|নাহল|ইসরা,বনী ইসরাঈল|কাহফ|মারইয়াম,মরিয়ম|ত্বহা,তাহা|আম্বিয়া|হজ্জ,হজ|মুমিনূন,মুমিনুন,মু’মিনূন|নূর|ফুরকান|শুআরা|নামল|কাসাস|আনকাবুত|রুম|লুকমান|সাজদা|আহযাব|সাবা|ফাতির|ইয়াসিন,ইয়াসীন|সাফফাত|সোয়াদ,সাদ|যুমার|গাফির,মুমিন|ফুসসিলাত|শূরা|যুখরুফ|দুখান|জাসিয়া|আহকাফ|মুহাম্মাদ|ফাতহ|হুজুরাত|কাফ|যারিয়াত|তূর|নাজম|কামার|রহমান,রাহমান|ওয়াকিয়া,ওয়াকিয়াহ|হাদিদ|মুজাদালা|হাশর|মুমতাহিনা|সাফ|জুমুআ,জুমা|মুনাফিকুন|তাগাবুন|তালাক|তাহরিম|মুলক|কলম,কালাম|হাক্কাহ|মাআরিজ|নূহ|জিন|মুযযাম্মিল,মুজাম্মিল|মুদ্দাসসির|কিয়ামাহ,কিয়ামা|দাহর,ইনসান|মুরসালাত|নাবা|নাযিয়াত|আবাসা|তাকভীর|ইনফিতার|মুতাফফিফীন|ইনশিকাক|বুরুজ|তারিক|আলা|গাশিয়া|ফাজর|বালাদ|শামস|লাইল|দুহা,দোহা|ইনশিরাহ,শারহ|তীন|আলাক|কদর,ক্বদর|বাইয়িনাহ|যিলযাল|আদিয়াত|কারিয়া|তাকাসুর|আসর|হুমাযাহ|ফীল|কুরাইশ|মাউন|কাওসার|কাফিরূন,কাফিরুন|নাসর|লাহাব,মাসাদ|ইখলাস|ফালাক|নাস'.split('|').map(x => x.split(','));
const normBn = s => s.replace(/[ূ]/g, 'ু').replace(/[ী]/g, 'ি').replace(/য়/g, 'য').replace(/ঈ/g, 'ই').replace(/ঊ/g, 'উ').replace(/[্'’\s-]/g, '').replace(/^(আল|আন|আত|আর|আদ|আশ|আয|আস|আয)/, '');
const normEn = s => s.toLowerCase().replace(/[^a-z]/g, '').replace(/^(al|an|at|ar|ad|ash|az|as)(?=[a-z]{3})/, '');
export function findSura(s, surahs) {
  const q = normBn(s.replace(/সূরা|সুরা|surah?|sura/g, ' ')), qe = s.toLowerCase().replace(/[^a-z]/g, '');
  let best = 0, len = 0;
  SURA_BN.forEach((ns, i) => { for (const n of ns) { const k = normBn(n); if (k.length >= 2 && q.includes(k) && k.length > len) { best = i + 1; len = k.length; } } });
  (surahs || []).forEach((x, i) => { const k = normEn(x.n); if (k.length >= 3 && qe.includes(k) && k.length > len) { best = i + 1; len = k.length; } });
  return best || null;
}
const SOUND_WORDS = [['podcast', ['পডকাস্ট', 'podcast', 'ভয়েসওভার', 'voice over', 'voiceover']], ['haram', ['গম্বুজ', 'dome', 'হারাম']], ['system', ['সাউন্ড সিস্টেম', 'sound system', 'ইকো', 'echo']], ['bold', ['ভরাট', 'বোল্ড', 'bold', 'মাখরাজ']], ['masjid', ['মসজিদ', 'masjid', 'mosque']], ['studio', ['স্টুডিও', 'studio']], ['natural', ['প্রাকৃতিক', 'natural']]];
const LOOK_WORDS = [['bw', ['সাদাকালো', 'সাদা কালো', 'black and white', 'black & white', 'b&w', 'grayscale']], ['cinema', ['সিনেমা', 'cinema', 'cinematic']], ['warm', ['উষ্ণ', 'সোনালি', 'warm', 'golden']], ['cool', ['শীতল', 'নীলাভ', 'cool', 'blue']], ['vintage', ['পুরনো', 'পুরোনো', 'vintage', 'retro']], ['night', ['রাতের', 'night']], ['fade', ['ফিকে', 'faded']], ['vivid', ['রঙিন', 'vivid', 'colorful', 'colourful']]];
const TR_WORDS = [['slideL', ['স্লাইড', 'slide']], ['zoom', ['জুম', 'zoom']], ['blur', ['ঝাপসা', 'blur']], ['circle', ['বৃত্ত', 'গোল', 'circle']], ['black', ['কালো', 'black']], ['white', ['সাদা', 'white']], ['spin', ['ঘুর', 'spin']], ['wipeL', ['মুছে', 'wipe']], ['fade', ['ফেড', 'fade', 'মিলিয়ে']]];
const CUT = ['কাট', 'কাটো', 'কেটে', 'বাদ', 'মুছ', 'ফেল', 'সরা', 'cut', 'remove', 'trim', 'delete', 'drop'];

export function parseLocal(text, ctx) {
  const out = [], parts = toAscii(text).toLowerCase().split(/\s*(?:[,;।\n]|\bthen\b|\band\b|এবং|তারপর|তারপরে)\s*/).filter(Boolean);
  for (const s of parts) {
    let m;
    const isCut = has(s, ...CUT), isKeep = has(s, 'রাখ', 'keep', 'only', 'শুধু');
    if (has(s, 'undo', 'আগের মতো', 'আগের মত', 'ফিরিয়ে')) { out.push(['undo', {}]); continue; }
    if ((m = s.match(new RegExp(NUM + SEC + '\\s*(?:থেকে|from|-|–|to)\\s*' + NUM + SEC))) && (isCut || isKeep)) {
      const a = +m[1], b = +m[2]; out.push([isKeep && !isCut ? 'keep' : 'cut', { start: Math.min(a, b), end: Math.max(a, b) }]); continue;
    }
    if ((m = s.match(new RegExp(NUM + SEC))) && isCut && has(s, 'প্রথম', 'শুরু', 'first', 'start', 'beginning', 'আগের')) { out.push(['cut', { start: 0, end: +m[1] }]); continue; }
    if ((m = s.match(new RegExp(NUM + SEC))) && isCut && has(s, 'শেষ', 'last', 'end')) { out.push(['cut', { start: Math.max(0, ctx.duration - +m[1]), end: ctx.duration }]); continue; }
    const q = s.match(/["'“”‘’«](.+?)["'“”‘’»]/) || toAscii(text).match(/["'“”‘’«](.+?)["'“”‘’»]/);
    if (q && has(s, 'শিরোনাম', 'টাইটেল', 'title', 'লেখা', 'লিখ', 'text', 'caption', 'ক্যাপশন')) {
      const st0 = has(s, 'শেষে', 'end') ? Math.max(0, ctx.duration - 5) : 0;
      out.push(['title', { text: q[1], start: st0, duration: 5, position: has(s, 'নিচ', 'bottom') ? 'bottom' : has(s, 'উপর', 'top') ? 'top' : 'middle' }]); continue;
    }
    if (has(s, '9:16', '৯:১৬', 'শর্টস', 'রিলস', 'রিল', 'shorts', 'reels', 'reel', 'tiktok', 'টিকটক', 'vertical', 'খাড়া', 'লম্বালম্বি')) { out.push(['aspect', { ratio: '9:16' }]); continue; }
    if (has(s, '16:9', 'ইউটিউব', 'youtube', 'landscape', 'আড়াআড়ি')) { out.push(['aspect', { ratio: '16:9' }]); continue; }
    if (has(s, '1:1', 'বর্গ', 'square', 'ইনস্টাগ্রাম', 'instagram')) { out.push(['aspect', { ratio: '1:1' }]); continue; }
    if (has(s, '4:5')) { out.push(['aspect', { ratio: '4:5' }]); continue; }
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*(?:x|×|গুণ|গুন)/)) && has(s, 'স্পিড', 'গতি', 'speed', 'দ্রুত', 'ধীর', 'fast', 'slow', 'x', '×', 'গুণ')) { out.push(['speed', { factor: +m[1] }]); continue; }
    if (has(s, 'স্লো মোশন', 'slow motion', 'ধীর', 'slow')) { out.push(['speed', { factor: .5 }]); continue; }
    if (has(s, 'দ্রুত', 'fast', 'speed up')) { out.push(['speed', { factor: 1.5 }]); continue; }
    if (has(s, 'ট্রানজিশন', 'transition')) { let t = 'fade'; for (const [k, w] of TR_WORDS) if (has(s, ...w)) { t = k; break; } const n = s.match(new RegExp(NUM + SEC)); out.push(['transition', { type: t, seconds: n ? +n[1] : .8 }]); continue; }
    if (has(s, 'নয়েজ', 'নয়েজ', 'noise', 'শোঁ শোঁ', 'ফ্যানের', 'hiss')) { out.push(['denoise', { amount: 80 }]); continue; }
    if (has(s, 'বিরতি', 'নিঃশব্দ', 'চুপ', 'pause', 'silence', 'gap')) { out.push(['pauses', { min_gap: 1, keep: .5 }]); continue; }
    if (has(s, 'ফেড ইন', 'fade in', 'ধীরে শুরু', 'ফেড আউট', 'fade out', 'ধীরে শেষ', 'ফেড দাও', 'fade')) { const a = has(s, 'আউট', 'out', 'শেষ') && !has(s, 'ইন', ' in', 'শুরু') ? 0 : 1.5, b = has(s, 'ইন', ' in', 'শুরু') && !has(s, 'আউট', 'out', 'শেষ') ? 0 : 1.5; out.push(['fade', { in: a, out: b }]); continue; }
    if (has(s, 'মিউট', 'mute', 'শব্দ বন্ধ', 'আওয়াজ বন্ধ')) { out.push(['mute_video', {}]); continue; }
    if (has(s, 'ভলিউম', 'volume', 'শব্দ', 'আওয়াজ', 'loud')) {
      const n = s.match(/(\d+)\s*%/); const up = has(s, 'বাড়া', 'বাড়', 'জোরে', 'louder', 'increase', 'up'), dn = has(s, 'কমা', 'আস্তে', 'quieter', 'lower', 'down', 'decrease');
      if (n || up || dn) { out.push(['volume', { percent: n ? +n[1] : up ? 140 : 70 }]); continue; }
    }
    let snd = null; for (const [k, w] of SOUND_WORDS) if (has(s, ...w)) { snd = k; break; }
    if (snd) { out.push(['sound', { preset: snd }]); continue; }
    let lk = null; for (const [k, w] of LOOK_WORDS) if (has(s, ...w)) { lk = k; break; }
    if (lk) { out.push(['look', { name: lk }]); continue; }
    if (has(s, 'উজ্জ্বল', 'brighter', 'bright')) { out.push(['look', { brightness: 15 }]); continue; }
    if (has(s, 'অন্ধকার', 'darker', 'dark')) { out.push(['look', { brightness: -15 }]); continue; }
    if (has(s, 'আয়াত', 'আয়াত', 'সূরা', 'সুরা', 'ayah', 'ayat', 'surah', 'sura', 'subtitle', 'সাবটাইটেল')) {
      const nums = (s.match(/\d+/g) || []).map(Number); let sura = null;
      if ((m = s.match(/(?:সূরা|সুরা|surah?|sura)\s*(\d+)/))) sura = +m[1]; else sura = findSura(s, ctx.surahs);
      const rest = nums.filter(n => n !== sura);
      out.push(['ayat', { sura: sura || ctx.lastSura || 0, from: rest[0] || 1, to: rest[1] || rest[0] || 999, taawwudh: has(s, 'আউযু', 'আঊযু', 'taawwudh', 'audhu'), basmala: !has(s, 'বিসমিল্লাহ ছাড়া', 'without bismillah') }]); continue;
    }
  }
  return out;
}

// --- Claude ---
export async function askClaude(sample, text, ctx, run, onText) {
  const tools = TOOLS.map(t => ({ ...t, execute: async inp => { const r = await run(t.name, inp); return r || 'done'; } }));
  const sys = `You edit a video in a browser editor for a Quran reciter. The user writes in Bengali or English.
Project now: duration ${ctx.duration.toFixed(1)} s, frame ${ctx.w}x${ctx.h}, ${ctx.clips} clips, playhead at ${ctx.t.toFixed(1)} s.${ctx.selected ? ' Selected clip: ' + ctx.selected + '.' : ''}
Do what the user asks by calling the tools (several if needed, in order). Times are seconds on the timeline. If something cannot be done with the tools, say so.
Never change the recitation's pitch to imitate another reciter. Finish with one or two short sentences in Bengali (Bengali digits) saying what you changed.`;
  const r = await sample([{ role: 'user', content: sys + '\n\nUser request: ' + text }], { tools, modelTier: 'default', cache: false, onText: e => onText && onText(e.text) });
  return r.text;
}
