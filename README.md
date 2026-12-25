# MyLedger

Free, open source personal accounting for iPhone, Android and computers. Record what you spend and earn, see it by day, week, month or
year, and keep a copy of everything wherever you choose.

There is no sign-up, no adverts and no tracking, and nobody but you holds your records.

## What it does

- **Entries:** expenses, income and transfers, with category, account, date, payee and note. UPI and internet banking
  payments come out of the bank account they use. Search across all of them.
- **Accounts:** cash, bank, credit card or other, each with an opening balance and a running balance.
- **Reports:** daily, weekly, monthly and annual, with opening and closing balances, category totals and the full list
  of entries. The year can start in any month, such as April for an April to March financial year.
- **Charts:** spending over the last seven days on the first screen, and in each report, bars for income and expenses, a
  line for the balance and ranked bars for categories. Every chart can also be read as a table.
- **Backup:** each person chooses where theirs go: a phone, PC or cloud drive folder, their own server, or email. Nothing is
  chosen for them, and they can change it at any time.
- **Email:** any report opens as a text email addressed to you. A picture of the charts with a spreadsheet goes through the
  phone's share sheet, or is saved on a computer.
- **Several people:** each person has a separate, encrypted book with their own PIN and email, on a shared phone or on
  their own.
- **Offline:** everything works without a connection once the app is installed.

## Put it on a phone or computer

MyLedger is a web app, so it needs no app store account. Each device keeps its own records, and they do not update each
other. To move yours, make a backup on one and choose **Restore from a backup** on the other.

**Android, Windows, Mac and Linux:** open the app's address in Chrome or Edge and press **Install on this phone** or
**Install on this computer**, on the first screen or in Settings. It also works in a browser tab without installing.

**iPhone and iPad:**

1. Open the app's address in Safari.
2. Tap **Share**, which newer versions of Safari keep in the page menu, then **Add to Home Screen**. Leave **Open as Web
   App** on and tap **Add**.
3. Open MyLedger from its new icon and create your account **there**. An iPhone keeps Safari and Home Screen apps apart,
   so records made in Safari do not appear in the installed app.

An iPhone or iPad needs version 16.4 or later.

## How your data is kept

- Records are stored only on the device, encrypted with AES-256. The key is made from the PIN (PBKDF2, 600,000 rounds).
  The person's name is the only part readable without the PIN.
- The PIN cannot be reset. A backup is the way back in, so save one regularly. The app reminds you when changes exist only
  on the device.
- Reports, spreadsheets and ordinary backups are readable by anyone who can open the place you keep them. You can protect
  a backup with a password.
- A PIN keeps out other people who use the device. A short PIN is not strong enough to stop an expert who has copied its
  storage, so keep the device's own passcode or password on.
- Removing the app from an iPhone's Home Screen deletes its records. So does clearing the browser's data for this site.

## Where backups go

Each person picks a place when they create their account, and can change it under **Settings → Backup**.

| Place | By itself? | What happens |
| --- | --- | --- |
| Phone, PC or cloud drive | One tap | You pick the folder. On an iPhone, **Save to Files** offers the phone, iCloud Drive and other apps you have added to Files. On a computer, Chrome and Edge ask for a folder and other browsers use Downloads |
| My server | Yes | A few seconds after each change, while MyLedger is open and online |
| Email | One tap | Through the share sheet, then you press Send |

An iPhone does not let a web app work while it is closed, or write files without a tap. Changes that could not be sent
wait until MyLedger is next open and online.

MyLedger does not connect to anyone's Google, Apple or other account, so whoever hosts it needs no developer account or
keys. A server gets one file a month for each person. Every file is complete, and earlier months are left as they were.
The server's key is kept in the person's encrypted book and is never written into a backup.

### Your own server

`server/backup-server.mjs` is a small server that saves backups as files on a PC or any machine with Node.js. It needs no
installation:

```sh
MYLEDGER_KEY=<a random key of 20 characters or more> node server/backup-server.mjs
```

On Windows PowerShell, set the key first with `$env:MYLEDGER_KEY = "<your key>"`. The optional settings are
`MYLEDGER_FOLDER`, `PORT` (8484) and `MYLEDGER_APP`, the address people open MyLedger from.

It listens only on its own machine, and phones send only to `https://` addresses, so put a reverse proxy or a tunnel with
HTTPS in front of it. Then enter that address and the key under **Settings → Backup → My server**.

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
| `src/storage` | Encryption, accounts on the phone, backup files and the places they go. |
| `src/ui` | The screens. |
| `server` | The optional backup server for your own machine. |
| `tests` | Tests for everything but the screens. |

Money is held in whole minor units (paise, cents), never as decimals.

## Host it for free

MyLedger is a set of plain files with no code running on the site, so any host with HTTPS can serve the contents of
`dist/`. This one is on [Cloudflare Pages](https://pages.cloudflare.com): create a Pages project connected to this
repository, with `npm test && npm run build` as the build command and `dist` as the output directory. The project's name
becomes its address, and every push to `main` is then tested and published.

The privacy policy people see is `public/privacy/index.html`. If you host your own copy, change it to describe yours.

Keep the address the same once people use it. Records belong to the address the app was installed from.

## Licence

[MIT](LICENSE). Titles are set in [Besley](https://github.com/indestructible-type/Besley), under the
[SIL Open Font License](public/besley-licence.txt).
