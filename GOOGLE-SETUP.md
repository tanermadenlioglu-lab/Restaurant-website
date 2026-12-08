# Google-Unternehmensprofil mit der Website verbinden

Die Website zeigt automatisch an:
- **Sterne-Bewertung und Anzahl der Google-Bewertungen** (im Bereich „Testimonials“)
- **die neuesten Google-Rezensionen** mit Name, Foto und Datum (bis zu 5, so viele liefert Google)
- Buttons **„Bewertung schreiben“** und **„Alle Bewertungen auf Google“**
- eine **Google-Maps-Karte** im Kontaktbereich

Du musst nur die Datei `js/google-config.js` ausfüllen.

## Schritt 1: Place-ID deines Restaurants finden
1. Öffne https://developers.google.com/maps/documentation/places/web-service/place-id
2. Gib im Kartenfeld den Namen deines Restaurants ein und wähle es aus.
3. Kopiere die angezeigte **Place ID** (beginnt meist mit `ChIJ…`).
4. Trage sie in `js/google-config.js` bei `placeId` ein.

Damit funktioniert schon der Button **„Bewertung schreiben“**.

## Schritt 2: Karte (kostenlos, ohne Schlüssel)
Trage bei `mapQuery` Name und Adresse ein, z. B. `"Restaurant Muster, Hauptstraße 1, 10115 Berlin"`.

## Schritt 3: API-Schlüssel für die Bewertungen
1. Öffne https://console.cloud.google.com und melde dich mit deinem Google-Konto an.
2. Lege ein neues Projekt an (z. B. „Restaurant-Website“).
3. Unter **Abrechnung** ein Rechnungskonto verknüpfen. Google verlangt das, für eine
   kleine Website bleibst du normalerweise im kostenlosen monatlichen Kontingent.
   Tipp: unter „Budgets & Benachrichtigungen“ ein Budget von z. B. 5 € mit Warnung anlegen.
4. **APIs & Dienste → Bibliothek**: aktiviere **Maps JavaScript API** und **Places API (New)**.
5. **APIs & Dienste → Anmeldedaten → Anmeldedaten erstellen → API-Schlüssel**.
6. Schlüssel **unbedingt einschränken** (der Schlüssel ist im Website-Code sichtbar):
   - Anwendungseinschränkung: **Websites**, deine Domain eintragen, z. B.
     `https://dein-restaurant.de/*` und `https://*.dein-restaurant.de/*`
   - API-Einschränkung: nur **Maps JavaScript API** und **Places API (New)**
7. Schlüssel in `js/google-config.js` bei `apiKey` eintragen.

## Fertig, Beispiel
```js
window.GOOGLE_BUSINESS = {
	apiKey: "AIza...dein-schluessel",
	placeId: "ChIJ...deine-place-id",
	mapQuery: "Restaurant Muster, Hauptstraße 1, 10115 Berlin",
	language: "de"
};
```

Solange nichts eingetragen ist, zeigt die Seite weiter die Beispieltexte.

## Hinweise
- Die Bewertungen werden live von Google geladen. Neue Rezensionen erscheinen automatisch.
- Google liefert höchstens 5 Rezensionen und wählt sie selbst aus („relevanteste“).
- Lokal (Datei im Browser geöffnet) funktionieren die Bewertungen nicht, wenn der Schlüssel
  auf deine Domain eingeschränkt ist. Erst auf der echten Website testen.
- Auf Bewertungen **antworten** oder Beiträge veröffentlichen geht damit nicht. Dafür ist ein
  Verwaltungsprogramm wie OpenGMB oder die Google-Business-App da.
