# 22 — Phone-only members (decision of 23 Dec 2026)

Applies to the MOCK campaign `n8th-secret-santa` only.

## What was decided

The member data supplied for the campaign ("Data for Christmas", 23 Dec 2026) is a set of deposit exports. It holds a
phone number per deposit and no N8 Nickname; an ID exists only in the November file. The project owner decided to load
**phone numbers only** as the starting member list. The campaign therefore verifies by the registered mobile alone:
`verifyBy: "PHONE"`.

This replaces "phone + N8 Nickname" (docs/20) for this campaign and is a further exception to the handover rule
"Brand ID + phone on the same customer record". Other campaigns are unchanged (`BRAND_ID` stays the default,
`NICKNAME` still works).

## Risk accepted with this decision

Anyone who knows a member's phone number can open that member's one gift and see the result. Mitigations that remain:
terms acceptance before verify, rate limits per IP / session / phone, one generic error for every failed check, one
chance per phone, and the prize is credited by staff to the member's own account (a screenshot is not proof of claim).
OTP is still not in scope (D09). Production activation stays blocked until the pending decisions are approved.

## How it works

| Part | Behaviour |
|---|---|
| Verify screen | One field: the registered mobile. No ID / nickname field. |
| Verify API | Looks the member up by normalised phone within the campaign. Anything sent as an ID is ignored. Same generic `INVALID_VERIFICATION` for every failure. |
| Member record | `customers.brand_id` is still required and unique, so a phone-only member gets an internal ID `TEL-` + 20 hex characters derived from the phone (SHA-256). Uploading the same phone again gives the same member. The ID is never shown to the customer. |
| Result screen | Phone and reference only (plus the nickname if the record happens to have one). |
| Marketing sheet | The ID column carries the internal `TEL-…` value and the nickname column is empty. |
| Admin import | In the column-mapping step, the ID column can be set to "not in the file (phone only)". Accepted only when the campaign is `PHONE`; any other campaign answers `ID_COLUMN_REQUIRED`. |
| Numeric phone cells | In a `PHONE` campaign a numeric cell of exactly 9 digits starting 6, 8 or 9 is read as a Thai mobile that lost its leading 0. Every other numeric value is still refused (`MOBILE_NUMERIC_CELL`). Other campaigns keep refusing all numeric phone cells. |
| Header suggestion | `username` and `Player Username` are suggested as the phone column. |

## Preparing the files

`scripts/phones-from-deposits.mjs <input folder> <output folder> [rows per file]` reads deposit exports (.xlsx / .csv),
keeps only the phone column of sheets that have one, and writes `phones-NN.csv` files with a single `phone` column
(20,000 rows per file by default — the import limit per upload). Amounts, bank account numbers and all other columns
are dropped and never written. It prints counts only. The output folder must be outside the repository.

Run on the supplied set (23 Dec 2026): 12 files, 1,326,896 deposit rows, 1,326,534 valid phones (87,709 with the
leading 0 restored), 349 rows that are not a Thai mobile, 13 empty → **18,835 unique phones**, one output file.
Nothing from the real files was loaded into the development database or committed.

A synthetic file of the same size (18,835 fabricated numbers) was imported on the disposable test database:
preview 0.3 s, commit 0.8 s.

## Daily upload (21:00)

Admin → ลูกค้าและการนำเข้า → นำเข้าข้อมูล → choose the file → map the phone column, leave the ID column as
"ไม่มีในไฟล์ (ใช้เบอร์โทรอย่างเดียว)" → check the preview → confirm. Phones already in the campaign are counted as
unchanged; only new phones are added, each with the default one chance. Recommended: upload a phone-only file made by
the script, so that bank details never leave the data team's computer. A small daily deposit export can also be
uploaded directly when its first sheet is the data sheet; only the mapped phone column is stored.

## Open points

