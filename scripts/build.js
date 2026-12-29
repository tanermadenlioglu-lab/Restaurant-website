#!/usr/bin/env node
// KALIMERA static site generator – no dependencies. Usage: node scripts/build.js
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist');
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

const site = read('content/site.json');
const hours = read('content/hours.json');
const menu = read('content/menu.json');
const LANGS = ['en', 'es', 'de', 'fr', 'sv', 'it', 'el'];
const T = Object.fromEntries(LANGS.map((l) => [l, read(`content/i18n/${l}.json`)]));
const HOME = read('content/home.json');
const privacy = read('content/privacy.json');
const CP = read('content/pages.json').pages;
const CPK = Object.fromEntries(CP.map((p) => [p.key, p]));
for (const l of LANGS) for (const p of CP) T[l].slugs[p.key] = p.key === 'about' || !p.group ? p.slugs[l] : `${CPK[p.group].slugs[l]}/${p.slugs[l]}`;
const PAGES = ['home', 'menu', 'contact', ...CP.map((p) => p.key), 'imprint', 'privacy'];
// Pages search engines may show. Without 'indexPages' in site.json: all pages. Preview blocks everything.
const indexable = (page) => !site.preview && (!site.indexPages || site.indexPages.includes(page));
const openingText = (lang) => site.showOpeningNotice ? T[lang].hero.opening.replace('{date}', fmtDate(site.openingDate, lang)) : '';
const DAY_CODES = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const base = site.baseUrl.replace(/\/$/, '');
const CSS_V = require('crypto').createHash('md5').update(fs.readFileSync(path.join(ROOT, 'assets/style.css'))).digest('hex').slice(0, 8);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loc = (obj, lang) => (obj && (obj[lang] ?? obj.en)) || '';
const urlOf = (lang, page) => `/${lang}/${T[lang].slugs[page] ? T[lang].slugs[page] + '/' : ''}`;
const fmtDate = (iso, lang) => new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'));

function reserveHref(lang) { return site.restooUrl || `${urlOf(lang, 'contact')}#reserve`; }
function waHref(lang, kind) {
  const msg = T[lang].wa[kind === 'table' ? 'tableMsg' : 'takeawayMsg'];
  if (!site.whatsapp) return `${urlOf(lang, 'contact')}#whatsapp`;
  return `https://wa.me/${String(site.whatsapp).replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`;
}
const ext = (href) => /^https?:/.test(href) ? ' target="_blank" rel="noopener"' : '';

// ---------- shared blocks ----------
function hoursTable(lang) {
  const t = T[lang];
  const rows = hours.regular.map((h, i) => {
    const time = h.closes ? `${h.opens}–${h.closes}` : t.hours.from.replace('{time}', h.opens);
    return `<tr><th scope="row">${esc(t.hours.days[i])}</th><td>${esc(time)}</td></tr>`;
  }).join('');
  const special = hours.special.length ? `<h3>${esc(t.hours.special)}</h3><ul class="special">${hours.special.map((s) =>
    `<li><time datetime="${s.date}">${esc(fmtDate(s.date, lang))}</time>: ${esc(s.opens && s.closes ? `${s.opens}–${s.closes}` : '')} ${esc(loc(s.note, lang))}</li>`).join('')}</ul>` : '';
  return `<p>${esc(openingText(lang) || t.hours.intro)}</p><table class="hours">${rows}</table>${special}`;
}

function waButtons(lang) {
  const t = T[lang];
  return `<div class="btns"><a class="btn wa" href="${esc(waHref(lang, 'table'))}"${ext(waHref(lang, 'table'))}>${esc(t.wa.table)}</a>
<a class="btn wa" href="${esc(waHref(lang, 'takeaway'))}"${ext(waHref(lang, 'takeaway'))}>${esc(t.wa.takeaway)}</a></div>
<p class="small">${esc(t.wa.disclaimer)}</p>`;
}

