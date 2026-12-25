import { describe, expect, it } from "vitest";
import {
  balancesAt, createBook, deleteEntry, readBook, removeAccount, removeCategory, saveAccount, saveCategory, saveEntry, saveSettings,
  type Book, type EntryDraft,
} from "../src/core/book";
import { joinBooks, mergeBooks } from "../src/core/merge";

const T0 = Date.parse("2026-12-01T08:00:00.000Z");
const at = (minutes: number) => new Date(T0 + minutes * 60_000);
const start = (name = "Asha", currency = "INR") => createBook({ name, email: "asha@example.com", currency });

const spend = (book: Book, amount: number, more: Partial<EntryDraft> = {}): EntryDraft => ({
  type: "expense", date: "2026-12-01", amount, payee: "", note: "",
  accountId: book.accounts[0]!.id, categoryId: book.categories.find((c) => c.kind === "expense" && !c.archived)!.id, ...more,
});

/** What a person sees, whatever order a device keeps it in. */
function seen(book: Book) {
  const byId = <T extends { id: string }>(items: T[]) => items.toSorted((a, b) => (a.id < b.id ? -1 : 1));
  const { autoLockMinutes: _, ...settings } = book.settings;
  return {
    settings, settingsAt: book.settingsAt, categorySet: book.categorySet,
    accounts: byId(book.accounts), categories: byId(book.categories), entries: byId(book.entries),
    deleted: Object.entries(book.deleted).sort(([a], [b]) => (a < b ? -1 : 1)),
  };
}

/** Merges both ways round, checks both devices agree and settle, and returns the result. */
function meet(a: Book, b: Book): Book {
  const ab = mergeBooks(a, b);
  const ba = mergeBooks(b, a);
  expect(seen(ab)).toEqual(seen(ba));
  expect(mergeBooks(ab, ba)).toBe(ab);
  expect(mergeBooks(ab, a)).toBe(ab);
  expect(mergeBooks(ab, b)).toBe(ab);
  // It must also survive being saved and read back.
  expect(seen(readBook(JSON.parse(JSON.stringify(ab))))).toEqual(seen(ab));
  return ab;
}

