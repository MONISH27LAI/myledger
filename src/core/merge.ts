import { BookError, type Account, type Book, type Category, type Entry, type Item } from "./book";

/**
 * Brings two copies of one book together. Nobody is asked anything: for each entry,
 * account and category the newest change wins, and a deletion is a change too.
 *
 * Every device runs this on its own, in any order and as often as it likes, and all
 * of them must reach the same book. So the result may depend only on the two copies,
 * never on the clock or on chance.
 */

type Deleted = Map<string, string>;

/** Used where two copies cannot both be right, and beats both without beating a later change by a person. */
const justAfter = (...times: (string | undefined)[]) =>
  new Date(Math.max(0, ...times.map((t) => (t ? Date.parse(t) : 0))) + 1).toISOString();

const facts = (item: object) =>
  JSON.stringify(Object.entries(item).filter(([, value]) => value !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));

function newer<T extends { updatedAt?: string }>(mine: T, theirs: T): T {
  const [a, b] = [mine.updatedAt ?? "", theirs.updatedAt ?? ""];
  if (a !== b) return a > b ? mine : theirs;
  return facts(mine) >= facts(theirs) ? mine : theirs;
}

/** Keeps the order of `mine`, so that nothing counts as a change when nothing is new. */
function mergeItems<T extends Item>(mine: T[], theirs: T[], deleted: Deleted): { kept: T[]; gone: Map<string, T> } {
  const others = new Map(theirs.map((item) => [item.id, item]));
  const all = mine.map((item) => {
    const other = others.get(item.id);
    others.delete(item.id);
    return other ? newer(item, other) : item;
  });
  const kept: T[] = [];
  const gone = new Map<string, T>();
  for (const item of [...all, ...others.values()]) {
    const at = deleted.get(item.id);
    if (at !== undefined && at >= (item.updatedAt ?? "")) gone.set(item.id, item);
    else {
      deleted.delete(item.id);
      kept.push(item);
    }
  }
  return { kept, gone };
}

/** One device deleted something that the other then used. It stays, hidden from new entries. */
function bringBack<T extends Item & { archived?: boolean }>(
  { kept, gone }: { kept: T[]; gone: Map<string, T> },
  id: string,
  deleted: Deleted,
  archived: boolean,
): void {
  const item = gone.get(id);
  if (!item) return;
  const { archived: _, ...rest } = item;
  kept.push({ ...rest, ...(archived && { archived }), updatedAt: justAfter(item.updatedAt, deleted.get(id)) } as T);
  gone.delete(id);
  deleted.delete(id);
}

/** Each device may have hidden a different one, which would leave nothing to choose. */
function keepOneInUse<T extends Item & { archived?: boolean }>(list: { kept: T[]; gone: Map<string, T> }, deleted: Deleted, fits: (item: T) => boolean): void {
  if (list.kept.some((item) => fits(item) && !item.archived)) return;
  const first = (items: Iterable<T>) => [...items].filter(fits).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  const hidden = first(list.kept);
  if (hidden) {
    const { archived: _, ...rest } = hidden;
    list.kept[list.kept.indexOf(hidden)] = { ...rest, updatedAt: justAfter(hidden.updatedAt) } as T;
  } else {
    const lost = first(list.gone.values());
    if (lost) bringBack(list, lost.id, deleted, false);
  }
}

const sameName = (a: { name: string }, b: { name: string }) => a.name.toLowerCase() === b.name.toLowerCase();

/** Two categories with one name become one, and their entries move to it. */
function joinCategories(categories: Category[], entries: Entry[], deleted: Deleted): { categories: Category[]; entries: Entry[] } {
  const moved = new Map<string, string>();
  let result = categories;
  for (const keep of categories) {
    const twins = categories.filter((c) => c.kind === keep.kind && sameName(c, keep));
    if (twins.length < 2 || twins.some((c) => c.id < keep.id)) continue;
    for (const twin of twins) {
      if (twin === keep) continue;
      moved.set(twin.id, keep.id);
      deleted.set(twin.id, justAfter(twin.updatedAt));
    }
    if (keep.archived && twins.some((c) => !c.archived)) {
      const { archived: _, ...rest } = keep;
      result = result.map((c) => (c === keep ? { ...rest, updatedAt: justAfter(keep.updatedAt) } : c));
    }
  }
  if (!moved.size) return { categories, entries };
  return {
    categories: result.filter((c) => !moved.has(c.id)),
    entries: entries.map((e) => {
      const categoryId = e.categoryId && moved.get(e.categoryId);
      return categoryId ? { ...e, categoryId, updatedAt: justAfter(e.updatedAt) } : e;
    }),
  };
}

