import { createContext, useContext } from "react";
import type { Book } from "../core/book";

export interface OpenBook {
  book: Book;
  profileId: string;
  /** Applies a change and resolves once it is safely stored on the phone. */
  update(change: (book: Book) => Book): Promise<void>;
  setPin(pin: string): Promise<void>;
  lock(): void;
  /** Deletes this person's records from the phone. */
  remove(): Promise<void>;
  toast(message: string): void;
}

export const BookContext = createContext<OpenBook | null>(null);

export function useBook(): OpenBook {
  const value = useContext(BookContext);
  if (!value) throw new Error("useBook needs an open book");
  return value;
}

export const locale = navigator.language;