function contactBlock(lang) {
  const t = T[lang]; const a = site.address;
  const tbd = `<em class="tbd">${esc(t.contact.tbd)}</em>`;
  const addr = [a.street, [a.postalCode, a.locality].filter(Boolean).join(' '), `${a.municipality}, ${a.region}`].filter(Boolean).map(esc).join('<br>');
  return `<dl class="contact">
<dt>${esc(t.contact.address)}</dt><dd><address>${esc(site.name)}<br>${addr}</address><a href="${esc(site.mapsUrl)}" target="_blank" rel="noopener">${esc(t.contact.route)} ↗</a></dd>
<dt>${esc(t.contact.phone)}</dt><dd>${site.phone ? `<a href="tel:${esc(site.phone.replace(/[^\d+]/g, ''))}">${esc(site.phone)}</a>` : tbd}</dd>
<dt>${esc(t.contact.email)}</dt><dd>${site.email ? `<a href="mailto:${esc(site.email)}">${esc(site.email)}</a>` : tbd}</dd>
</dl>`;
}

function menuItems(lang, onlyFeatured) {
  const t = T[lang];
  const cats = menu.categories.map((c) => ({ ...c, items: c.items.filter((i) => !onlyFeatured || i.featured) })).filter((c) => c.items.length);
  // The placeholder menu (sample dishes, prices, allergens) is only ever shown in preview mode.
  if (!cats.length || (menu.placeholder && !site.preview)) return `<p class="pending">${esc(t.menuPending)}</p>`;
  return (menu.placeholder ? `<p class="sample-note">${esc(t.sampleMenu)}</p>` : '') + cats.map((c) => `<section class="menu-cat"><h${onlyFeatured ? 3 : 2}>${esc(loc(c.title, lang))}</h${onlyFeatured ? 3 : 2}><ul class="dishes">${c.items.map((i) => {
    const al = (i.allergens || []).map((n) => t.allergens[n - 1]).filter(Boolean);
    const img = i.image
      ? `<img src="${esc(i.image)}" alt="${esc(loc(i.name, lang))}" loading="lazy" width="600" height="400">`
      : `<div class="ph" aria-hidden="true"><svg viewBox="0 0 100 100" width="64" height="64"><circle cx="50" cy="50" r="40" fill="#f7f1e9"/><circle cx="50" cy="50" r="28" fill="none" stroke="#b8957a" stroke-width="2"/><path d="M14 22v20M10 22v12a4 4 0 0 0 8 0V22M86 22c-6 4-6 16 0 20v34" stroke="#f7f1e9" stroke-width="3" fill="none"/></svg><span>${esc(t.photoSoon)}</span></div>`;
    return `<li><figure class="dish-img">${img}${i.imageCredit ? `<figcaption><a href="${esc(i.imageCreditUrl)}" target="_blank" rel="noopener">${esc(i.imageCredit)}</a></figcaption>` : ''}</figure><div class="dish-body"><div class="dish-head"><span class="dish">${esc(loc(i.name, lang))}</span>${i.price ? `<span class="price">${esc(Number(i.price).toFixed(2).replace('.', lang === 'en' ? '.' : ','))} €</span>` : ''}</div>
${i.description ? `<p>${esc(loc(i.description, lang))}</p>` : ''}${i.vegetarian ? `<span class="tag">${esc(t.vegetarian)}</span>` : ''}${!onlyFeatured && al.length ? `<p class="allergens">${esc(t.allergensTitle)}: ${esc(al.join(', '))}</p>` : ''}</div></li>`;
  }).join('')}</ul></section>`).join('');
}

const sil = (key) => (site.silhouettes || {})[key] ? ` style="--sil:url('${esc(site.silhouettes[key])}')" data-sil` : '';

function gallery(lang) {
  const r = site.renderings || [];
  if (!r.length) return '';
  const t = T[lang];
  return `<section class="hz" data-hz><div class="hz-stick"><div class="hz-track"><h2 class="hz-title">${esc(t.gallery.title)}</h2>${r.map((src) =>
    `<figure><img src="${esc(src)}" alt="${esc(t.gallery.alt)}" loading="lazy"><figcaption>${esc(t.hero.visual)}${site.renderingCredit ? ' · ' + esc(site.renderingCredit) : ''}</figcaption></figure>`).join('')}</div></div></section>`;
}

