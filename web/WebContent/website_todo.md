# Website TODO - Features to Implement

1. Watch 3 YouTube videos all the way through, get a free PDF.

## Catalog (`catalog.html`) — Genre images (2026-12-26)
**TODO:** Create custom artwork / emblem images for each of the catalog genres (Classical, Early, Romantic, Country, Folk, Jazz, Popular, Film Score, World, Traditional, Holiday, Theory, Technique, Ear Training, MP3 Audio, etc.) to match the dark 17th-century Mozart manuscript theme.

## Catalog (`catalog.html`) — Make card elements more clickable (2026-12-26)
**TODO:** Make more elements on each catalog card interactive:
- **Clickable thumbnail** (`.preview-screen` / `.live-preview`) that opens the listing on Sheet Music Direct (or the direct purchase page when applicable), matching the card's primary CTA link.
- **Clickable filter tags & difficulty badges** (`.category-tag` and `.difficulty`) on each card so visitors can click a genre/tag/difficulty while browsing to immediately switch the active catalog filter to that category.

## NoteSmith live on the site — ask brother (2026-11-29; rebranded 2026-12-18)
**TODO:** Get help from brother (pro programmer) to put **NoteSmith** (formerly XML MIDI Manipulator) **live** on the public site, not only the downloadable Client zip / LAN Flask on the laptop.

- Site is **static S3 + CloudFront**; NoteSmith is a **Flask + music21 (+ ffmpeg for short video)** app. Those do not run inside S3 — need a real backend or a tunnel to a always-on host.
- Friend originally set up AWS; ownership / how the account, bucket, and CloudFront distribution are wired is unclear — walk through with brother (and friend if needed) before changing infra.
- Options to discuss: Cloudflare Tunnel / small VPS / container on the same AWS account; keep Client zip as offline fallback; optional simple auth so random uploads cannot burn CPU.
- LAN reference today: `creator-tools/midi_manipulator_lan_server.py` (local Wi‑Fi); do not treat that as production.
- Public download (2026-12-18): `creator-tools/NoteSmith.zip` — current NoteSmith UI + engines. Homepage / creator-downloads / signals now say NoteSmith.

## Domain / site URL — maybe rename (open question)
**TODO (decide later, no rush):** Revisit whether the public URL should stay a personal name (`brianstreckfus.com`) or become a product/brand domain.

- Site started as resume/bio and has morphed into music tools, catalog, improv practice, signals, creator downloads, etc.
- **Personal name:** can feel egotistical; also builds trust (self-help / teacher / solo-creator brands often work that way).
- **Brand / product name:** clearer “what is this,” easier to sell tools/MP3s without making everything “about me”; migration cost (DNS, CloudFront, Stripe success URLs, OAuth keys, sitemap, old links).
- Do not rename casually — inventory every place the domain is hard-coded (Stripe, Google API key referrers, Cloudflare Worker, email, catalog links) before any cutover.

## MP3 Downloads — memorable track names
**TODO:** Rename Rap May 2026 / Reggae / beat catalog titles to more memorable names (current labels like “Rap 1 — May 2026” and “Reggae 1 D minor” are placeholders). Update `mp3-downloads-data.json` titles (and filenames/ids only if needed for Stripe + URLs).

## MP3 Downloads — filename has no key (2026-11-01)
**TODO:** 31 of 177 tracks have no musical key in the MP3 filename, the title, or the JSON `key` field. The practice lab lists them as “Key not in the name” and cannot open a matching scale. Put the key in the title (and the filename if it will not break a Stripe link).

Shorthand the parser does not treat as a key: `c-sharp-harm`, `c-sharp-harm-2` (“Harm”, not “harmonic”), and `shoegaze-reggae-2-am7-fm7` (Am7–Fm7 chord symbols).

The other filenames with no key at all:

- Rap: `gritty-rap-90-bpm`, `rap-1-may-2026` through `rap-12-may-2026`
- 60s rock: `title-painted-sky-won-t-sit-still`, `title-painted-sky-won-t-sit-still-2`
- Ambient: `untitled`
- Lydian: `0-keyboard`, `1-synth`, `2-woodwinds`
- Shoegaze reggae: `reggae-bossa-v1`, `reggae-bossa-v2`, `shoegaze-reggae-2-am7-fm7-2`, `shoegaze-reggae`, `shoegaze-reggae-v3`, `shoegaze-reggae-v4`, `shoegaze-reggae-v5`, `should-be-a-song-v3-shoegaze`, `should-be-a-song-v4`

