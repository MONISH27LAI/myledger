# Daybook

Free, open source personal accounting for iPhone. Record what you spend and earn, see it by day, week, month or
year, and keep a copy of everything in your own email.

There is no server, no sign-up, no adverts and no tracking.

## What it does

- **Entries:** expenses, income and transfers, with category, account, date, payee and note. Search across all of them.
- **Accounts:** cash, bank, credit card or other, each with an opening balance and a running balance.
- **Reports:** daily, weekly, monthly and annual, with opening and closing balances, category totals and the full list
  of entries. The year can start in any month, such as April for an April to March financial year.
- **Charts:** spending over the last seven days on the first screen, and in each report, bars for income and expenses, a
  line for the balance and ranked bars for categories. Every chart can also be read as a table.
- **Email:** any report opens as a text email addressed to you. A picture of the charts with a spreadsheet, or a full
  backup, goes through the iPhone's share sheet.
- **Several people:** each person has a separate, encrypted book with their own PIN and email, on a shared phone or on
  their own.
- **Offline:** everything works without a connection once the app is installed.

## Put it on an iPhone

Daybook is a web app that installs from Safari, so it needs no App Store account.

1. Open the app's address in Safari.
2. Tap **Share**, which newer versions of Safari keep in the page menu, then **Add to Home Screen**. Leave **Open as Web
   App** on and tap **Add**.
3. Open Daybook from its new icon and create your account **there**. An iPhone keeps Safari and Home Screen apps apart,
   so records made in Safari do not appear in the installed app.

It needs iOS 16.4 or later.

## How your data is kept

- Records are stored only on the phone, encrypted with AES-256. The key is made from the PIN (PBKDF2, 600,000 rounds).
  The person's name is the only part readable without the PIN.
- The PIN cannot be reset. A backup in your email is the way back in, so send one regularly. The app reminds you when
  changes exist only on the phone.
- Nothing is sent by itself. An app without a server cannot email silently, so you tap Send each time.
- Reports, spreadsheets and ordinary backups are readable by anyone who can read your email. You can protect a backup
  with a password.
- A PIN keeps out other people who use the phone. A short PIN is not strong enough to stop an expert who has copied the
  phone's storage, so keep the phone's own passcode on.
- Removing the app from the Home Screen deletes its records.

## Work on it

You need [Node.js](https://nodejs.org) 22.12 or later.

```sh
npm install
npm run dev      # start at http://localhost:5173
npm test         # accounting, storage and backup tests
npm run build    # type-check and build into dist/
npm run preview  # serve the built app, including offline use
```

| Folder | What is in it |
| --- | --- |
| `src/core` | Accounting rules, dates, reports and exports. No screens or browser storage. |
| `src/storage` | Encryption, accounts on the phone and backup files. |
| `src/ui` | The screens. |
| `tests` | Tests for `core` and `storage`. |

Money is held in whole minor units (paise, cents), never as decimals.

## Host it for free

`.github/workflows/deploy.yml` tests, builds and publishes the app to GitHub Pages on every push to `main`. In the
repository, open **Settings → Pages** and set the source to **GitHub Actions**. Any static host with HTTPS also works:
upload the contents of `dist/`.

Keep the address the same once people use it. Records belong to the address the app was installed from.

## Licence

[MIT](LICENSE). Titles are set in [Besley](https://github.com/indestructible-type/Besley), under the
[SIL Open Font License](public/besley-licence.txt).
