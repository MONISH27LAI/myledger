import type { AccountKind, EntryType, Method, ReadyCategory } from "../core/book";

const ICONS = {
  entries: "M6.5 4h12v16h-12a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 6.5 4zM9 4v16M12 8.5h3.5M12 12h3.5",
  reports: "M6 19v-7M12 19V5M18 19v-4",
  accounts: "M4 8.5h16v10H4zM4 8.5 15 5v3.5M15.5 13.5h1.5",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  plus: "M12 5v14M5 12h14",
  back: "m14.5 6-6 6 6 6",
  next: "m9.5 6 6 6-6 6",
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20",
  share: "M12 15V3.5M8 7l4-3.5L16 7M8 10.5H5.5v10h13v-10H16",
  addToHome: "M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM12 8.5v7M8.5 12h7",

  mail: "M4 6.5h16v11.5H4zM4 7.5l8 6 8-6",
  person: "M12 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5 19.5c.8-3.5 3.5-5 7-5s6.200 1.5 7 5",
  tag: "M4.5 4.5h7l8 8-7 7-8-8zM8.5 8.5h.01",
  lock: "M6 11h12v8.5H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  cloud: "M7.5 18.5a4.200 4.200 0 0 1-.5-8.400 5.300 5.300 0 0 1 10.200 1.200 3.650 3.650 0 0 1-.7 7.200z",
  device: "M8 3.5h8a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 19V5A1.5 1.5 0 0 1 8 3.5zM11 17.5h2",
  server: "M4.5 5h15v6h-15zM4.5 13h15v6h-15zM8 8h.01M8 16h.01",

  transfer: "M5 9h13l-3.5-3.5M19 15H6l3.5 3.5",
  note: "M3.5 7h17v10h-17zM12 14.200a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400zM6.5 12h.01M17.5 12h.01",
  bank: "M4 9.5 12 5l8 4.5zM6.5 12v5M10.200 12v5M13.800 12v5M17.5 12v5M4.5 19.5h15",
  card: "M3.5 6.5h17v11h-17zM3.5 10.5h17M6.5 14.5h3",

  basket: "M4.5 10h15l-1.400 8.300a1.5 1.5 0 0 1-1.5 1.200H7.400a1.5 1.5 0 0 1-1.5-1.200zM8.5 10 11 4.5M15.5 10 13 4.5M10 13v3.5M14 13v3.5",
  meal: "M8 4v16M5.5 4v4.5a2.5 2.5 0 0 0 5 0V4M16.5 20v-6.5c-1.800 0-2.5-1.5-2.5-4S15 4 16.5 4z",
  car: "M4 16.5V12l1.900-4.600a1.5 1.5 0 0 1 1.400-.9h9.400a1.5 1.5 0 0 1 1.400.9L20 12v4.5zM4 12h16M6.5 16.5v2M17.5 16.5v2M7.5 14.300h.01M16.5 14.300h.01",
  house: "M4 11.5 12 5l8 6.5M6 10v9.5h12V10M10 19.5V14h4v5.5",
  bolt: "M13.5 3.5 6.5 13.5h5l-1 7 7-10h-5z",
  heart: "M12 19.5S4.5 15.200 4.5 9.700A4 4 0 0 1 12 7.800a4 4 0 0 1 7.5 1.900c0 5.5-7.5 9.800-7.5 9.800z",
  school: "M3 9.5 12 5.5l9 4-9 4zM7 11.5V16c2.5 2 7.5 2 10 0v-4.5M21 9.5V15",
  bag: "M6 8.5h12l1 11H5zM9 8.5V8a3 3 0 0 1 6 0v.5",
  ticket: "M4 7h16v3.200a1.800 1.800 0 0 0 0 3.600V17H4v-3.200a1.800 1.800 0 0 0 0-3.600zM14.5 7v2M14.5 11v2M14.5 15v2",
  gift: "M5.5 11.5h13v8h-13zM4 8h16v3.5H4zM12 8v11.5M12 8C10 8 7.800 7.300 7.800 5.700 7.800 3.700 11.5 4 12 8zM12 8c2 0 4.200-.7 4.200-2.300C16.200 3.700 12.5 4 12 8z",
  receipt: "M6 4v16l2-1.5 2 1.5 2-1.5 2 1.5 2-1.5 2 1.5V4zM9 8.5h6M9 12.5h6",
  briefcase: "M4 8.5h16V19H4zM9 8.5V6h6v2.5M4 13h16",
  growth: "m4 17 5.5-5.5 3.5 3.5 7-7.5M15 7.5h5v5",
  coin: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 8.5v7M8.5 12h7",
  pump: "M5 20V5.5A1.5 1.5 0 0 1 6.5 4h6A1.5 1.5 0 0 1 14 5.5V20M3.5 20h12M7.5 7.5h4V11h-4zM14 11.5h1a1.5 1.5 0 0 1 1.5 1.5v3a1.6 1.6 0 0 0 3.2 0V9.5L17 6.8",
  plane: "M12 3.5c.9 0 1.5.9 1.5 2.2V10l6.5 4v2l-6.5-2v3.5l2 1.5v1.5L12 19.5l-3.5 1V19l2-1.5V14L4 16v-2l6.5-4V5.7c0-1.300.6-2.200 1.5-2.200z",
  wifi: "M4 10a11.5 11.5 0 0 1 16 0M7 13.200a7.200 7.200 0 0 1 10 0M9.800 16.200a3.200 3.200 0 0 1 4.400 0M12 19h.01",
  repeat: "M5 11V9.5A2.5 2.5 0 0 1 7.5 7H19l-3-3M19 13v1.5a2.5 2.5 0 0 1-2.5 2.5H5l3 3",
  shirt: "M9 4.5 4 7.5l1.800 4 2.200-1v9h8v-9l2.200 1 1.800-4-5-3a3 3 0 0 1-6 0z",
  scissors: "M7 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM7 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 8.5 19.5 17M9 15.5 19.5 7",
  family: "M8.5 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c.5-3.5 2.5-5 5.5-5s5 1.5 5.5 5M16.5 12.5a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400zM16.5 15c2.5 0 4 1.200 4.5 4",
  shield: "M12 3.5 5 6v5.5c0 4.300 2.900 7.300 7 9 4.100-1.700 7-4.700 7-9V6zM9 12l2 2 4-4",
  calendar: "M5 6h14v13.5H5zM5 10.5h14M9 3.5v4M15 3.5v4M9.5 15h5",
  wrench: "M19.300 8.200 16.5 11 13 7.5l2.800-2.800a4.5 4.5 0 0 0-5.700 5.800l-5.600 5.600a2 2 0 0 0 0 2.800l.6.6a2 2 0 0 0 2.800 0l5.600-5.600a4.5 4.5 0 0 0 5.800-5.700z",
  form: "M6 3.5h8.5L18 7v13.5H6zM14 3.5V7.5h4M9.5 17l5-5.5M10 12h.01M14 16.5h.01",
  star: "m12 4 2.400 5 5.600.7-4.100 3.800 1.100 5.5-5-2.700L7 19l1.100-5.5L4 9.700 9.600 9z",
  laptop: "M6 5.5h12V15H6zM3.5 18.5h17",
  key: "M8 15.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 11.5h8.5v3M17 11.5V14",
  undo: "M8.5 5l-4 4 4 4M4.5 9H14a5 5 0 0 1 0 10H8",
  umbrella: "M4 12.5a8 8 0 0 1 16 0zM12 4.5v-1M12 12.5V18a2 2 0 0 0 4 0",
  globe: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM4 12h16M12 4c2.5 2.200 3.5 5 3.5 8s-1 5.800-3.5 8c-2.5-2.200-3.5-5-3.5-8s1-5.800 3.5-8z",
};
export type IconName = keyof typeof ICONS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