## MP3 Downloads — Reggae Stripe Payment Links
**TODO:** Create Stripe Payment Links for all Reggae collection tracks and paste `buy.stripe.com` URLs into `mp3-downloads-data.json` (`collection: "reggae"`). Success URLs use `?track=<id>&from=mp3&paid=true` (see DIRECT_AUDIO_SALES.md).

## MP3 Downloads — teacher / dev unlock
**Done (convenience gate):** `improv-practice.html?dev=<secret>` unlocks full MP3 download buttons for lesson prep (sessionStorage; also works on `audio-purchase.html`). Secret lives in `script/mp3-downloads.js` + `audio-purchase.html`. Not real DRM — change secret if it leaks.

**Full MP3s:** kebab-case files under `web/WebContent/audio/fulldownloads/` (paired with `audio/previews/*-60s.mp3` since 2026-11-03). Tracked in git (private repo) so `master` deploys to S3. Teacher + Stripe both use those paths.

**Catalog tail (2026-09-28):** Last file in `fulldownloads` / last JSON row = **Choro 4** (`choro-4-f-minor-c-phrygian`). Next work = export next MP3 → both audio folders → new `mp3-downloads-data.json` entry → Stripe Payment Link.

## Improv Practice — YouTube picture-in-picture (2026-11-05)
**TODO:** On `mp3-downloads.html`, play a YouTube video (lesson or jam-along) in a small floating player, so it keeps playing while someone picks a key, reads the scale chart, or scrolls to Browse MP3s.

- A page cannot force a YouTube embed into the browser's own picture-in-picture. The embed is a cross-origin iframe, and that call only works on a `<video>` the page owns.
- **Works everywhere:** a fixed corner mini player (CSS `position: fixed`, drag or snap to a corner, close button) that holds the same `youtube-nocookie.com` iframe. Shrinks when the user scrolls.
- **Chrome / Edge desktop:** Document Picture-in-Picture (`documentPictureInPicture.requestWindow()`) can move the iframe into a real always-on-top window. Feature-detect it and fall back to the corner player.
- **iPhone Safari:** true PiP only works on native `<video>`; YouTube's own PiP needs the YouTube app (often Premium). Use the corner player there.
- Sideways phones: the screen is already tight (menu button, chart, one-row player at the bottom). The mini player must not cover the key and genre boxes or the bottom player; hide it or keep it to one corner of the chart.
- Pick which videos: per key or genre (for example a lesson for the selected scale), or one fixed jam video to start.

**Status (2026-11-07):** Built in `mp3-downloads.html` as a draggable corner mini player with YouTube search (uses the public key in `script/index.js`; restrict that key to brianstreckfus.com in Google Cloud). Not committed or deployed yet.

## Chat assistant — train it on more of the catalog (2026-11-08)
**TODO:** The Cloudflare Worker (`Desktop/trading-assistant/worker2.js`, live as `trading-assistant.brianstreckfus.workers.dev`) now runs `@cf/openai/gpt-oss-120b`. It has no training of its own; it only knows the catalog through `catalog-data.json`, which the pages search and send with each question (up to 40 matches with Sheet Music Direct links). That list is a few months old and was made quickly, so answers are only as good as it is.

- Songs inside books are invisible. "Do you have Greensleeves?" says no, but it is in *The Essential Beginner's Guitar Songbook*. Add each book's song list (title, composer, book link) to `catalog-data.json`.
- Older entries get skipped. 9 Bach items exist, but it only listed the 3 newer ones with "Bach" in the title and a URL. Fill in missing `sheet_music_direct_url` and composer names on the old rows (e.g. "Minuet BWV 114", "Cello Suite no 3 Bourree 1").
- Refresh the list against the current Sheet Music Direct storefront and remove dead or duplicate rows.
- If simple keyword matching stops being enough (typos, "something sad for beginners"), look at Cloudflare Vectorize / AutoRAG for meaning-based search instead of fine-tuning. Workers AI cannot fine-tune gpt-oss.
- The chat windows on `index.html`, `catalog.html`, and `signals.html` print plain text, so the new model's **bold** shows as `**asterisks**`. Render basic markdown there.
- Old Worker code before the model switch: `Desktop/trading-assistant/worker_live_backup_2026-11-08.js`.