function marquee(lang) {
  const names = menu.categories.flatMap((c) => c.items.map((i) => loc(i.name, lang))).slice(0, 12);
  const row = names.map((n) => `<span>${esc(n)}</span>`).join('<span class="dot">·</span>');
  return `<div class="marquee" aria-hidden="true"><div>${row}<span class="dot">·</span>${row}<span class="dot">·</span></div></div>`;
}

function mapBlock(lang) {
  const t = T[lang]; const a = site.address;
  const q = encodeURIComponent([a.street, a.postalCode, a.locality, a.municipality, 'Mallorca'].filter(Boolean).join(', '));
  const src = `https://maps.google.com/maps?q=${q}&z=17&output=embed`;
  return `<div class="map" data-src="${esc(src)}"><p>${esc(t.map.consent)}</p><button type="button" class="btn primary">${esc(t.map.load)}</button>
<p class="small"><a href="${esc(site.mapsUrl)}" target="_blank" rel="noopener">${esc(t.contact.route)} ↗</a></p></div>`;
}

// ---------- page bodies ----------
function homeBody(lang) {
  const t = T[lang];
  const opening = site.showOpeningNotice ? `<p class="opening">${esc(t.hero.opening.replace('{date}', fmtDate(site.openingDate, lang)))}</p>` : '';
  const hero = `<div class="hero-img placeholder" aria-hidden="true">${site.heroImage ? `<img class="silhouette" src="${esc(site.heroImage)}" alt="" fetchpriority="high">` : ''}</div>${site.heroImage && site.heroIsVisualisation ? `<span class="vis-badge">${esc(t.hero.visual)}${site.renderingCredit ? ' · ' + esc(site.renderingCredit) : ''}</span>` : ''}`;
  return `<section class="hero">${hero}<div class="hero-text">
<h1><span class="logo-word" aria-label="${esc(site.name)}">${[...site.name].map((c, i) => `<span aria-hidden="true" style="--d:${(i * 0.1).toFixed(1)}s">${esc(c)}</span>`).join('')}</span><span class="claim">${esc(site.claim)}</span></h1>
<p class="where">${esc(site.address.locality)} · ${esc(site.address.municipality)} · Mallorca</p>${opening}
<div class="btns"><a class="btn primary" href="${esc(reserveHref(lang))}"${ext(reserveHref(lang))}>${esc(t.hero.reserve)}</a><a class="btn ghost" href="${urlOf(lang, 'menu')}">${esc(t.hero.viewMenu)}</a></div></div></section>
<section class="wrap"><h2>${esc(t.concept.title)}</h2><p class="lead" data-words>${esc(t.concept.text)}</p></section>
${gallery(lang)}
<section class="wrap band kitchen"><h2>${esc(loc(HOME.kitchen.title, lang))}</h2><p class="lead">${esc(loc(HOME.kitchen.text, lang))}</p>
<ul class="tiles">${HOME.kitchen.tiles.map((x) => `<li><a class="lift" href="${urlOf(lang, 'menu')}"><img src="${esc(x.img)}" alt="" loading="lazy"><span class="tt">${esc(loc(x.t, lang))}</span><span class="td">${esc(loc(x.d, lang))}</span></a></li>`).join('')}</ul>
<p><a class="btn ghost" href="${urlOf(lang, 'menu')}">${esc(t.preview.cta)}</a></p></section>
${marquee(lang)}
${cardGrid(lang, 'experiences')}
<section class="para" aria-hidden="true"><img src="/assets/renderings/terrasse-1-1600.webp" alt="" loading="lazy" data-para><p>${esc(site.claim)}</p></section>
<section class="wrap" id="takeaway"${sil('takeaway')}><h2>${esc(t.takeaway.title)}</h2><p>${esc(t.takeaway.text)}</p><p><strong>${esc(t.takeaway.note)}</strong></p>${waButtons(lang)}</section>
<section class="wrap grid2"${sil('contact')}><div><h2>${esc(t.hours.title)}</h2>${hoursTable(lang)}</div><div><h2>${esc(t.contact.title)}</h2>${contactBlock(lang)}<p><a class="btn primary" href="${esc(reserveHref(lang))}"${ext(reserveHref(lang))}>${esc(t.nav.reserve)}</a></p></div></section>
<section class="wrap">${mapBlock(lang)}</section>
${faqBlock(lang, loc(HOME.faq.title, lang), HOME.faq.items)}`;
}

