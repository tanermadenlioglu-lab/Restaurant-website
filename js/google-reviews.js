/*
 * Lädt Bewertung, Anzahl der Rezensionen und die neuesten Rezensionen
 * deines Google-Unternehmensprofils (Places API) und zeigt sie im Bereich
 * "Testimonials" an. Ist nichts konfiguriert, bleiben die Beispieltexte stehen.
 */
(function () {
	var cfg = window.GOOGLE_BUSINESS || {};

	function stars(rating) {
		var full = Math.round(rating || 0), s = "";
		for (var i = 1; i <= 5; i++) s += i <= full ? "★" : "☆";
		return s;
	}

	function el(tag, cls, text) {
		var e = document.createElement(tag);
		if (cls) e.className = cls;
		if (text != null) e.textContent = text;
		return e;
	}

	function writeReviewUrl() {
		return "https://search.google.com/local/writereview?placeid=" + encodeURIComponent(cfg.placeId);
	}

	/* Karte im Kontaktbereich (ohne API-Schlüssel nutzbar) */
	function renderMap() {
		var box = document.getElementById("googleMap");
		if (!box || !cfg.mapQuery) return;
		var iframe = document.createElement("iframe");
		iframe.src = "https://www.google.com/maps?q=" + encodeURIComponent(cfg.mapQuery) + "&output=embed";
		iframe.loading = "lazy";
		iframe.referrerPolicy = "no-referrer-when-downgrade";
		iframe.title = "Google Maps";
		box.appendChild(iframe);
		box.hidden = false;
	}

	/* Bewertungen über die Places API */
	window.initGoogleReviews = async function () {
		try {
			var lib = await google.maps.importLibrary("places");
			var place = new lib.Place({ id: cfg.placeId, requestedLanguage: cfg.language || "de" });
			await place.fetchFields({
				fields: ["displayName", "rating", "userRatingCount", "reviews", "googleMapsURI"]
			});
			renderReviews(place);
		} catch (err) {
			console.warn("Google-Bewertungen konnten nicht geladen werden:", err);
		}
	};

	function renderReviews(place) {
		var reviews = (place.reviews || []).filter(function (r) { return r.text; });
		if (!reviews.length) return;

		var summary = document.getElementById("googleRatingSummary");
		if (summary) {
			summary.textContent = "";
			summary.appendChild(el("span", "googleStars", stars(place.rating)));
			summary.appendChild(document.createTextNode(
				" " + (place.rating || 0).toFixed(1).replace(".", ",") +
				" von 5 – " + (place.userRatingCount || 0) + " Bewertungen auf Google"));
		}

		var content = document.getElementById("reviewsContent");
		content.textContent = "";
		reviews.slice(0, 6).forEach(function (r) {
			var a = r.authorAttribution || {};
			var box = el("div", "box");

			var imgBx = el("div", "imgBx");
			var img = document.createElement("img");
			img.src = a.photoURI || "img/testi1.jpg";
			img.alt = a.displayName || "";
			img.referrerPolicy = "no-referrer";
			imgBx.appendChild(img);

			var text = el("div", "text");
			text.appendChild(el("div", "googleStars", stars(r.rating)));
			text.appendChild(el("p", null, r.text));
			var name = el("h3");
			if (a.uri) {
				var link = el("a", null, a.displayName || "Google-Nutzer");
				link.href = a.uri; link.target = "_blank"; link.rel = "noopener";
				name.appendChild(link);
			} else {
				name.textContent = a.displayName || "Google-Nutzer";
			}
			text.appendChild(name);
			text.appendChild(el("small", "reviewDate", r.relativePublishTimeDescription || ""));

			box.appendChild(imgBx);
			box.appendChild(text);
			content.appendChild(box);
		});

		var actions = document.getElementById("googleReviewActions");
		if (actions) {
			document.getElementById("writeReviewBtn").href = writeReviewUrl();
			if (place.googleMapsURI) document.getElementById("allReviewsBtn").href = place.googleMapsURI;
			actions.hidden = false;
		}
	}

	function loadMapsApi() {
		var s = document.createElement("script");
		s.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(cfg.apiKey) +
			"&loading=async&libraries=places&language=" + encodeURIComponent(cfg.language || "de") +
			"&callback=initGoogleReviews";
		s.async = true;
		document.head.appendChild(s);
	}

	document.addEventListener("DOMContentLoaded", function () {
		renderMap();
		if (cfg.placeId) {
			var btn = document.getElementById("writeReviewBtn");
			if (btn) { btn.href = writeReviewUrl(); document.getElementById("googleReviewActions").hidden = false; }
		}
		if (cfg.apiKey && cfg.placeId) loadMapsApi();
	});
})();