## Landing page — AI chat bot (2026-11-05)
**TODO:** A small chat box on `index.html` that answers music questions. Test question: **"What key is Metallica – Nothing Else Matters in?"** (Expected: E minor.)

- The site is static S3 + CloudFront, so there is no server for this. It needs a small backend (AWS Lambda + API Gateway on the same AWS account, or a Cloudflare Worker) that holds the AI API key. **Never put the API key in page JavaScript.**
- Ground the answers in the site's own material where it can: song key → link to Improv Practice with that key already picked (`improv-practice.html?key=E%20minor`), the free scale PDFs, sheet music in `catalog-data.json`, and the MP3 catalog in `mp3-downloads-data.json`.
- Give keys, chord names, and scales. **Do not** paste lyrics or full tabs of copyrighted songs.
- Rate-limit per visitor and cap monthly spend so a bot cannot run up the AI bill. Show a short "AI answers can be wrong" line.
- Keys can be ambiguous (relative major/minor, capo, tuned-down recordings). The answer should say so when it is not clear.

## 🔄 Subscription Section (For signals.html)

**Status:** Ready to implement when Stripe account is set up

**Location:** Add between "Old Signals" and "Backtest Performance" sections

**Code to add:**

```html
<div class="subscription-section" style="margin: 60px 0; padding: 40px; background: linear-gradient(135deg, rgba(241, 207, 171, 0.1) 0%, rgba(76, 175, 80, 0.1) 100%); border-radius: 16px; border: 2px solid rgba(241, 207, 171, 0.3); text-align: center;">
	<div style="display: inline-block; background: #4caf50; color: white; padding: 8px 20px; border-radius: 20px; font-size: 14px; font-weight: bold; margin-bottom: 20px;">
		🎉 LIMITED TIME: 7-DAY FREE TRIAL
	</div>
	
	<h2 style="color: var(--primary-color); font-size: 36px; margin-bottom: 15px;">Upgrade to Premium Signals</h2>
	
	<p style="color: rgba(255, 255, 255, 0.8); font-size: 18px; max-width: 700px; margin: 0 auto 30px; line-height: 1.6;">
		Get full access to our algorithmic trading signals with real-time alerts, advanced indicators, and exclusive analysis.
	</p>
	
	<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 20px; max-width: 900px; margin: 30px auto;">
		<div style="padding: 20px; background: rgba(0, 0, 0, 0.3); border-radius: 8px;">
			<div style="font-size: 32px; margin-bottom: 10px;">📊</div>
			<div style="color: rgba(255, 255, 255, 0.9); font-weight: bold;">100+ Indicators</div>
			<div style="color: rgba(255, 255, 255, 0.6); font-size: 14px;">Comprehensive analysis</div>
		</div>
		<div style="padding: 20px; background: rgba(0, 0, 0, 0.3); border-radius: 8px;">
			<div style="font-size: 32px; margin-bottom: 10px;">🔔</div>
			<div style="color: rgba(255, 255, 255, 0.9); font-weight: bold;">Real-Time Alerts</div>
			<div style="color: rgba(255, 255, 255, 0.6); font-size: 14px;">Never miss a signal</div>
		</div>
		<div style="padding: 20px; background: rgba(0, 0, 0, 0.3); border-radius: 8px;">
			<div style="font-size: 32px; margin-bottom: 10px;">📈</div>
			<div style="color: rgba(255, 255, 255, 0.9); font-weight: bold;">Crypto & Stocks</div>
			<div style="color: rgba(255, 255, 255, 0.6); font-size: 14px;">Multiple markets</div>
		</div>
		<div style="padding: 20px; background: rgba(0, 0, 0, 0.3); border-radius: 8px;">
			<div style="font-size: 32px; margin-bottom: 10px;">✅</div>
			<div style="color: rgba(255, 255, 255, 0.9); font-weight: bold;">Cancel Anytime</div>
			<div style="color: rgba(255, 255, 255, 0.6); font-size: 14px;">No commitment</div>
		</div>
	</div>
	
	<div style="margin: 40px 0;">
		<div style="font-size: 48px; font-weight: bold; color: var(--primary-color); margin-bottom: 10px;">
			$19.99<span style="font-size: 24px; color: rgba(255, 255, 255, 0.6);">/month</span>
		</div>
		<div style="color: rgba(255, 255, 255, 0.7); font-size: 16px; margin-bottom: 30px;">
			7 days FREE • No card required • Then $19.99/month
		</div>
		
		<button onclick="startFreeTrial()" style="background: linear-gradient(135deg, #4caf50 0%, #45a049 100%); color: white; border: none; padding: 20px 50px; border-radius: 50px; font-size: 20px; font-weight: bold; cursor: pointer; box-shadow: 0 8px 24px rgba(76, 175, 80, 0.4); transition: all 0.3s ease; margin-bottom: 15px;" onmouseover="this.style.transform='translateY(-2px) scale(1.05)'; this.style.boxShadow='0 12px 32px rgba(76, 175, 80, 0.5)'" onmouseout="this.style.transform='translateY(0) scale(1)'; this.style.boxShadow='0 8px 24px rgba(76, 175, 80, 0.4)'">
			🚀 Start Free Trial - No Card Needed
		</button>
		
		<div style="color: rgba(255, 255, 255, 0.5); font-size: 14px;">
			✓ No credit card required • ✓ Full access for 7 days • ✓ Cancel anytime
		</div>
	</div>
	
	<div style="margin-top: 30px; padding-top: 30px; border-top: 1px solid rgba(255, 255, 255, 0.1);">
		<div style="color: rgba(255, 255, 255, 0.6); font-size: 14px; margin-bottom: 10px;">
			💳 Secure payments powered by Stripe • 🔒 Your data is encrypted
		</div>
	</div>
</div>
```