function faqBlock(lang, title, items) {
  if (!items || !items.length) return '';
  return `<section class="wrap faq"><h2>${esc(title)}</h2>${items.map((f) => `<details><summary>${esc(loc(f.q, lang))}</summary><div class="ans">${f.hours ? hoursTable(lang) : ''}<p>${esc(loc(f.a, lang))}</p></div></details>`).join('')}</section>`;
}

function cardGrid(lang, group) {
  const hub = CPK[group];
  const kids = CP.filter((p) => p.group === group);
  return `<section class="wrap cards-sec"><h2>${esc(loc(hub.title, lang))}</h2><ul class="cards">${kids.map((p) => `<li><a class="card lift" href="${urlOf(lang, p.key)}"><img src="${esc(p.image.replace('-1600', '-800'))}" alt="" loading="lazy"><span class="ct">${esc(loc(p.title, lang))}</span><span class="cd">${esc(loc(p.card, lang))}</span></a></li>`).join('')}</ul></section>`;
}

const reserveBtn = (lang) => `<a class="btn primary" href="${esc(reserveHref(lang))}"${ext(reserveHref(lang))}>${esc(T[lang].nav.reserve)}</a>`;

function contentBody(key) {
  return (lang) => {
    const p = CPK[key]; const t = T[lang];
    const vis = p.imageVis ? `<span class="vis-badge">${esc(t.hero.visual)}${site.renderingCredit ? ' · ' + esc(site.renderingCredit) : ''}</span>` : '';
    const credit = p.imageCredit ? `<a class="vis-badge" href="${esc(p.imageCreditUrl)}" target="_blank" rel="noopener">${esc(p.imageCredit)}</a>` : '';
    const crumbs = p.group ? `<p class="crumbs"><a href="${urlOf(lang, p.group)}">${esc(loc(CPK[p.group].nav, lang))}</a></p>` : '';
    return `<section class="page-hero"><img src="${esc(p.image)}" alt="" fetchpriority="high">${vis}${credit}<div class="page-hero-text">${crumbs}<h1>${esc(loc(p.title, lang))}</h1><div class="btns">${reserveBtn(lang)}<a class="btn ghost" href="${urlOf(lang, 'menu')}">${esc(t.hero.viewMenu)}</a></div></div></section>
<section class="wrap"><p class="lead">${esc(loc(p.lead, lang))}</p></section>
${(p.sections || []).map((x) => `<section class="wrap prose"><h2>${esc(loc(x.h, lang))}</h2><p>${esc(loc(x.p, lang))}</p></section>`).join('')}
${p.showHours ? `<section class="wrap"><h2>${esc(t.hours.title)}</h2>${hoursTable(lang)}</section>` : ''}
${p.showMap ? `<section class="wrap">${contactBlock(lang)}${mapBlock(lang)}</section>` : ''}
${!p.group && CP.some((c) => c.group === key) ? cardGrid(lang, key).replace(/<h2>.*?<\/h2>/, '') : ''}
${p.note ? `<section class="wrap"><p class="small">${esc(loc(p.note, lang))}</p></section>` : ''}
<section class="wrap cta-band"><p>${reserveBtn(lang)}<a class="btn wa" href="${esc(waHref(lang, 'table'))}"${ext(waHref(lang, 'table'))}>${esc(t.wa.table)}</a></p></section>
${faqBlock(lang, t.faq.title, p.faq)}`;
  };
}

function menuBody(lang) {
  const t = T[lang];
  return `<section class="wrap"><h1>${esc(t.nav.menu)}</h1>
<p><a class="btn primary" href="${esc(reserveHref(lang))}"${ext(reserveHref(lang))}>${esc(t.nav.reserve)}</a>${site.menuPdf ? ` <a class="btn ghost" href="${esc(site.menuPdf)}">${esc(t.pdf)}</a>` : ''}</p>
${menuItems(lang, false)}
${menu.categories.length && (!menu.placeholder || site.preview) ? `<details class="legend"><summary>${esc(t.allergensTitle)}</summary><ol>${t.allergens.map((a) => `<li>${esc(a)}</li>`).join('')}</ol></details>` : ''}
<h2>${esc(t.takeaway.title)}</h2><p>${esc(t.takeaway.text)} <strong>${esc(t.takeaway.note)}</strong></p>${waButtons(lang)}</section>`;
}