- Eligibility in the brief is "deposited through Line official at least once since 1 Jan 2026". Every phone in the
  supplied deposit files was taken; the files do not say which channel a deposit came through.
- 349 deposit rows have a username that is not a Thai mobile number; those members are not in the list.
- Two people sharing one phone number count as one member.
- If a nickname / ID list arrives later, it cannot be merged automatically with the phone-only records (the internal
  ID differs); that needs a decision first.

## Update 23 Dec 2026 (later): keep the ID where the data has one

Decision of the project owner: when a phone comes with an account ID, store the pair.

- Only the November export has ID columns (`Player ID`, `Player User ID`); the other eleven files have none.
  `Player ID` (letter + digits) is taken as the account ID — an assumption to confirm; `ID_HEADER` selects another column.
- `scripts/phones-from-deposits.mjs` now writes `phone,id`. An ID is written only when unambiguous (one ID per phone
  and one phone per ID). Result on the supplied set: 18,835 phones, **2,996 with an ID**, 3 phones with several IDs
  and 2 phones sharing one ID left without (never guessed), 15,834 with no ID in the data.
- Import in a `PHONE` campaign: a row with an ID is stored under that ID; a row without one gets the internal
  `TEL-…` ID. Verification is still by phone alone, and the ID is not shown to the customer.
- A phone that is already a member of the campaign under another ID (for example first loaded without an ID) is
  counted as unchanged (`PHONE_ALREADY_MEMBER`): one record per phone, the stored ID is not replaced.

## Update 23 Dec 2026 (evening): the nickname is asked and stored, the phone decides

Decision of the project owner: the customer types Nickname N8 **and** phone. `collectNickname: true` (only meaningful
with `verifyBy: PHONE`):

- The verify screen shows both fields; the nickname may not be empty.
- Eligibility is decided by the phone alone. The nickname is not compared with anything (the member data has none).
- After a successful check the typed nickname is stored on the member record. A member who has not drawn yet may come
  back and correct it; once the draw exists the stored nickname stays, so the result screen, the back office and the
  marketing sheet all carry the same value.
- The nickname is self-declared, not verified: staff must credit the prize to the account bound to the phone, not to
  whatever nickname was typed.

`SETUP_SYNC_CONFIG=1` makes `setup:first-run` / `setup:test-campaign` re-apply wording and display settings from the
config file to a campaign that already exists (versioned, audited; dates, prizes, members, approvals, status untouched).

A click-through TEST campaign (`n8th-secret-santa-test`, 30 fabricated numbers 0600000001–30, about half of the draws
win, no sheet sync, closes at the real start time) is created by `npm run setup:test-campaign`; it refuses to run with
`APP_ENV=production`.

## Adding one member by hand (24 Dec 2026)

Back office → ลูกค้าและการนำเข้า → เพิ่มทีละราย (`POST /api/v1/admin/campaigns/:id/customers`, permission `import.manage`). Phone is required; the ID is optional only in a campaign that verifies by phone. It follows the import rules: it only inserts a new member, and refuses a phone or ID that is already registered (`ALREADY_MEMBER`, `PHONE_ALREADY_MEMBER`, `PHONE_MISMATCH_EXISTING`, `SAME_MOBILE_MULTIPLE_IDS`). A reason is required; the audit entry (`MEMBER_ADDED`) holds no phone number or ID.

## Correcting the ID of an existing member (24 Dec 2026)

Back office → ลูกค้าและการนำเข้า → open the member → แก้ไข ID บัญชี (`PATCH /api/v1/admin/campaigns/:id/customers/:customerId`, permission `eligibility.adjust`). Only the ID changes; phone, chances and results stay. Refused when the ID belongs to another member (`ID_IN_USE`) or the member is also in another campaign (`MEMBER_IN_OTHER_CAMPAIGN`). A reason is required; the audit entry (`MEMBER_ID_CHANGED`) holds masked IDs only. Rows already sent to the marketing sheet keep the old ID.
