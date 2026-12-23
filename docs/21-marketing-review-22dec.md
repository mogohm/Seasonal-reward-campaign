# Marketing review of 22 Dec 2026 — N8TH Secret Santa

Sources: the folder `Update22122026/` (brand logo, four final backgrounds) and the marketing review deck
(Google Slides, 12 pages: comments on the screens, answers to the open questions of docs/20, the brief with new
dates). A later chat message from the owner added: the member only types Nickname + phone; the uploaded member
file still carries the ID, and the ID is sent back to the sheet.

Everything below applies to the MOCK campaign `n8th-secret-santa`
(`config/campaign.n8-secret-santa.mock.json`). It is still `mock: true`: production activation stays blocked.

## What changed

| Review comment | What was done |
|---|---|
| First screen: remove "Christmas rewards", Natural8Thailand logo centred; other screens: logo in the corner | `brandLogo` = `/themes/christmas-v4/natural8-thailand.webp` (cropped from the supplied PNG). Centred on the first screen, corner elsewhere. The N8 campaign has no small line above the title. |
| First screen: centre everything, remove the coupon part, move details and conditions up | Period, the two eligibility lines and the conditions link are centred under the button. No coupon row. |
| Dates 24 Dec 2026 – 1 Jan 2027 | Opens 24 Dec 00:00, closes after 1 Jan 23:59 (Thai time). Landing text and condition 01 updated. |
| Budget shown as 250K | Headline is now "รวมมูลค่า 250,000฿" (`copy.headline`). |
| Background music, not loud, mute button in the corner | `src/lib/sound.ts`. Music starts with the first tap (browsers do not allow sound earlier). The mute choice is remembered on the device. |
| Sound effects: tapping a box, box opening, coupon opening | Three effects, played over the music. |
| Selection screen: "ไอดีละ 1 สิทธิ์เท่านั้น" instead of "chances left" | `copy.chancesText`. |
| Result: font without loops for the prize value | The value on the coupon uses Kanit like the rest of the site. |
| Result: "Nickname N8" instead of Brand ID | The Nickname row is labelled from `copy.identifierLabel`; the internal ID is not shown to a member who signs in by nickname. |
| Result: button "แจ้งรางวัลกับแอดมิน" → https://lin.ee/rvBRB9Q | `csUrl` + `csUrlConfirmed` + `copy.contactLabel`. Opens in a new tab. Winners only. |
| Result: remove "open next box" | Never shown: one chance per account. |
| Add a no-prize result screen | Already there; it now uses the ten lines from the deck. |
| New backgrounds | The four files replace the same-named files in `public/themes/christmas-v4/`; the previous ones are kept in `reference/update-22122026/`. |
| "Not found" message + contact button + conditions button | One message for every failed check: "ไม่พบข้อมูลสมาชิก โปรดติดต่อแอดมิน" plus the case hint, with "ติดต่อแอดมิน" (LINE link) and "อ่านเงื่อนไขอีกครั้ง". |
| Came back after playing: show the old coupon, contact button, different top line | "คุณได้เข้าร่วมกิจกรรมนี้แล้ว" above the earlier result; winners also get the contact button. |
| Verify with Nickname N8 + phone (confirmed) | Unchanged. |
| Rates adjustable at any time; big prizes locked to "how many today" | Admin → Rewards: weight, release day and per-day limit can be edited while the campaign runs (versioned, audited). The 100,000 and 20,000 prizes now also carry a per-day limit of 1. |
| 100,000 prize on 31 Dec (deck table) | Release day moved from 30 Dec to 31 Dec. |
| Prizes should last until 1 Jan; refusal lines are in the deck | When no prize can go out (not released yet, today's limit reached, all gone) the draw is a normal "no prize" and uses the chance. See "Rule change" below. |
| Sheet: no need to restrict; also keep an own CSV backup | Every draw is queued for the sheet in the same transaction and sent after the answer. CSV backup: Admin → Winners → "ดาวน์โหลด CSV สำรอง" (same five columns). |
| Accept page: use the text of the conditions slide | The six lines of the slide. One privacy sentence stays under them (see "Still open"). |

## Rule change: draws when no prize is available

The handover rule is "no eligible pool = no deduction". For campaigns with the `TO_NO_REWARD` policy (only N8)
this is now: if at least one prize is configured but none can go out right now, the draw gives "no prize" and the
chance is used. Reason: with release days and daily limits there are hours of every day in which no prize is
available; stopping the draw would lock every member out until midnight. Condition 05 on the accept page says a
draw may give no prize and still counts. Stock can still never go below zero and no prize is given past its limit.
A campaign with no prize configured at all (set-up error) still stops without using the chance, and every other
campaign keeps the original rule.

## Collection sheet

The website does not hold a Google login. The sheet owner adds a small script to the sheet and publishes it as a
web app; the server gets that address and a shared secret.

1. In the sheet: Extensions → Apps Script, paste the script below, set `SECRET` to a random text of 24+ characters.
2. Deploy → New deployment → Web app → Execute as "Me", access "Anyone". Copy the `/exec` address.
3. On the server set `SHEET_WEBHOOK_URL` (the address) and `SHEET_WEBHOOK_SECRET` (the same text). Only
   `https://script.google.com/...` addresses are accepted.

```js
const SECRET = 'put-a-long-random-text-here';
function doPost(e) {
  const body = JSON.parse(e.postData.contents);
  if (body.secret !== SECRET) return out({ ok: false });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const store = PropertiesService.getScriptProperties();
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    body.rows.forEach(function (r) {
      if (store.getProperty(r.reference)) return;      // already stored: a repeated delivery adds nothing
      sheet.appendRow(r.cells);                         // date-time, Brand ID, phone, nickname, prize (baht)
      store.setProperty(r.reference, '1');
    });
  } finally { lock.releaseLock(); }
  return out({ ok: true });
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
```

Behaviour on the website side: nothing is sent while the two settings are empty (rows wait in `sheet_outbox`);
a failed send keeps the row and stores only a short reason (`HTTP_500`, `TIMEOUT`, …); Admin → Winners shows
waiting / sent counts and has "ส่งแถวที่ค้างลงชีตตอนนี้". The database is the record; the sheet is a copy.

The script above has not been run against the real sheet (no access to it): only the website side is tested.

## Still open

- **The sheet is readable by anyone with the link** and will hold member phone numbers. Marketing answered that
  restricting it is not needed. This is recorded as their decision; it should be confirmed by whoever owns
  customer-data policy before real members are loaded.
- **"รวมมูลค่า 250,000฿" on the first screen** follows the review ("ลงงบเป็น 250K"), while the brief table says the
  total is not told to customers. Wording ("รวมมูลค่า") is mine. Confirm both.
- **Condition 01** in the deck still reads "25–31 ธันวาคม 2026"; it was changed to the new dates to match the
  instruction on the same deck. Confirm.
- **Privacy sentence** on the accept page: the deck has none. One line is kept ("เบอร์โทรศัพท์และ Nickname N8
  ใช้เพื่อยืนยันสิทธิ์…") because the site collects phone numbers and activation requires a privacy notice.
- **Music.** No track was supplied, so the music is a synthesised music-box version of the public-domain carol
  "We Wish You a Merry Christmas". A supplied licensed track can replace it.
- **Logo legibility.** The supplied logo is silver/white; on the cream sky it is readable but soft. A darker
  version would read better.
- **Big prizes are still by chance.** A per-day limit caps how many may go out; it does not force one out. With
  the briefed rate the 100,000 prize may stay unclaimed. To make it certain, raise its weight on 31 Dec in
  Admin → Rewards, or ask for a "must be given by" rule.
- **Internal demo (port 3200)** still shows the generic mock campaign (it does get the new backgrounds, the sound
  and the centred first screen).

## Feedback #2 (23 Dec 2026, deck page 14; picture in `reference/update-23122026/`)

| Comment | Done as |
|---|---|
| Black logo; two-line version on every page | `brandLogo` = black one-line logo (first screen, centred); new setting `brandLogoCompact` = black stacked logo in the corner of every other screen. Files from the linked "Black Logo.zip". |
| Number 1,000,000, large and bold | `copy.headline` = "รวมมูลค่า 1,000,000฿"; the amount inside a headline is now drawn large on its own line. |
| (red cross on "N8TH" in the title) | Read as "remove N8TH": new `copy.landingTitle` = "SECRET SANTA". **Interpretation, not stated in words** — delete `landingTitle` to get "N8TH SECRET SANTA" back. |
| Remove the line "ฉบับที่ … ข้อความตัวอย่าง" under the terms | New setting `hideTermsVersion`. The version is still stored with every acceptance; the "ข้อมูลตัวอย่าง" badge in the header stays while the campaign is mock. |
| No-prize result: no member box | New setting `hideNoRewardDetails`: the no-prize screen is the message and the home button only (no nickname / phone / reference). |
| Winner: remove "ครั้งที่ 1" | "ครั้งที่ N" is shown only to a member who has more than one chance. |

Still open from this round:
- **"1,000,000฿" is not the prize budget** (the brief's own table totals 250,000฿ and says the total is not told to
  customers). Shown as instructed; whoever approves the campaign should confirm the claim before it goes live.
- A no-prize member no longer sees a reference number, so support must look them up by phone number.

## Member data received 23 Dec 2026 ("Data for Christmas")

Only the structure was read (headers, row counts, value shapes); nothing was imported, copied or committed.
12 files, about 1.35 million deposit transactions (Jan–Nov 2026). Columns: `createdAt, username (phone), amount,
bankAccountNumber, bankCode, verifyMethod, systemBankAccountNum, targetBank, checkStr`; the November CSV has
`Player Username (phone), Player ID, Player User ID` instead. **No file has an N8 Nickname column, and only the
November file has an ID.** The campaign verifies by phone + N8 Nickname, so this data cannot be imported as it is.
The import screen takes a member list (ID, phone, nickname), not transaction logs; it also must not receive bank
account numbers. Decision needed: see docs/05.

## Feedback #3 (deck pages 15–17, implemented 23 Dec 2026)

| Comment | Implementation |
|---|---|
| "Secret Santa" on one line; move all text up so it does not cover the tree | Landing title is one line (`.cs-headline[data-words='1']`), tighter text block; checked at 390×844: the amount ends above the tree star |
| Long black logo, centred, on every screen | `logoCentered: true` — the wide `brandLogo` is centred on all screens; the stacked corner logo is no longer used by this campaign |
| Coupon: "N8TH SANTA GIFT", "P$ 200 บาท" on one line, credit note inside the coupon | `copy.couponTitle`; with it the coupon shows title, `name value unit` on one line and `copy.creditNote` ("เครดิตจะเข้าบัญชีในวันที่ 6 ม.ค. 2027") |
| Remove the line "คุณได้รับ P$ มูลค่า … บาท" | `copy.rewardLine: null` |
| No-prize: one sentence under the thank-you title | `copy.noRewardSub` = "กล่องของขวัญนี้บรรจุคำอวยพรจากซานต้า" |
| No-prize messages: only these seven | `copy.noRewardMessages` replaced by the seven lines of the slide |
| Red cross on the "ข้อมูลตัวอย่าง" badge and on the bottom disclosure line | Not removed in code: both appear only while a campaign is flagged MOCK (the badge) or has a disclosure text. The real campaign has no disclosure text, and the badge disappears when the approver clears the MOCK flag. The test campaign keeps both on purpose |

Same day, from the project owner: the verify screen asks for **Nickname N8 and phone**; both are stored, but only the
phone decides eligibility (`collectNickname: true`, see docs/22).