**JavaScript for subscription (also in signals.html at bottom):**

```javascript
// ========================================
// SUBSCRIPTION / FREE TRIAL FUNCTIONALITY
// ========================================

// Initialize Stripe (replace with your publishable key)
const stripe = Stripe('pk_test_YOUR_PUBLISHABLE_KEY_HERE');

async function startFreeTrial() {
	try {
		// Call your backend to create Stripe Checkout Session with free trial
		const response = await fetch('/api/create-checkout-session', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({
				productType: 'subscription',
				priceId: 'price_YOUR_SUBSCRIPTION_PRICE_ID', // Create in Stripe Dashboard
				trial_days: 7  // 7-day free trial
			})
		});
		
		if (!response.ok) {
			throw new Error('Failed to create checkout session');
		}
		
		const session = await response.json();
		
		// Redirect to Stripe Checkout
		const result = await stripe.redirectToCheckout({
			sessionId: session.id
		});
		
		if (result.error) {
			alert(result.error.message);
		}
	} catch (error) {
		console.error('Error:', error);
		alert('Unable to start free trial. Please try again or contact support.');
	}
}
```

---

## 📋 Implementation Checklist

When ready to add subscriptions:

1. [ ] Set up Stripe account
2. [ ] Get publishable key (pk_test_... or pk_live_...)
3. [ ] Create subscription product in Stripe Dashboard
4. [ ] Copy Price ID (price_...)
5. [ ] Replace placeholder keys in JavaScript
6. [ ] Copy HTML from above and paste into signals.html
7. [ ] Uncomment the JavaScript at bottom of signals.html
8. [ ] Test with Stripe test card: 4242 4242 4242 4242
9. [ ] Launch! 🚀

---

## 📚 Related Files

- `STRIPE_SETUP_GUIDE.md` - Complete Stripe setup instructions
- `NO_CARD_FREE_TRIAL_GUIDE.md` - Free trial implementation strategies  
- `stripe_payments.py` - Backend payment API (needs to be running)
- `shop.html` - Full shop page (optional, may not need)

---

## 💡 Notes

- Free trial is set to 7 days (can be changed)
- "No card required" messaging (can require card if preferred)
- Subscription can be monthly or yearly (create both in Stripe)
- Consider tiered pricing: $14.99, $24.99, $49.99