describe("two devices with one book", () => {
  it("keeps new entries from both", () => {
    const base = start();
    const phone = saveEntry(base, spend(base, 100), undefined, at(1));
    const computer = saveEntry(base, spend(base, 250), undefined, at(2));
    const both = meet(phone, computer);
    expect(both.entries.map((e) => e.amount).sort()).toEqual([100, 250]);
    expect(balancesAt(both, "2026-12-31").get(base.accounts[0]!.id)).toBe(-350);
  });

  it("changes nothing when there is nothing new", () => {
    const empty = start();
    const base = saveEntry(empty, spend(empty, 1), undefined, at(1));
    expect(mergeBooks(base, structuredClone(base))).toBe(base);
  });

  it("takes the latest of two edits, even from a device whose clock is behind", () => {
    const first = start();
    const base = saveEntry(first, spend(first, 100), undefined, at(10));
    const id = base.entries[0]!.id;
    const phone = saveEntry(base, spend(base, 200), id, at(20));
    const computer = saveEntry(base, spend(base, 300), id, at(30));
    expect(meet(phone, computer).entries.map((e) => e.amount)).toEqual([300]);
    const slow = saveEntry(phone, spend(base, 400), id, at(0));
    expect(meet(phone, slow).entries.map((e) => e.amount)).toEqual([400]);
  });

  it("settles two edits made at the same instant the same way on both", () => {
    const first = start();
    const base = saveEntry(first, spend(first, 100), undefined, at(1));
    const id = base.entries[0]!.id;
    meet(saveEntry(base, spend(base, 200), id, at(5)), saveEntry(base, spend(base, 300), id, at(5)));
  });

  it("lets a deletion through, unless the entry was changed later", () => {
    const first = start();
    const base = saveEntry(first, spend(first, 100), undefined, at(1));
    const id = base.entries[0]!.id;
    const gone = deleteEntry(base, id, at(10));
    expect(meet(base, gone).entries).toEqual([]);
    expect(meet(saveEntry(base, spend(base, 200), id, at(5)), gone).entries).toEqual([]);
    expect(meet(saveEntry(base, spend(base, 200), id, at(15)), gone).entries.map((e) => e.amount)).toEqual([200]);
  });

  it("says so when something was deleted on the other device while its form was open here", () => {
    const base = saveAccount(start(), { name: "Savings", kind: "bank", opening: 0 }, undefined, at(1));
    const { id } = base.accounts.at(-1)!;
    const here = mergeBooks(base, removeAccount(base, id, at(2)));
    expect(() => saveAccount(here, { name: "Savings 2", kind: "bank", opening: 0 }, id, at(3))).toThrow("no longer exists");
  });

  it("brings back a deleted account or category that the other device had just used", () => {
    const base = saveCategory(saveAccount(start(), { name: "Travel card", kind: "card", opening: 5000 }, undefined, at(1)), { name: "Trips", kind: "expense" }, undefined, at(1));
    const account = base.accounts.find((a) => a.name === "Travel card")!;
    const category = base.categories.find((c) => c.name === "Trips")!;
    const phone = saveEntry(base, spend(base, 700, { accountId: account.id, categoryId: category.id }), undefined, at(5));
    const computer = removeCategory(removeAccount(base, account.id, at(6)), category.id, at(6));
    const both = meet(phone, computer);
    expect(both.accounts.find((a) => a.id === account.id)).toMatchObject({ archived: true, opening: 5000 });
    expect(both.categories.find((c) => c.id === category.id)).toMatchObject({ archived: true });
    expect(both.deleted).toEqual({});
  });

  it("always leaves an account and a category of each kind to choose", () => {
    let base = start();
    while (base.accounts.length > 2) base = removeAccount(base, base.accounts.at(-1)!.id, at(1));
    for (const kind of ["expense", "income"] as const) {
      while (base.categories.filter((c) => c.kind === kind).length > 2) {
        base = removeCategory(base, base.categories.findLast((c) => c.kind === kind)!.id, at(1));
      }
    }
    const pick = (n: number) => (["expense", "income"] as const).reduce(
      (book, kind) => removeCategory(book, base.categories.filter((c) => c.kind === kind)[n]!.id, at(2 + n)),
      removeAccount(base, base.accounts[n]!.id, at(2 + n)),
    );
    const both = meet(pick(0), pick(1));
    expect(both.accounts.filter((a) => !a.archived)).toHaveLength(1);
    expect(new Set(both.categories.filter((c) => !c.archived).map((c) => c.kind)).size).toBe(2);
  });

  it("makes one category of two with the same name, and moves its entries", () => {
    const base = start();
    const add = (minute: number, amount: number) => {
      const book = saveCategory(base, { name: "Pets", kind: "expense" }, undefined, at(minute));
      return saveEntry(book, spend(book, amount, { categoryId: book.categories.find((c) => c.name === "Pets")!.id }), undefined, at(minute));
    };
    const both = meet(add(1, 10), add(2, 20));
    const pets = both.categories.filter((c) => c.name === "Pets");
    expect(pets).toHaveLength(1);
    expect(both.entries.map((e) => e.categoryId)).toEqual([pets[0]!.id, pets[0]!.id]);
  });

  it("keeps two accounts with the same name apart, because each holds money", () => {
    const base = start();
    const both = meet(
      saveAccount(base, { name: "Savings", kind: "bank", opening: 100 }, undefined, at(1)),
      saveAccount(base, { name: "Savings", kind: "bank", opening: 900 }, undefined, at(2)),
    );
    const savings = both.accounts.filter((a) => a.name.startsWith("Savings"));
    expect(savings.map((a) => a.name).sort()).toEqual(["Savings", "Savings (2)"]);
    expect(savings.map((a) => a.opening).sort()).toEqual([100, 900]);
  });

  it("shares settings but not how soon each device locks", () => {
    const base = start();
    const phone = saveSettings(base, { autoLockMinutes: 1 }, at(9));
    const computer = saveSettings(base, { yearStartMonth: 4, name: "Asha R" }, at(5));
    expect(meet(phone, computer).settings).toMatchObject({ yearStartMonth: 4, name: "Asha R", autoLockMinutes: 1 });
    expect(mergeBooks(computer, phone).settings.autoLockMinutes).toBe(base.settings.autoLockMinutes);
  });

  it("refuses to mix different books", () => {
    expect(() => mergeBooks(start(), start())).toThrow("two different ledgers");
  });

  it("knows copies of a book from before syncing as the same book", () => {
    const empty = start();
    const old = JSON.parse(JSON.stringify(saveEntry(empty, spend(empty, 1), undefined, at(1))));
    for (const key of ["id", "deleted"]) delete old[key];
    for (const item of [...old.accounts, ...old.categories]) delete item.updatedAt;
    const phone = saveEntry(readBook(old), spend(readBook(old), 2), undefined, at(2));
    expect(meet(phone, readBook(old)).entries).toHaveLength(2);
  });

  it("agrees after hundreds of random changes on three devices, in any order", () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const pick = <T>(items: T[]) => items[random(items.length)]!;
    for (let round = 0; round < 25; round++) {
      const devices = [start(), start(), start()].map((_, __, all) => all[0]!);
      for (let step = 0; step < 60; step++) {
        const i = random(3);
        let book = devices[i]!;
        // Clocks that disagree by up to half an hour.
        const now = at(step + i * 15);
        try {
          switch (random(9)) {
            case 0: case 1: case 2: {
              const cats = book.categories.filter((c) => c.kind === "expense" && !c.archived);
              book = saveEntry(book, spend(book, 1 + random(999), { accountId: pick(book.accounts.filter((a) => !a.archived)).id, categoryId: pick(cats).id }), undefined, now);
              break;
            }
            case 3: if (book.entries.length) book = saveEntry(book, spend(book, 1 + random(999)), pick(book.entries).id, now); break;
            case 4: if (book.entries.length) book = deleteEntry(book, pick(book.entries).id, now); break;
            case 5: book = saveAccount(book, { name: `Account ${random(3)}`, kind: "bank", opening: random(100) }, undefined, now); break;
            case 6: book = removeAccount(book, pick(book.accounts).id, now); break;
            case 7: book = saveCategory(book, { name: `Category ${random(4)}`, kind: pick(["expense", "income"]) }, undefined, now); break;
            case 8: book = removeCategory(book, pick(book.categories).id, now); break;
          }
        } catch { /* The app refuses some of these, such as a repeated name. */ }
        if (random(8) === 0) book = mergeBooks(book, devices[random(3)]!);
        devices[i] = book;
      }
      // Each keeps syncing with the others until nothing moves, as the app does.
      let moving = true;
      for (let pass = 0; moving; pass++) {
        expect(pass).toBeLessThan(6);
        moving = false;
        for (let i = 0; i < 3; i++) {
          for (const j of round % 2 ? [0, 1, 2] : [2, 1, 0]) {
            const next = mergeBooks(devices[i]!, devices[j]!);
            if (next !== devices[i]) moving = true;
            devices[i] = next;
          }
        }
      }
      expect(seen(devices[1]!)).toEqual(seen(devices[0]!));
      expect(seen(devices[2]!)).toEqual(seen(devices[0]!));
      expect(seen(readBook(JSON.parse(JSON.stringify(devices[0]))))).toEqual(seen(devices[0]!));
    }
  });
});

