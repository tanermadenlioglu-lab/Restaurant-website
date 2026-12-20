/**
 * Google-Bewertungen automatisch mit KI beantworten (kostenlos)
 * --------------------------------------------------------------
 * Läuft in einer Google-Tabelle (Google Apps Script).
 * 1. Holt jede Stunde neue Bewertungen deines Google-Unternehmensprofils.
 * 2. Gemini schreibt einen Antwortvorschlag in die Tabelle.
 * 3. Ab 3 Sternen veröffentlicht das Skript die Antwort automatisch.
 *    Bei 1–2 Sternen prüfst du den Text (kannst ihn ändern) und hakst „Freigeben“ an.
 * 4. Das Skript veröffentlicht die Antwort bei Google.
 *
 * Der Gemini-Schlüssel steht NICHT im Code, sondern unter
 * Projekteinstellungen → Skripteigenschaften → GEMINI_API_KEY.
 */

const CONFIG = {
  // Ohne Restaurantnamen, damit es für alle Restaurants im Konto passt.
  SIGNATURE: 'Ihr Team', // wird in die Antwortsprache übersetzt
  // Werden der Reihe nach probiert, falls eines überlastet ist.
  GEMINI_MODELS: ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-3.5-flash-lite'],
  GEMINI_MAX_SEKUNDEN: 90, // danach aufgeben (Google erlaubt max. 6 Minuten)
  SHEET_NAME: 'Bewertungen',
  MAX_NEW_PER_RUN: 20,
  // Ab so vielen Sternen veröffentlicht die KI ihre Antwort selbst (ohne Haken).
  // 1 = alle Bewertungen werden automatisch beantwortet.
  AUTO_FREIGABE_AB_STERNEN: 1,
  // Nur Bewertungen der letzten so vielen Tage beantworten (ältere werden übersprungen).
  NUR_LETZTE_TAGE: 42,
};

const HEADERS = ['Datum', 'Sterne', 'Name', 'Bewertung', 'Antwort (bearbeitbar)', 'Freigeben', 'Status', 'Review-ID', 'Restaurant'];
const COL = { DATE: 1, STARS: 2, NAME: 3, TEXT: 4, REPLY: 5, APPROVE: 6, STATUS: 7, ID: 8, RESTAURANT: 9 };
const STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