/** Accounts hold balances, so two with one name are kept apart for the person to sort out. */
function nameApart(accounts: Account[]): Account[] {
  const first = (a: Account) => !accounts.some((b) => b.id < a.id && sameName(a, b));
  if (accounts.every(first)) return accounts;
  const taken = new Set(accounts.map((a) => a.name.toLowerCase()));
  const renamed = new Map<string, Account>();
  for (const a of accounts.filter((a) => !first(a)).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    let n = 2;
    while (taken.has(`${a.name} (${n})`.toLowerCase())) n++;
    const name = `${a.name} (${n})`;
    taken.add(name.toLowerCase());
    renamed.set(a.id, { ...a, name, updatedAt: justAfter(a.updatedAt) });
  }
  return accounts.map((a) => renamed.get(a.id) ?? a);
}

const same = <T>(a: T[], b: T[]) => a.length === b.length && a.every((item, i) => item === b[i]);

/** Returns `mine` itself when `theirs` holds nothing new. */
export function mergeBooks(mine: Book, theirs: Book): Book {
  if (mine.id !== theirs.id || mine.settings.currency !== theirs.settings.currency) {
    throw new BookError("These are two different ledgers.");
  }
  const deleted: Deleted = new Map(Object.entries(mine.deleted));
  for (const [id, at] of Object.entries(theirs.deleted)) {
    if (at > (deleted.get(id) ?? "")) deleted.set(id, at);
  }
  const merged = mergeItems(mine.entries, theirs.entries, deleted).kept;
  const accountList = mergeItems(mine.accounts, theirs.accounts, deleted);
  const categoryList = mergeItems(mine.categories, theirs.categories, deleted);
  for (const e of merged) {
    for (const id of [e.accountId, e.toAccountId]) if (id) bringBack(accountList, id, deleted, true);
    if (e.categoryId) bringBack(categoryList, e.categoryId, deleted, true);
  }
  keepOneInUse(accountList, deleted, () => true);
  for (const kind of ["expense", "income"]) keepOneInUse(categoryList, deleted, (c) => c.kind === kind);
  const accounts = nameApart(accountList.kept);
  const { categories, entries } = joinCategories(categoryList.kept, merged, deleted);

  const { autoLockMinutes } = mine.settings;
  const about = (book: Book) => ({ ...book.settings, autoLockMinutes, updatedAt: book.settingsAt });
  const [ours, others] = [about(mine), about(theirs)];
  const takeSettings = newer(ours, others) === others;
  const known = Object.entries(mine.deleted);

  if (
    !takeSettings &&
    mine.categorySet >= theirs.categorySet &&
    same(accounts, mine.accounts) &&
    same(categories, mine.categories) &&
    same(entries, mine.entries) &&
    known.length === deleted.size &&
    known.every(([id, at]) => deleted.get(id) === at)
  ) {
    return mine;
  }
  return {
    ...mine,
    ...(takeSettings && { settings: { ...theirs.settings, autoLockMinutes }, settingsAt: theirs.settingsAt }),
    categorySet: Math.max(mine.categorySet, theirs.categorySet),
    accounts,
    categories,
    entries,
    deleted: Object.fromEntries(deleted),
  };
}

/**
 * Adds a book that was started separately to one that is already shared. Accounts
 * with the same name and type are taken to be the same account, with the shared
 * book's opening balance, because adding the two would count that money twice.
 */
export function joinBooks(mine: Book, shared: Book): Book {
  if (mine.settings.currency !== shared.settings.currency) {
    throw new BookError(
      `This ledger is in ${mine.settings.currency} and that one is in ${shared.settings.currency}, so they cannot be combined.`,
    );
  }
  const here = new Set(mine.accounts.map((a) => a.id));
  const there = new Set(shared.accounts.map((a) => a.id));
  const becomes = new Map<string, string>();
  for (const a of mine.accounts) {
    const match = !there.has(a.id) && shared.accounts.find((b) => !here.has(b.id) && b.kind === a.kind && sameName(a, b));
    if (match) becomes.set(a.id, match.id);
  }
  const { autoLockMinutes } = mine.settings;
  return mergeBooks(
    {
      ...mine,
      id: shared.id,
      settings: { ...shared.settings, autoLockMinutes },
      settingsAt: shared.settingsAt,
      accounts: mine.accounts.filter((a) => !becomes.has(a.id)),
      entries: mine.entries.map((e) => {
        const accountId = becomes.get(e.accountId) ?? e.accountId;
        const toAccountId = e.toAccountId && (becomes.get(e.toAccountId) ?? e.toAccountId);
        return accountId === e.accountId && toAccountId === e.toAccountId
          ? e
          : { ...e, accountId, ...(toAccountId && { toAccountId }), updatedAt: justAfter(e.updatedAt) };
      }),
    },
    shared,
  );
}