/** The ready-made categories. Others show their first letter. */
const CATEGORY_ICONS: Record<ReadyCategory, IconName> = {
  "Groceries": "basket", "Eating out": "meal", "Transport": "car", "Housing": "house", "Bills & utilities": "bolt",
  "Health": "heart", "Education": "school", "Shopping": "bag", "Entertainment": "ticket", "Gifts & donations": "gift",
  "Other expense": "receipt", "Salary": "note", "Business": "briefcase", "Interest": "growth", "Gifts received": "gift",
  "Other income": "coin",
  "Fuel": "pump", "Travel": "plane", "Mobile & internet": "wifi", "Subscriptions": "repeat", "Clothing": "shirt",
  "Personal care": "scissors", "Family & children": "family", "Insurance": "shield", "Loan repayments": "calendar",
  "Repairs": "wrench", "Taxes & fees": "form",
  "Bonus": "star", "Freelance": "laptop", "Rent received": "key", "Refunds": "undo", "Pension": "umbrella",
};
export const categoryIcon = (name: string): IconName | undefined =>
  Object.hasOwn(CATEGORY_ICONS, name) ? CATEGORY_ICONS[name as ReadyCategory] : undefined;

export const ACCOUNT_ICONS: Record<AccountKind, IconName> = { cash: "note", bank: "bank", card: "card", other: "accounts" };
export const METHOD_ICONS: Record<Method, IconName> = { upi: "device", netbanking: "globe" };

/** A small coloured square: green for money in, orange for money out. */
export function Tile({ icon, name = "", look }: { icon?: IconName; name?: string; look?: EntryType }) {
  return (
    <span className={`tile ${look ?? "transfer"}`} aria-hidden="true">
      {icon ? <Icon name={icon} /> : [...name.trim()][0]?.toLocaleUpperCase()}
    </span>
  );
}