/* ---------- Menü & Einrichtung ---------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('⭐ Bewertungen')
    .addItem('1. Einrichten', 'einrichten')
    .addItem('Gemini testen', 'geminiTesten')
    .addSeparator()
    .addItem('Neue Bewertungen holen', 'bewertungenHolen')
    .addItem('Freigegebene Antworten senden', 'antwortenSenden')
    .addSeparator()
    .addItem('Meine Restaurants anzeigen', 'standorteAnzeigen')
    .addToUi();
}

/** Zeigt, welche Konten und Restaurants das Programm sehen kann. */
function standorteAnzeigen() {
  const accounts = gbpGetAll_('https://mybusinessaccountmanagement.googleapis.com/v1/accounts', 'accounts');
  const lines = [];
  accounts.forEach(acc => {
    lines.push('Konto: ' + (acc.accountName || acc.name) + ' (' + (acc.type || '') + ')');
    let locs = [];
    try {
      locs = gbpGetAll_('https://mybusinessbusinessinformation.googleapis.com/v1/' + acc.name +
        '/locations?readMask=name,title', 'locations');
    } catch (e) { lines.push('   Fehler: ' + e.message); }
    if (!locs.length) lines.push('   (keine Restaurants)');
    locs.forEach(l => {
      let info = '';
      try {
        const grenze = Date.now() - CONFIG.NUR_LETZTE_TAGE * 24 * 60 * 60 * 1000;
        const revs = alleBewertungen_(acc.name + '/' + l.name, grenze);
        const offen = revs.filter(r => !r.reviewReply && new Date(r.createTime).getTime() >= grenze).length;
        info = ' – ' + offen + ' offen (letzte ' + CONFIG.NUR_LETZTE_TAGE + ' Tage)';
      } catch (e) { info = ' – Fehler: ' + e.message; }
      lines.push('   • ' + (l.title || l.name) + info);
    });
  });
  const text = lines.join('\n') || 'Keine Konten gefunden.';
  console.log(text);
  try { SpreadsheetApp.getUi().alert('Meine Restaurants', text, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
}

/** Legt die Tabelle an und startet die Automatik (stündlich holen, alle 10 Min. senden). */
function einrichten() {
  const sheet = getSheet_();
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('bewertungenHolen').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('antwortenSenden').timeBased().everyMinutes(10).create();
  geminiKey_(); // prüft, ob der Schlüssel eingetragen ist
  toast_('Eingerichtet ✅ Neue Bewertungen kommen jetzt automatisch.');
  return sheet;
}

/** Testet nur Gemini – funktioniert schon, bevor Google den API-Zugang freigibt. */
function geminiTesten() {
  const reply = entwurf_({ name: 'Anna', stars: 5, text: 'Super leckeres Essen und sehr nette Bedienung!' });
  console.log('Gemini funktioniert ✅ Beispiel-Antwort:\n' + reply);
  try {
    SpreadsheetApp.getUi().alert('Gemini funktioniert ✅\n\nBeispiel-Antwort:\n\n' + reply);
  } catch (e) { /* im Editor gestartet: Antwort steht im Ausführungsprotokoll */ }
}

/* ---------- Bewertungen holen ---------- */

function bewertungenHolen() {
  const sheet = getSheet_();
  const known = new Set(sheet.getLastRow() > 1
    ? sheet.getRange(2, COL.ID, sheet.getLastRow() - 1, 1).getValues().map(r => r[0])
    : []);
  let added = 0;
  const grenze = Date.now() - CONFIG.NUR_LETZTE_TAGE * 24 * 60 * 60 * 1000;

  const start = Date.now();
  const fehler = [];

  for (const location of alleStandorte_()) {
    if (added >= CONFIG.MAX_NEW_PER_RUN || Date.now() - start > 4 * 60 * 1000) break;
    let reviews = [];
    try {
      reviews = alleBewertungen_(location.path, grenze);
    } catch (e) {
      fehler.push(location.title + ': ' + e.message);
      console.log('Fehler bei ' + location.title + ': ' + e.message);
      continue; // andere Restaurants trotzdem bearbeiten
    }
    for (const review of reviews) {
      if (added >= CONFIG.MAX_NEW_PER_RUN || Date.now() - start > 4 * 60 * 1000) break;
      if (review.reviewReply || known.has(review.name)) continue;
      if (new Date(review.createTime).getTime() < grenze) continue; // zu alt

      const info = {
        name: (review.reviewer && review.reviewer.displayName) || 'Gast',
        stars: STARS[review.starRating] || 0,
        text: review.comment || '',
      };
      let reply = '', status = 'Wartet auf Freigabe', auto = false;
      try {
        reply = entwurf_(info);
        if (info.stars >= CONFIG.AUTO_FREIGABE_AB_STERNEN) { auto = true; status = 'Automatisch freigegeben'; }
      } catch (e) { status = 'KI-Fehler: ' + e.message; }

      sheet.appendRow([new Date(review.createTime), '⭐'.repeat(info.stars), info.name, info.text,
        reply, auto, status, review.name, location.title]);
      sheet.getRange(sheet.getLastRow(), COL.APPROVE).insertCheckboxes();
      known.add(review.name);
      added++;
    }
  }
  const neu = wartendeNeuSchreiben_(sheet);
  toast_(((added || neu) ? (added + neu) + ' Antwort(en) erstellt und freigegeben.' : 'Keine neuen Bewertungen.') +
    (fehler.length ? ' Fehler: ' + fehler.join(' | ') : ''));
  if (added || neu) antwortenSenden(); // automatisch freigegebene sofort veröffentlichen
}

/** Alte Entwürfe, die noch auf Freigabe warten, neu schreiben und automatisch freigeben. */
function wartendeNeuSchreiben_(sheet) {
  const n = sheet.getLastRow() - 1;
  if (n < 1) return 0;
  const rows = sheet.getRange(2, 1, n, HEADERS.length).getValues();
  let count = 0;
  for (let i = 0; i < rows.length && count < CONFIG.MAX_NEW_PER_RUN; i++) {
    const row = rows[i];
    const status = String(row[COL.STATUS - 1]);
    if (row[COL.APPROVE - 1] === true) continue;
    if (!(status.indexOf('Wartet') === 0 || status.indexOf('KI-Fehler') === 0)) continue;
    const stars = String(row[COL.STARS - 1]).split('⭐').length - 1;
    if (stars < CONFIG.AUTO_FREIGABE_AB_STERNEN) continue;
    let reply;
    try {
      reply = entwurf_({ name: row[COL.NAME - 1] || 'Gast', stars: stars, text: row[COL.TEXT - 1] || '' });
    } catch (e) { continue; }
    const r = i + 2;
    sheet.getRange(r, COL.REPLY).setValue(reply);
    sheet.getRange(r, COL.APPROVE).setValue(true);
    sheet.getRange(r, COL.STATUS).setValue('Automatisch freigegeben');
    count++;
  }
  return count;
}

function alleStandorte_() {
  const accounts = gbpGetAll_('https://mybusinessaccountmanagement.googleapis.com/v1/accounts', 'accounts');
  const result = [];
  accounts.forEach(acc => {
    const locs = gbpGetAll_('https://mybusinessbusinessinformation.googleapis.com/v1/' + acc.name +
      '/locations?readMask=name,title', 'locations');
    // v4-Bewertungs-API erwartet "accounts/X/locations/Y"
    locs.forEach(l => result.push({ path: acc.name + '/' + l.name, title: l.title || '' }));
  });
  return result;
}

/** Neueste Bewertungen zuerst; hört auf zu blättern, sobald sie älter als die Grenze sind. */
function alleBewertungen_(locationPath, grenze) {
  const url = 'https://mybusiness.googleapis.com/v4/' + locationPath + '/reviews?pageSize=50&orderBy=updateTime%20desc';
  let items = [], token = '';
  do {
    const data = gbpFetch_(url + (token ? '&pageToken=' + token : ''));
    const page = data.reviews || [];
    items = items.concat(page);
    token = data.nextPageToken || '';
    const letzte = page[page.length - 1];
    if (grenze && letzte && new Date(letzte.updateTime || letzte.createTime).getTime() < grenze) break;
  } while (token);
  return items;
}

/* ---------- Antworten senden ---------- */

function antwortenSenden() {
  const sheet = getSheet_();
  const n = sheet.getLastRow() - 1;
  if (n < 1) return;
  const rows = sheet.getRange(2, 1, n, HEADERS.length).getValues();
  let sent = 0;

  rows.forEach((row, i) => {
    const approved = row[COL.APPROVE - 1] === true;
    const status = String(row[COL.STATUS - 1]);
    const reply = String(row[COL.REPLY - 1]).trim();
    if (!approved || status.indexOf('Gesendet') === 0 || !reply) return;

    const statusCell = sheet.getRange(i + 2, COL.STATUS);
    try {
      gbpFetch_('https://mybusiness.googleapis.com/v4/' + row[COL.ID - 1] + '/reply', 'put', { comment: reply });
      statusCell.setValue('Gesendet ✅ ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy HH:mm'));
      sent++;
    } catch (e) {
      statusCell.setValue('Fehler: ' + e.message);
    }
  });
  if (sent) toast_(sent + ' Antwort(en) bei Google veröffentlicht.');
}

/* ---------- Gemini ---------- */

function entwurf_(r) {
  const original = originalText_(r.text);
  const prompt = [
    'Du bist der Inhaber eines Restaurants und beantwortest eine Google-Bewertung.',
    'SPRACHE (sehr wichtig):',
    '- Erkenne die Sprache des Bewertungstextes.',
    '- Deutsch -> antworte auf Deutsch. Englisch -> auf Englisch. Spanisch -> auf Spanisch.',
    '- Jede andere Sprache (z. B. Chinesisch, Koreanisch, Französisch, Russisch) -> antworte auf Englisch.',
    '- Kein Text (nur Sterne) -> antworte auf Deutsch.',
    'Regeln:',
    '- Freundlich, persönlich, 2–4 Sätze, keine Floskeln, keine Hashtags.',
    '- Sprich den Gast IMMER mit seinem Namen an (Vorname, sonst der angezeigte Name).',
    '- Bei 1–2 Sternen: professionell und aufrichtig entschuldigen, konkret auf die Kritik eingehen,',
    '  nicht streiten, keine Ausreden. Sagen, dass wir die Rückmeldung ernst nehmen und intern mit dem Team besprechen.',
    '  KEINE Einladung zu einem persönlichen Gespräch, KEINE Bitte um Kontaktaufnahme (keine E-Mail, kein Anruf, keine Nachricht).',
    '  Nichts versprechen, was nicht sicher ist (keine Gutscheine).',
    '- Bei 3 Sternen: danken, Lob aufgreifen, Kritik kurz und ehrlich ansprechen.',
    '- Bei 4–5 Sternen: herzlich bedanken, auf Erwähntes eingehen, zum Wiederkommen einladen.',
    '- Nenne NIEMALS einen Restaurantnamen (auch nicht in der Unterschrift).',
    '- Erfinde keine Fakten über das Restaurant (keine Telefonnummern, Namen, Angebote).',
    '- Unterschreibe mit "' + CONFIG.SIGNATURE + '", übersetzt in die Antwortsprache.',
    '- Gib NUR den Antworttext aus.',
    '',
    'Gast: ' + r.name,
    'Sterne: ' + r.stars + ' von 5',
    'Bewertungstext: ' + (original || '(kein Text, nur Sterne)'),
  ].join('\n');

  return geminiFrage_(prompt);
}

/** Fragt Gemini; bei Überlastung (429/500/503) neuer Versuch und Ersatz-Modell. */
function geminiFrage_(prompt) {
  const start = Date.now();
  const secs = () => Math.round((Date.now() - start) / 1000);
  let lastError = 'unbekannt';
  for (const model of CONFIG.GEMINI_MODELS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (secs() > CONFIG.GEMINI_MAX_SEKUNDEN) {
        throw new Error('Gemini antwortet gerade nicht (Zeitlimit). Bitte später nochmal. Letzter Fehler: ' + lastError);
      }
      console.log('Gemini: ' + model + ', Versuch ' + attempt + ' (nach ' + secs() + ' s)');
      let res;
      try {
        res = UrlFetchApp.fetch(
          'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
            method: 'post',
            contentType: 'application/json',
            headers: { 'x-goog-api-key': geminiKey_() },
            payload: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { maxOutputTokens: 1024 },
            }),
            muteHttpExceptions: true,
          });
      } catch (e) {
        lastError = 'Verbindung: ' + e.message;
        console.log(lastError);
        continue;
      }
      const code = res.getResponseCode();
      let data = {};
      try { data = JSON.parse(res.getContentText()); } catch (e) {}
      const parts = data.candidates && data.candidates[0].content && data.candidates[0].content.parts;
      if (code === 200 && parts) {
        console.log('Gemini OK: ' + model + ' nach ' + secs() + ' s');
        return parts.map(p => p.text || '').join('').trim();
      }
      lastError = (data.error && data.error.message) || ('HTTP ' + code);
      console.log('Gemini Fehler ' + code + ': ' + lastError);
      if (code === 400 || code === 401 || code === 403) throw new Error(lastError); // z. B. falscher Schlüssel
      if (code === 404) break;                                                      // Modell fehlt -> nächstes
      Utilities.sleep(2000);
    }
  }
  throw new Error('Gemini ist gerade überlastet, bitte später nochmal. (' + lastError + ')');
}

