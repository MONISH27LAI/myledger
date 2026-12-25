# MyLedger

Free, open source personal accounting for iPhone. Record what you spend and earn, see it by day, week, month or
year, and keep a copy of everything in your own Google Drive or email.

There is no sign-up, no adverts and no tracking, and nobody but you holds your records.

## What it does

- **Entries:** expenses, income and transfers, with category, account, date, payee and note. Search across all of them.
- **Accounts:** cash, bank, credit card or other, each with an opening balance and a running balance.
- **Reports:** daily, weekly, monthly and annual, with opening and closing balances, category totals and the full list
  of entries. The year can start in any month, such as April for an April to March financial year.
- **Charts:** spending over the last seven days on the first screen, and in each report, bars for income and expenses, a
  line for the balance and ranked bars for categories. Every chart can also be read as a table.
- **Backup:** automatic to your own Google Drive, once you connect it. You can choose your phone or PC, your own server, or
  email instead.
- **Email:** any report opens as a text email addressed to you. A picture of the charts with a spreadsheet goes through the
  iPhone's share sheet.
- **Several people:** each person has a separate, encrypted book with their own PIN and email, on a shared phone or on
  their own.
- **Offline:** everything works without a connection once the app is installed.

## Put it on an iPhone

MyLedger is a web app that installs from Safari, so it needs no App Store account.

1. Open the app's address in Safari.
2. Tap **Share**, which newer versions of Safari keep in the page menu, then **Add to Home Screen**. Leave **Open as Web
   App** on and tap **Add**.
3. Open MyLedger from its new icon and create your account **there**. An iPhone keeps Safari and Home Screen apps apart,
   so records made in Safari do not appear in the installed app.

It needs iOS 16.4 or later.

## How your data is kept

- Records are stored only on the phone, encrypted with AES-256. The key is made from the PIN (PBKDF2, 600,000 rounds).
  The person's name is the only part readable without the PIN.
- The PIN cannot be reset. A backup is the way back in, so connect Google Drive or save one regularly. The app reminds you
  when changes exist only on the phone.
- Reports, spreadsheets and ordinary backups are readable by anyone who can open your email or Drive. You can protect a
  backup with a password.
- A PIN keeps out other people who use the phone. A short PIN is not strong enough to stop an expert who has copied the
  phone's storage, so keep the phone's own passcode on.
- Removing the app from the Home Screen deletes its records.

## Where backups go

| Place | By itself? | What happens |
| --- | --- | --- |
| Google Drive | Yes | A few seconds after each change, while MyLedger is open and online |
| My server | Yes | The same, to a server you run |
| Phone or PC | One tap | Save to Files on an iPhone, or to Downloads on a computer |
| Email | One tap | Through the share sheet, then you press Send |

An iPhone does not let a web app work while it is closed, or write files without a tap. Changes that could not be sent
wait until MyLedger is next open and online.

In Google Drive, each person gets one file a month in a folder called **MyLedger backups**. Every file is complete, and
earlier months are left as they were. MyLedger asks Google only for access to files it made itself, and cannot see
anything else in your Drive. The phone sends records straight to Google. MyLedger's site only helps with signing in: it
swaps Google's sign-in codes for keys, and stores nothing. The lasting key is kept in your encrypted book on the phone and
is never written into a backup.

To cut the connection completely, disconnect it in MyLedger and also remove MyLedger from your Google Account's list of
connected apps.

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
npm test         # accounting, storage, backup and sign-in helper tests
npm run build    # type-check and build into dist/
npm run preview  # serve the built app, including offline use
```

| Folder | What is in it |
| --- | --- |
| `src/core` | Accounting rules, dates, reports and exports. No screens or browser storage. |
| `src/storage` | Encryption, accounts on the phone, backup files and the places they go. |
| `src/ui` | The screens. |
| `functions` | The Google sign-in helper, the only code that runs on the site. |
| `server` | The optional backup server for your own machine. |
| `tests` | Tests for everything but the screens. |

Money is held in whole minor units (paise, cents), never as decimals.

## Host it for free

MyLedger is made for [Cloudflare Pages](https://pages.cloudflare.com), which serves the app and runs the sign-in helper.

1. In the Cloudflare dashboard, create a Pages project connected to this repository. The project's name becomes its
   address. Use `npm test && npm run build` as the build command and `dist` as the output directory. Every push to `main`
   is then tested and published.
2. In the [Google Cloud console](https://console.cloud.google.com), create a project and enable the **Google Drive API**.
3. Under **Google Auth platform**, set the app's name and support email, and choose **External** as the audience. Google
   shows that email to everyone who connects. Then choose **Publish app**: while the app is only in testing, Google ends
   each connection after 7 days.
4. Under **Clients**, create a **Web application** client. Its only authorised redirect URI is your address with a slash at
   the end, such as `https://myledgerbook.pages.dev/`.
5. In the Pages project's settings, add `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET` as an encrypted secret. Then deploy
   again, because new values only apply to new deployments. Never commit the secret.

Any other host with HTTPS can serve the contents of `dist/`. Everything works there except Google Drive.

The privacy policy people see is `public/privacy/index.html`. If you host your own copy, change it to describe yours, and
give its address to Google under **Branding**.

Keep the address the same once people use it. Records belong to the address the app was installed from.

## Licence

[MIT](LICENSE). Titles are set in [Besley](https://github.com/indestructible-type/Besley), under the
[SIL Open Font License](public/besley-licence.txt).
