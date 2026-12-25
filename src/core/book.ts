import { isISODate, type CalendarSettings, type ISODate } from "./dates";
import { isCurrency, MAX_MINOR } from "./money";

export type EntryType = "expense" | "income" | "transfer";
export type CategoryKind = "expense" | "income";
export type AccountKind = "cash" | "bank" | "card" | "other";

/** Ways to pay straight from a bank account. The money still leaves that account. */
export const METHODS = { upi: "UPI", netbanking: "Internet banking" } as const;
export type Method = keyof typeof METHODS;

/** Everything a person can change on one device while another device is changing it too. */
export interface Item {
  id: string;
  /** When it last changed, which decides between two versions. Missing on things from before syncing. */
  updatedAt?: string;
}

export interface Account extends Item {
  name: string;
  kind: AccountKind;
  /** Balance before the first entry, in minor units. Negative for money owed. */
  opening: number;
  archived?: boolean;
}

export interface Category extends Item {
  name: string;
  kind: CategoryKind;
  archived?: boolean;
}

export interface Entry extends Item {
  type: EntryType;
  date: ISODate;
  /** Always positive, in minor units. The type says which way it moves. */
  amount: number;
  accountId: string;
  /** Transfers only */
  toAccountId?: string;
  /** Income and expenses only */
  categoryId?: string;
  /** Income and expenses only, when it went through one of these */
  method?: Method;
  payee: string;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface Settings extends CalendarSettings {
  name: string;
  email: string;
  currency: string;
  autoLockMinutes: number;
}

/** Where a person can keep backups. Google Drive and a server need no tap once connected. */
export const BACKUP_PLACES = ["drive", "file", "server", "email"] as const;
export type BackupPlace = (typeof BACKUP_PLACES)[number];

/** Holds keys to other services, so it is saved with the book but never put in a backup. */
export interface BackupPlan {
  /** Missing until the person chooses. Nothing decides for them where their records go. */
  to?: BackupPlace;
  /** Locks automatic backups. Without one they are readable, like the emailed ones. */
  password?: string;
  /** Also keeps this person's devices in step */
  drive?: { refreshToken: string };
  server?: { url: string; key: string };
}

/** This device's own copy in Google Drive. Only this device writes to it. */
export interface SyncState {
  device: string;
  fileId?: string;
  /** Fingerprint of what the copy holds, so an unchanged book is not sent again */
  sent?: string;
}

/** Everything one person owns. Each person has their own book. */
export interface Book {
  version: 1;
  /** The same on every device that holds this book */
  id: string;
  settings: Settings;
  settingsAt?: string;
  accounts: Account[];
  categories: Category[];
  /** Which ready-made categories this book has been given, see NEWER_CATEGORIES */
  categorySet: number;
  entries: Entry[];
  /** When things were deleted, by id, so another device does not bring them back */
  deleted: Record<string, string>;
  lastBackupAt: string | null;
  /** Entries added, edited or deleted since the last backup file was made */
  changesSinceBackup: number;
  backup: BackupPlan;
  sync?: SyncState;
}

export type EntryDraft = Omit<Entry, "id" | "createdAt" | "updatedAt">;

/** Longest text accepted, both when typing and when reading a backup */
export const LIMITS = { name: 60, payee: 120, note: 1000 } as const;

export class BookError extends Error {}

/** The last of each kind stays last when more are added. */
const FIRST_CATEGORIES = {
  expense: [
    "Groceries", "Eating out", "Transport", "Housing", "Bills & utilities", "Health",
    "Education", "Shopping", "Entertainment", "Gifts & donations", "Other expense",
  ],
  income: ["Salary", "Business", "Interest", "Gifts received", "Other income"],
} as const;
const NEWER_CATEGORIES = {
  expense: [
    "Fuel", "Travel", "Mobile & internet", "Subscriptions", "Clothing", "Personal care",
    "Family & children", "Insurance", "Loan repayments", "Repairs", "Taxes & fees",
  ],
  income: ["Bonus", "Freelance", "Rent received", "Refunds", "Pension"],
} as const;
export type ReadyCategory = (typeof FIRST_CATEGORIES | typeof NEWER_CATEGORIES)[CategoryKind][number];
const CATEGORY_SET = 2;

/**
 * Given once to each book, so a category someone then deletes does not come back.
 * The ids are fixed, so two devices that each add them end up with one of each.
 */
function addNewerCategories(categories: Category[]): Category[] {
  const result = [...categories];
  for (const kind of ["expense", "income"] as const) {
    const taken = new Set(categories.filter((c) => c.kind === kind).map((c) => c.name.toLowerCase()));
    const added = NEWER_CATEGORIES[kind]
      .filter((name) => !taken.has(name.toLowerCase()))
      .map((name): Category => ({ id: `ready-${kind}-${name.toLowerCase().replace(/[^a-z]+/g, "-")}`, name, kind }));
    const last = result.findIndex((c) => c.kind === kind && c.name === FIRST_CATEGORIES[kind].at(-1));
    result.splice(last < 0 ? result.length : last, 0, ...added);
  }
  return result;
}

export const newId = (): string => crypto.randomUUID();

/** Later than the version it replaces even where the clock is slow, so the newest change always counts. */
function stamp(previous: string | undefined, now: Date): string {
  const before = previous ? Date.parse(previous) : 0;
  return new Date(Math.max(now.getTime(), before + 1)).toISOString();
}

export function isEmail(value: string): boolean {
  return /^[^\s@,;:<>()"?&]+@[^\s@,;:<>()"?&]+\.[^\s@,;:<>()"?&]+$/.test(value) && value.length <= 254;
}

export function createBook(input: { name: string; email: string; currency: string }): Book {
  const name = checkName([], input.name);
  const email = input.email.trim();
  if (!isEmail(email)) throw new BookError("Enter a valid email address.");
  if (!isCurrency(input.currency)) throw new BookError("Choose a currency.");
  return {
    version: 1,
    id: newId(),
    settings: {
      name,
      email,
      currency: input.currency,
      weekStart: 1,
      yearStartMonth: 1,
      autoLockMinutes: 5,
    },
    accounts: [
      { id: newId(), name: "Cash", kind: "cash", opening: 0 },
      { id: newId(), name: "Bank", kind: "bank", opening: 0 },
    ],
    categories: addNewerCategories(
      (["expense", "income"] as const).flatMap((kind) =>
        FIRST_CATEGORIES[kind].map((name) => ({ id: newId(), name, kind })),
      ),
    ),
    categorySet: CATEGORY_SET,
    entries: [],
    deleted: {},
    lastBackupAt: null,
    changesSinceBackup: 0,
    backup: {},
  };
}

/** Throws a message fit to show the person when the entry does not add up. */
function checkEntry(book: Pick<Book, "accounts" | "categories">, draft: EntryDraft): void {
  if (!Number.isSafeInteger(draft.amount) || draft.amount <= 0 || draft.amount > MAX_MINOR) {
    throw new BookError("Enter an amount greater than zero.");
  }
  if (!isISODate(draft.date)) throw new BookError("Choose a valid date.");
  if (draft.payee.length > LIMITS.payee) throw new BookError("Shorten the name of who it was for.");
  if (draft.note.length > LIMITS.note) throw new BookError("Shorten the note.");
  if (!book.accounts.some((a) => a.id === draft.accountId)) {
    throw new BookError("Choose an account.");
  }
  if (draft.type === "transfer") {
    if (!book.accounts.some((a) => a.id === draft.toAccountId)) {
      throw new BookError("Choose the account the money goes to.");
    }
    if (draft.toAccountId === draft.accountId) {
      throw new BookError("Choose two different accounts for a transfer.");
    }
  } else if (!book.categories.some((c) => c.id === draft.categoryId && c.kind === draft.type)) {
    throw new BookError("Choose a category.");
  }
  if (draft.method !== undefined && !Object.hasOwn(METHODS, draft.method)) {
    throw new BookError("Choose how it was paid.");
  }
}

function tidy(draft: EntryDraft): EntryDraft {
  const base = {
    type: draft.type,
    date: draft.date,
    amount: draft.amount,
    accountId: draft.accountId,
    payee: draft.payee.trim(),
    note: draft.note.trim(),
  };
  return draft.type === "transfer"
    ? { ...base, toAccountId: draft.toAccountId }
    : { ...base, categoryId: draft.categoryId, ...(draft.method !== undefined && { method: draft.method }) };
}

export function saveEntry(book: Book, draft: EntryDraft, id?: string, now = new Date()): Book {
  checkEntry(book, draft);
  const existing = id ? book.entries.find((e) => e.id === id) : undefined;
  if (id && !existing) throw new BookError("This entry no longer exists.");
  const entry: Entry = {
    ...tidy(draft),
    id: existing?.id ?? newId(),
    createdAt: existing?.createdAt ?? now.toISOString(),
    updatedAt: stamp(existing?.updatedAt, now),
  };
  return {
    ...book,
    entries: existing
      ? book.entries.map((e) => (e.id === entry.id ? entry : e))
      : [...book.entries, entry],
    changesSinceBackup: book.changesSinceBackup + 1,
  };
}

const markDeleted = (book: Book, item: Item, now: Date) => ({ ...book.deleted, [item.id]: stamp(item.updatedAt, now) });

export function deleteEntry(book: Book, id: string, now = new Date()): Book {
  const entry = book.entries.find((e) => e.id === id);
  if (!entry) return book;
  return {
    ...book,
    entries: book.entries.filter((e) => e !== entry),
    deleted: markDeleted(book, entry, now),
    changesSinceBackup: book.changesSinceBackup + 1,
  };
}

function checkName(items: { id: string; name: string }[], name: string, id?: string): string {
  const clean = name.trim();
  if (!clean) throw new BookError("Enter a name.");
  if (clean.length > LIMITS.name) throw new BookError("Use a shorter name.");
  if (items.some((i) => i.id !== id && i.name.toLowerCase() === clean.toLowerCase())) {
    throw new BookError(`You already have "${clean}".`);
  }
  return clean;
}

export function saveAccount(book: Book, input: Omit<Account, keyof Item>, id?: string, now = new Date()): Book {
  const name = checkName(book.accounts, input.name, id);
  if (!Number.isSafeInteger(input.opening)) throw new BookError("Enter a valid opening balance.");
  const existing = book.accounts.find((a) => a.id === id);
  if (id && !existing) throw new BookError("This account no longer exists.");
  const account: Account = { ...input, name, id: id ?? newId(), updatedAt: stamp(existing?.updatedAt, now) };
  return {
    ...book,
    accounts: id
      ? book.accounts.map((a) => (a.id === id ? account : a))
      : [...book.accounts, account],
    changesSinceBackup: book.changesSinceBackup + 1,
  };
}

export function isAccountUsed(book: Book, id: string): boolean {
  return book.entries.some((e) => e.accountId === id || e.toAccountId === id);
}

/**
 * Removes an unused account. One with entries is only hidden from new entries,
 * because deleting it would silently change every past report.
 */
export function removeAccount(book: Book, id: string, now = new Date()): Book {
  const account = book.accounts.find((a) => a.id === id);
  if (!account) return book;
  if (book.accounts.filter((a) => !a.archived && a.id !== id).length === 0) {
    throw new BookError("Keep at least one account.");
  }
  const used = isAccountUsed(book, id);
  return {
    ...book,
    accounts: used
      ? book.accounts.map((a) => (a === account ? { ...a, archived: true, updatedAt: stamp(a.updatedAt, now) } : a))
      : book.accounts.filter((a) => a !== account),
    deleted: used ? book.deleted : markDeleted(book, account, now),
    changesSinceBackup: book.changesSinceBackup + 1,
  };
}

export function saveCategory(book: Book, input: Omit<Category, keyof Item>, id?: string, now = new Date()): Book {
  const name = checkName(
    book.categories.filter((c) => c.kind === input.kind),
    input.name,
    id,
  );
  const existing = book.categories.find((c) => c.id === id);
  if (id && !existing) throw new BookError("This category no longer exists.");
  const category: Category = { ...input, name, id: id ?? newId(), updatedAt: stamp(existing?.updatedAt, now) };
  return {
    ...book,
    categories: id
      ? book.categories.map((c) => (c.id === id ? category : c))
      : [...book.categories, category],
    changesSinceBackup: book.changesSinceBackup + 1,
  };
}

export function removeCategory(book: Book, id: string, now = new Date()): Book {
  const category = book.categories.find((c) => c.id === id);
  if (!category) return book;
  if (!book.categories.some((c) => c.kind === category.kind && !c.archived && c.id !== id)) {
    throw new BookError(`Keep at least one ${category.kind} category.`);
  }
  const used = book.entries.some((e) => e.categoryId === id);
  return {
    ...book,
    categories: used
      ? book.categories.map((c) => (c === category ? { ...c, archived: true, updatedAt: stamp(c.updatedAt, now) } : c))
      : book.categories.filter((c) => c !== category),
    deleted: used ? book.deleted : markDeleted(book, category, now),
    changesSinceBackup: book.changesSinceBackup + 1,
  };
}

export function saveSettings(book: Book, change: Partial<Omit<Settings, "currency">>, now = new Date()): Book {
  const settings = { ...book.settings, ...change };
  settings.name = checkName([], settings.name);
  settings.email = settings.email.trim();
  if (!isEmail(settings.email)) throw new BookError("Enter a valid email address.");
  // How soon to lock suits one device, not the person, so it is never sent to another.
  if (Object.keys(change).every((key) => key === "autoLockMinutes")) return { ...book, settings };
  return {
    ...book,
    settings,
    settingsAt: stamp(book.settingsAt, now),
    changesSinceBackup: book.changesSinceBackup + 1,
  };
}

export function markBackedUp(book: Book, at: string, changesIncluded: number): Book {
  return {
    ...book,
    lastBackupAt: at,
    // Anything entered while the share sheet was open is still not backed up.
    changesSinceBackup: Math.max(0, book.changesSinceBackup - changesIncluded),
  };
}

export function isAutomatic({ to, drive, server }: BackupPlan): boolean {
  return to === "drive" ? Boolean(drive) : to === "server" && Boolean(server);
}

export function planBackup(book: Book, change: Partial<BackupPlan>): Book {
  const backup = { ...book.backup, ...change };
  // Nothing has reached a new place yet, so the whole book counts as waiting.
  const waiting = isAutomatic(backup) ? Math.max(1, book.changesSinceBackup) : book.changesSinceBackup;
  return { ...book, backup, changesSinceBackup: waiting };
}

/** "UPI (Bank)", or just the account when there is nothing more to say. */
export function paidThrough(entry: Entry, accountName: string): string {
  return entry.method ? `${METHODS[entry.method]} (${accountName})` : accountName;
}

/** Balance of each account at the end of the given day. */
export function balancesAt(book: Book, date: ISODate): Map<string, number> {
  const balances = new Map(book.accounts.map((a) => [a.id, a.opening]));
  const add = (id: string, amount: number) => balances.set(id, (balances.get(id) ?? 0) + amount);
  for (const entry of book.entries) {
    if (entry.date > date) continue;
    if (entry.type === "income") add(entry.accountId, entry.amount);
    else add(entry.accountId, -entry.amount);
    if (entry.type === "transfer") add(entry.toAccountId!, entry.amount);
  }
  return balances;
}

export function sum(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

// ---------------------------------------------------------------------------
// Reading a book from a file. The file came by email, so trust none of it.

type Raw = Record<string, unknown>;

function record(value: unknown, what: string): Raw {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new BookError(`This backup is damaged: ${what} is missing.`);
  }
  return value as Raw;
}

function list(value: unknown, what: string): Raw[] {
  if (!Array.isArray(value)) throw new BookError(`This backup is damaged: ${what} are missing.`);
  return value.map((item) => record(item, what));
}

function text(value: unknown, what: string, max = 200): string {
  if (typeof value !== "string" || value.length > max) {
    throw new BookError(`This backup is damaged: ${what} is not readable.`);
  }
  return value;
}

function oneOf<T>(value: unknown, allowed: readonly T[], what: string): T {
  if (!allowed.includes(value as T)) {
    throw new BookError(`This backup is damaged: ${what} is not readable.`);
  }
  return value as T;
}

/** Anything else would break the order that decides between two versions. */
function time(value: unknown): string | undefined {
  return typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Date.parse(value) ? value : undefined;
}

function changed(item: Raw): Pick<Item, "updatedAt"> {
  const updatedAt = time(item.updatedAt);
  return updatedAt ? { updatedAt } : {};
}

function uniqueIds(items: { id: string }[], what: string): void {
  if (new Set(items.map((i) => i.id)).size !== items.length) {
    throw new BookError(`This backup is damaged: ${what} are repeated.`);
  }
}

export function readBook(value: unknown): Book {
  const raw = record(value, "the book");
  if (raw.version !== 1) {
    throw new BookError("This backup was made by a newer version of MyLedger. Update the app first.");
  }
  const s = record(raw.settings, "settings");
  const email = text(s.email, "the email address");
  const currency = s.currency;
  if (!isEmail(email)) throw new BookError("This backup is damaged: the email address is not readable.");
  if (!isCurrency(currency)) throw new BookError("This backup is damaged: the currency is not readable.");

  const settings: Settings = {
    name: checkName([], text(s.name, "the name")),
    email,
    currency,
    weekStart: oneOf(s.weekStart, [0, 1, 6], "the week start"),
    yearStartMonth: oneOf(s.yearStartMonth, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], "the year start"),
    autoLockMinutes: oneOf(s.autoLockMinutes, [1, 5, 15], "the auto-lock time"),
  };

  const accounts = list(raw.accounts, "accounts").map((a): Account => {
    if (!Number.isSafeInteger(a.opening)) {
      throw new BookError("This backup is damaged: an opening balance is not readable.");
    }
    return {
      id: text(a.id, "an account"),
      name: text(a.name, "an account name"),
      kind: oneOf(a.kind, ["cash", "bank", "card", "other"] as const, "an account type"),
      opening: a.opening as number,
      ...(a.archived === true && { archived: true }),
      ...changed(a),
    };
  });
  const categories = list(raw.categories, "categories").map(
    (c): Category => ({
      id: text(c.id, "a category"),
      name: text(c.name, "a category name"),
      kind: oneOf(c.kind, ["expense", "income"] as const, "a category type"),
      ...(c.archived === true && { archived: true }),
      ...changed(c),
    }),
  );
  if (!accounts.some((a) => !a.archived)) {
    throw new BookError("This backup is damaged: accounts are missing.");
  }

  const known = { accounts, categories };
  const entries = list(raw.entries, "entries").map((e): Entry => {
    const draft = tidy({
      type: oneOf(e.type, ["expense", "income", "transfer"] as const, "an entry type"),
      date: text(e.date, "an entry date"),
      amount: e.amount as number,
      accountId: text(e.accountId, "an entry account"),
      toAccountId: e.toAccountId as string | undefined,
      categoryId: e.categoryId as string | undefined,
      method: e.method as Method | undefined,
      payee: text(e.payee, "an entry"),
      note: text(e.note, "an entry note", LIMITS.note),
    });
    try {
      checkEntry(known, draft);
    } catch {
      throw new BookError(`This backup is damaged: the entry dated ${draft.date} does not add up.`);
    }
    return {
      ...draft,
      id: text(e.id, "an entry"),
      createdAt: text(e.createdAt, "an entry"),
      updatedAt: text(e.updatedAt, "an entry"),
    };
  });

  uniqueIds(accounts, "accounts");
  uniqueIds(categories, "categories");
  uniqueIds(entries, "entries");
  const settingsAt = time(raw.settingsAt);
  return {
    version: 1,
    // Older books have no id of their own. Every copy of one still has the same first account.
    id: raw.id === undefined ? accounts[0]!.id : text(raw.id, "the book"),
    settings,
    ...(settingsAt && { settingsAt }),
    accounts,
    categories: Number(raw.categorySet) >= CATEGORY_SET ? categories : addNewerCategories(categories),
    categorySet: CATEGORY_SET,
    entries,
    deleted: Object.fromEntries(
      Object.entries(raw.deleted === undefined ? {} : record(raw.deleted, "the list of deleted items")).filter(([, at]) => time(at)),
    ) as Record<string, string>,
    lastBackupAt: typeof raw.lastBackupAt === "string" ? raw.lastBackupAt : null,
    changesSinceBackup: 0,
    // A file must not be able to choose where someone's records are sent.
    backup: {},
  };
}