/** Google hängt Übersetzungen an ("(Translated by Google) …" / "(Original) …").
 *  Für die Spracherkennung zählt nur, was der Gast selbst geschrieben hat. */
function originalText_(text) {
  if (!text) return '';
  const o = text.indexOf('(Original)');
  if (o >= 0) return text.slice(o + '(Original)'.length).trim();
  const t = text.indexOf('(Translated by Google)');
  if (t >= 0) return text.slice(0, t).trim();
  return text.trim();
}

function geminiKey_() {
  const key = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!key) throw new Error('GEMINI_API_KEY fehlt: Projekteinstellungen → Skripteigenschaften.');
  return key;
}

/* ---------- Google Business Profile API ---------- */

function gbpFetch_(url, method, body) {
  const opts = {
    method: method || 'get',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  };
  if (body) { opts.contentType = 'application/json'; opts.payload = JSON.stringify(body); }
  const res = UrlFetchApp.fetch(url, opts);
  const text = res.getContentText();
  const data = text ? JSON.parse(text) : {};
  if (res.getResponseCode() >= 300) {
    throw new Error((data.error && data.error.message) || ('HTTP ' + res.getResponseCode()));
  }
  return data;
}

function gbpGetAll_(url, key) {
  let items = [], token = '';
  do {
    const data = gbpFetch_(url + (token ? (url.indexOf('?') < 0 ? '?' : '&') + 'pageToken=' + token : ''));
    items = items.concat(data[key] || []);
    token = data.nextPageToken || '';
  } while (token);
  return items;
}

/* ---------- Hilfen ---------- */

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SHEET_NAME);
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    sheet.setColumnWidth(COL.TEXT, 350);
    sheet.setColumnWidth(COL.REPLY, 400);
    sheet.getRange('D:E').setWrap(true);
    sheet.hideColumns(COL.ID);
  }
  // Ältere Tabellen: Spalte „Restaurant“ nachrüsten
  if (sheet.getRange(1, COL.RESTAURANT).getValue() !== 'Restaurant') {
    sheet.getRange(1, COL.RESTAURANT).setValue('Restaurant').setFontWeight('bold');
  }
  return sheet;
}

function toast_(msg) {
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'Bewertungen', 8); } catch (e) { console.log(msg); }
}