function contactBody(lang) {
  const t = T[lang];
  return `<section class="wrap"><h1>${esc(t.nav.contact)}</h1><div class="grid2">
<div><h2>${esc(t.hours.title)}</h2>${hoursTable(lang)}</div><div><h2>${esc(t.contact.title)}</h2>${contactBlock(lang)}</div></div>
${mapBlock(lang)}
<div class="grid2"><div id="reserve"><h2>${esc(t.contact.reserveTitle)}</h2><p>${esc(t.contact.reserveText)}</p><p><a class="btn primary" href="${esc(reserveHref(lang))}"${ext(reserveHref(lang))}>${esc(t.nav.reserve)}</a></p></div>
<div id="whatsapp"><h2>WhatsApp</h2>${waButtons(lang)}</div></div></section>`;
}

const legalBody = (kind) => (lang) => {
  const t = T[lang]; const o = site.operator;
  if (kind === 'imprint' && o.legalName) {
    const tel = o.phone ? `<br>${esc(t.contact.phone)}: <a href="tel:${esc(o.phone.replace(/[^\d+]/g, ''))}">${esc(o.phone)}</a>` : '';
    const mail = site.email ? `<br>${esc(t.contact.email)}: <a href="mailto:${esc(site.email)}">${esc(site.email)}</a>` : '';
    return `<section class="wrap"><h1>${esc(t.legal.imprintTitle)}</h1><p><strong>${esc(o.legalName)}</strong><br>${esc(o.address || '')}<br>${esc(o.taxId || '')}${tel}${mail}</p><p>${esc(t.legal.imprintBrand.replace('{name}', site.name))}</p></section>`;
  }
  const pol = kind === 'privacy' && privacy[lang];
  if (pol && o.legalName) {
    const vars = { company: o.legalName, taxId: o.taxId, address: o.address, email: site.email, phone: o.phone };
    const fill = (x) => esc(x.replace(/\{(\w+)\}/g, (m, k) => vars[k] || m));
    const secs = pol.sections.map(([h, ps]) => `<h2>${esc(h)}</h2>${ps.map((x) => `<p>${fill(x)}</p>`).join('')}`).join('\n');
    return `<section class="wrap legal"><h1>${esc(t.legal.privacyTitle)}</h1>${secs}<p>${esc(pol.updatedLabel)}: ${esc(fmtDate(privacy.updated, lang))}</p></section>`;
  }
  return `<section class="wrap"><h1>${esc(t.legal[kind + 'Title'])}</h1><p>${esc(t.legal[kind + 'Text'])}</p></section>`;
};

const BODIES = { home: homeBody, menu: menuBody, contact: contactBody, imprint: legalBody('imprint'), privacy: legalBody('privacy'), ...Object.fromEntries(CP.map((p) => [p.key, contentBody(p.key)])) };

// ---------- structured data (confirmed values only) ----------
function jsonLd(lang) {
  const a = site.address;
  const ld = {
    '@context': 'https://schema.org', '@type': 'Restaurant', '@id': `${base}/#restaurant`,
    name: site.name, slogan: site.claim, url: `${base}${urlOf(lang, 'home')}`,
    servesCuisine: ['Greek', 'Mediterranean'],
    address: { '@type': 'PostalAddress', streetAddress: a.street || undefined, postalCode: a.postalCode || undefined, addressLocality: a.locality, addressRegion: 'Illes Balears', addressCountry: a.country },
    areaServed: `${a.locality} / ${a.localityAlt}, ${a.municipality}, Mallorca`,
    hasMenu: menu.placeholder ? undefined : `${base}${urlOf(lang, 'menu')}`,
    acceptsReservations: site.restooUrl || undefined,
    telephone: site.phone || undefined, email: site.email || undefined,
    geo: site.geo ? { '@type': 'GeoCoordinates', latitude: site.geo.lat, longitude: site.geo.lng } : undefined,
    sameAs: [site.instagram, site.facebook].filter(Boolean),
    openingHoursSpecification: hours.regular.filter((h) => h.opens && h.closes)
      .map((h) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: `https://schema.org/${h.day}`, opens: h.opens, closes: h.closes, validFrom: site.openingDate })),
  };
  if (!ld.sameAs.length) delete ld.sameAs;
  return JSON.stringify(ld).replace(/</g, '\\u003c');
}