describe("combining two books that were started separately", () => {
  it("joins accounts and categories by name and keeps every entry", () => {
    let phone = saveAccount(start("Asha"), { name: "Savings", kind: "bank", opening: 100 }, undefined, at(1));
    phone = saveEntry(phone, spend(phone, 40), undefined, at(1));
    let computer = saveSettings(start("Asha (work)"), { autoLockMinutes: 15 }, at(3));
    computer = saveEntry(computer, spend(computer, 60), undefined, at(3));
    const joined = joinBooks(computer, phone);
    expect(joined.id).toBe(phone.id);
    expect(joined.settings).toMatchObject({ name: "Asha", autoLockMinutes: 15 });
    expect(joined.accounts.map((a) => a.name).sort()).toEqual(phone.accounts.map((a) => a.name).sort());
    expect(joined.categories.filter((c) => c.name === "Groceries").length).toBeLessThan(2);
    expect(new Set(joined.categories.map((c) => `${c.kind} ${c.name}`)).size).toBe(joined.categories.length);
    expect(balancesAt(joined, "2026-12-31").get(phone.accounts[0]!.id)).toBe(-100);
    expect(readBook(JSON.parse(JSON.stringify(joined))).entries).toHaveLength(2);
    meet(joined, phone);
  });

  it("does not double entries when an old backup of the same book was restored", () => {
    const first = start();
    const base = saveEntry(first, spend(first, 100), undefined, at(1));
    expect(joinBooks({ ...base, id: "restored-separately" }, base).entries).toHaveLength(1);
  });

  it("refuses two currencies", () => {
    expect(() => joinBooks(start("Asha", "EUR"), start())).toThrow("cannot be combined");
  });
});
