// Project templates: one tap sets the project's size, sound, ayah text style and movement.
// style is read again by the automatic ayah subtitles, so ayat added later match the template.
export const TEMPLATES = {
  shorts: { l: 'তেলাওয়াত শর্টস', d: '৯:১৬ · রিলস, শর্টস, টিকটক', w: 1080, h: 1920, fit: 'blur', kf: 'zoomIn', enh: 'masjid', fade: .8,
    style: { ayY: .19, bnY: .82, arColor: '#ffffff', bnColor: '#ffffff', hl: 'color', hlColor: '#f2c14e', hlBox: false, bg: '', bgA: .5 } },
  youtube: { l: 'পুরো সূরা · ইউটিউব', d: '১৬:৯ · ১০৮০p, শিরোনামসহ', w: 1920, h: 1080, fit: 'contain', kf: 'zoomIn', enh: 'masjid', fade: 1.5, title: true,
    style: { ayY: .42, arColor: '#ffffff', bnColor: '#f3ead2', hl: 'sweep', hlColor: '#f2c14e', hlBox: false, bg: '', bgA: .5 } },
  square: { l: 'বর্গাকার পোস্ট', d: '১:১ · ফেসবুক, ইনস্টাগ্রাম', w: 1080, h: 1080, fit: 'blur', kf: 'zoomIn', enh: 'masjid', fade: .8,
    style: { ayY: .5, arColor: '#ffffff', bnColor: '#ffffff', hl: 'color', hlColor: '#7ee0d4', hlBox: false, bg: '', bgA: .5 } },
  still: { l: 'ছবির ওপর তেলাওয়াত', d: 'একটা ছবি + অডিও, ধীরে জুম', w: 1920, h: 1080, fit: 'cover', kf: 'zoomIn', enh: 'haram', fade: 1.5,
    style: { ayY: .5, arColor: '#ffffff', bnColor: '#ffffff', hl: 'color', hlColor: '#f2c14e', hlBox: true, bg: '#000000', bgA: .35 } },
  night: { l: 'রাতের তেলাওয়াত (ভিজ্যুয়াল)', d: 'শুধু অডিও · তারাভরা আকাশ, নড়া বৃত্ত', w: 1920, h: 1080, enh: 'taraweeh', fade: 1.5, title: true, extras: [['bg', 'night'], ['viz', 'circle'], ['prog', 'bar']], style: { ayY: .2, bnY: .84, arColor: '#ffffff', bnColor: '#f3e9cf', hl: 'color', hlColor: '#f2c14e', hlBox: false, bg: '', bgA: .5 } },
  audio: { l: 'শুধু অডিও তেলাওয়াত', d: 'MP3 · বড় গম্বুজের সাউন্ড', w: 1280, h: 720, enh: 'haram', fade: 1, audio: true, style: null },
  podcast: { l: 'কথা / পডকাস্ট', d: 'পরিষ্কার কণ্ঠ, ব্যাকগ্রাউন্ড নিজে নিচু', w: 1920, h: 1080, fit: 'contain', enh: 'podcast', fade: .5, duck: 15,
    style: { ayY: .8, arColor: '#ffffff', bnColor: '#ffffff', hl: '', hlColor: '#f2c14e', hlBox: false, bg: '#000000', bgA: .5 } },
};

// a small picture of what the template looks like
export function tplSVG(t) {
  const W = 120, H = 66, ar = t.w / t.h, bh = H - 8, bw = Math.min(W - 8, bh * ar), fh = bw / ar, x = (W - bw) / 2, y = (H - fh) / 2;
  const s = t.style || {}, gold = s.hlColor || '#f2c14e', ink = s.arColor || '#fff';
  let inner = '';
  if (t.audio) {
    for (let i = 0; i < 26; i++) { const h = 4 + Math.abs(Math.sin(i * 1.7) * 18) + (i % 3) * 3, px = 14 + i * 3.6; inner += `<rect x="${px}" y="${H / 2 - h / 2}" width="2.2" height="${h}" rx="1" fill="${i < 13 ? '#2ec4b6' : '#6b6080'}"/>`; }
    inner += `<rect x="${W / 2 - .7}" y="10" width="1.4" height="${H - 20}" fill="${gold}"/>`;
  } else {
    if (t.fit === 'blur') inner += `<rect x="${x}" y="${y}" width="${bw}" height="${fh}" fill="#3b3150"/><rect x="${x}" y="${y + fh * .36}" width="${bw}" height="${fh * .28}" fill="#7a5c86"/>`;
    else inner += `<rect x="${x}" y="${y}" width="${bw}" height="${fh}" fill="url(#g${t.key})"/>`;
    inner += `<path d="M${x + bw * .38} ${y + fh * .62} q${bw * .12} -${fh * .2} ${bw * .24} 0 v${fh * .1} h-${bw * .24}z" fill="#e0a85a" opacity=".85"/>`;
    const cy = y + fh * (s.ayY ?? .5), lw = bw * .66;
    if (s.bg) inner += `<rect x="${x + bw / 2 - lw / 2 - 3}" y="${cy - 9}" width="${lw + 6}" height="18" rx="3" fill="#000" opacity=".45"/>`;
    inner += `<rect x="${x + bw / 2 - lw / 2}" y="${cy - 6}" width="${lw}" height="4" rx="2" fill="${ink}"/><rect x="${x + bw / 2 + lw * .1}" y="${cy - 6}" width="${lw * .22}" height="4" rx="2" fill="${s.hl ? gold : ink}"/>`;
    inner += `<rect x="${x + bw / 2 - lw * .4}" y="${cy + 2}" width="${lw * .8}" height="3" rx="1.5" fill="${s.bnColor || '#fff'}" opacity=".75"/>`;
    if (t.title) inner += `<rect x="${x + bw * .3}" y="${y + fh * .08}" width="${bw * .4}" height="4" rx="2" fill="${gold}"/>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><defs><linearGradient id="g${t.key}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a4a7a"/><stop offset="1" stop-color="#1d1a2b"/></linearGradient></defs><rect width="${W}" height="${H}" fill="#120f18"/>${inner}</svg>`;
}