// ---------- layout ----------
function layout(lang, page, { isRoot = false } = {}) {
  const t = T[lang];
  const canonical = `${base}${urlOf(lang, page)}`;
  const alternates = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${base}${urlOf(l, page)}">`).join('\n')
    + `\n<link rel="alternate" hreflang="x-default" href="${base}${urlOf('en', page)}">`;
  const navLabel = (p) => t.nav[p] || loc(CPK[p].nav, lang);
  const cur = CPK[page] && CPK[page].group ? CPK[page].group : page;
  const sub = (p) => { const kids = CP.filter((c) => c.group === p); return kids.length ? `<ul class="sub">${kids.map((c) => `<li><a href="${urlOf(lang, c.key)}"${c.key === page ? ' aria-current="page"' : ''}>${esc(loc(c.title, lang))}</a></li>`).join('')}</ul>` : ''; };
  const nav = ['home', 'menu', 'experiences', 'visit', 'about', 'contact'].map((p) => `<li${sub(p) ? ' class="has-sub"' : ''}><a href="${urlOf(lang, p)}"${p === cur ? ' aria-current="page"' : ''}>${esc(navLabel(p))}${sub(p) ? ' <span aria-hidden="true">▾</span>' : ''}</a>${sub(p)}</li>`).join('');
  const langLinks = LANGS.map((l) => `<li><a href="${urlOf(l, page)}" hreflang="${l}" lang="${l}" data-lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${l.toUpperCase()} · ${esc(T[l].langName)}</a></li>`).join('');
  const detect = isRoot ? `<script>(function(){var S=${JSON.stringify(LANGS)},l;try{l=localStorage.getItem('kalimera-lang')}catch(e){}
if(!l){var n=((navigator.languages&&navigator.languages[0])||navigator.language||'en').slice(0,2).toLowerCase();l=S.indexOf(n)>-1?n:'en'}
if(l!=='en'&&S.indexOf(l)>-1)location.replace('/'+l+'/');})();</script>` : '';
  const social = [['Instagram', site.instagram, '<path d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 8.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4zM17.3 5.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zM12 3c-2.4 0-2.7 0-3.7.1-3.3.2-5 1.9-5.2 5.2C3 9.3 3 9.6 3 12s0 2.7.1 3.7c.2 3.3 1.9 5 5.2 5.2 1 .1 1.3.1 3.7.1s2.7 0 3.7-.1c3.3-.2 5-1.9 5.2-5.2.1-1 .1-1.3.1-3.7s0-2.7-.1-3.7c-.2-3.3-1.9-5-5.2-5.2C14.7 3 14.4 3 12 3z"/>'],
    ['Facebook', site.facebook, '<path d="M13.5 21v-8h2.7l.4-3.2h-3.1V7.8c0-.9.3-1.5 1.6-1.5h1.7V3.5c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.5-4 4.1v2.3H7.6V13h2.8v8h3.1z"/>']]
    .filter(([, u]) => u).map(([n, u, d]) => `<a href="${esc(u)}" target="_blank" rel="noopener" aria-label="${n}"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">${d}</svg></a>`).join('');
  const seo = t.seo[page] || loc(CPK[page].seo, lang);
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(seo.title)}</title>
<meta name="description" content="${esc(seo.description)}">
${site.preview ? '<meta name="robots" content="noindex, nofollow">\n' : indexable(page) ? '' : '<meta name="robots" content="noindex, follow">\n'}<link rel="canonical" href="${canonical}">
${alternates}
<meta property="og:type" content="restaurant">
<meta property="og:title" content="${esc(seo.title)}">
<meta property="og:description" content="${esc(seo.description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:locale" content="${t.locale}">
<meta name="theme-color" content="#2f4a3a">
<link rel="preload" href="/assets/fonts/cormorant-garamond.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/style.css?v=${CSS_V}">
${page === 'home' || page === 'contact' ? `<script type="application/ld+json">${jsonLd(lang)}</script>\n` : ''}${detect}
</head>
<body>
<a class="skip" href="#main">${esc(t.skip)}</a>
${site.preview ? `<div class="preview-banner" role="note">${esc(t.previewBanner)}</div>` : openingText(lang) ? `<div class="preview-banner opening-banner" role="note">${esc(openingText(lang))}</div>` : ''}
<header class="site-header"><div class="bar">
<a class="logo" href="${urlOf(lang, 'home')}">${esc(site.name)}</a>
<nav aria-label="Main"><ul class="nav">${nav}</ul></nav>
<details class="lang"><summary aria-label="${esc(t.langLabel)}">🌐 ${lang.toUpperCase()}</summary><ul>${langLinks}</ul></details>
<a class="btn primary small-btn hide-mobile" href="${esc(reserveHref(lang))}"${ext(reserveHref(lang))}>${esc(t.nav.reserve)}</a>
</div></header>
<main id="main">
${BODIES[page](lang)}
</main>
<footer class="site-footer"${sil('footer')}><div class="wrap grid3">
<div><p class="logo">${esc(site.name)}</p><p>${esc(site.claim)}</p><p>${esc(site.address.locality)} (${esc(site.address.localityAlt)}), ${esc(site.address.municipality)}, Mallorca</p></div>
<div><h2>${esc(t.hours.title)}</h2>${hoursTable(lang)}</div>
<div>${contactBlock(lang)}${social ? `<p class="social" aria-label="${esc(t.footer.follow)}">${social}</p>` : ''}
<p><a href="${urlOf(lang, 'imprint')}">${esc(t.footer.imprint)}</a> · <a href="${urlOf(lang, 'privacy')}">${esc(t.footer.privacy)}</a></p></div>
</div><p class="copy">© ${new Date().getFullYear()} ${esc(site.name)}</p></footer>
<nav class="action-bar" aria-label="${esc(t.nav.reserve)}">
<a class="primary" href="${esc(reserveHref(lang))}"${ext(reserveHref(lang))}>${esc(t.nav.reserve)}</a>
<a class="wa" href="${esc(waHref(lang, 'table'))}"${ext(waHref(lang, 'table'))}>WhatsApp · ${esc(t.nav.reserve)}</a>
<a class="wa" href="${esc(waHref(lang, 'takeaway'))}"${ext(waHref(lang, 'takeaway'))}>WhatsApp · ${esc(t.takeaway.title)}</a>
</nav>
<script>document.querySelectorAll('.map button').forEach(function(btn){btn.addEventListener('click',function(){var m=btn.closest('.map');var f=document.createElement('iframe');f.src=m.dataset.src;f.title='Google Maps';f.loading='lazy';f.referrerPolicy='no-referrer-when-downgrade';m.innerHTML='';m.appendChild(f);m.classList.add('loaded')})});</script>
<script>(function(){if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;var d=document;d.documentElement.classList.add('fx');
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{threshold:.15,rootMargin:'0px 0px -40px 0px'});
d.querySelectorAll('main section > h2, .tiles li, .cards li, .faq details, .grid2 > div, .area .grid2 > div').forEach(function(el,i){el.classList.add('rv');el.style.transitionDelay=((i%4)*0.1)+'s';io.observe(el)});
var w=d.querySelector('[data-words]'),ws=[];if(w){w.innerHTML=w.textContent.split(' ').map(function(x){return '<span class="w">'+x.replace(/[<&]/g,'')+'</span>'}).join(' ');ws=[].slice.call(w.querySelectorAll('.w'))}
var pi=d.querySelector('[data-para]'),hz=d.querySelector('[data-hz]'),tr=hz&&hz.querySelector('.hz-track'),mob=matchMedia('(max-width: 760px)');
function f(){var H=innerHeight;if(pi){var r=pi.parentNode.getBoundingClientRect();if(r.bottom>0&&r.top<H)pi.style.transform='translate3d(0,'+((r.top-H/2)*-.25)+'px,0)'}
if(w){var b=w.getBoundingClientRect(),k=Math.min(1,Math.max(0,(H*.9-b.top)/(b.height+H*.35)));ws.forEach(function(x,i){x.classList.toggle('on',i<k*ws.length+1)})}
if(tr&&!mob.matches){var h=hz.getBoundingClientRect(),q=Math.min(1,Math.max(0,-h.top/(h.height-H)));tr.style.transform='translate3d('+(-q*Math.max(0,tr.scrollWidth-innerWidth))+'px,0,0)'}}
addEventListener('scroll',f,{passive:true});addEventListener('resize',f);f()})();</script>
<script>document.querySelectorAll('[data-lang]').forEach(function(a){a.addEventListener('click',function(){try{localStorage.setItem('kalimera-lang',a.dataset.lang)}catch(e){}})});</script>
</body>
</html>
`;
}

// ---------- write ----------
fs.rmSync(OUT, { recursive: true, force: true });
const write = (rel, content) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); };
const urls = [];
for (const lang of LANGS) for (const page of PAGES) {
  const rel = urlOf(lang, page);
  write(path.join(rel, 'index.html'), layout(lang, page));
  urls.push({ page, loc: base + rel });
}
write('index.html', layout('en', 'home', { isRoot: true }));
fs.cpSync(path.join(ROOT, 'assets'), path.join(OUT, 'assets'), { recursive: true });

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${LANGS.flatMap((lang) => PAGES.filter((p) => site.preview || indexable(p)).map((page) => `<url><loc>${base}${urlOf(lang, page)}</loc>
${LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${base}${urlOf(l, page)}"/>`).join('')}<xhtml:link rel="alternate" hreflang="x-default" href="${base}${urlOf('en', page)}"/></url>`)).join('\n')}
</urlset>
`;
write('sitemap.xml', sitemap);
if (site.preview) write('_headers', '/*\n  X-Robots-Tag: noindex, nofollow\n');
if (site.aliasDomains && site.aliasDomains.length) write('_redirects', site.aliasDomains.flatMap((d) => [`https://${d}/* ${base}/:splat 301!`, `https://www.${d}/* ${base}/:splat 301!`]).join('\n') + '\n');
// Apache (Namecheap cPanel): HTTPS, alias-domain redirects, preview noindex, 404 page
const host = base.replace(/^https?:\/\//, '');
write('.htaccess', [
  'RewriteEngine On',
  'RewriteCond %{HTTPS} off',
  `RewriteRule ^ ${base}%{REQUEST_URI} [L,R=301]`,
  ...(site.aliasDomains || []).flatMap((d) => [`RewriteCond %{HTTP_HOST} ^(www\\.)?${d.replace(/\./g, '\\.')}$ [NC]`, `RewriteRule ^ ${base}%{REQUEST_URI} [L,R=301]`]),
  `RewriteCond %{HTTP_HOST} ^www\\.${host.replace(/\./g, '\\.')}$ [NC]`,
  `RewriteRule ^ ${base}%{REQUEST_URI} [L,R=301]`,
  'ErrorDocument 404 /404.html',
  'AddType image/webp .webp',
  '<IfModule mod_headers.c>',
  '  <FilesMatch "\\.(html|xml|txt)$">',
  '    Header set Cache-Control "no-cache"',
  '  </FilesMatch>',
  '</IfModule>',
  ...(site.preview ? ['<IfModule mod_headers.c>', '  Header set X-Robots-Tag "noindex, nofollow"', '</IfModule>'] : []),
].join('\n') + '\n');
write('robots.txt', site.preview ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\n\nSitemap: ${base}/sitemap.xml\n`);
write('404.html', layout('en', 'home').replace(/<main id="main">[\s\S]*<\/main>/, '<main id="main"><section class="wrap"><h1>404</h1><p><a href="/">KALIMERA</a></p></section></main>'));
console.log(`Built ${urls.length + 1} pages into dist/ (preview=${site.preview})`);
