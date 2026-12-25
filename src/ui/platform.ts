/** Everything that depends on the phone or browser the app is running in. */

const ua = navigator.userAgent;

export const isIOS =
  /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);

export const isPhone = isIOS || /Android/.test(ua);

/** What people call the thing in front of them. Android tablets leave out "Mobile". */
export const DEVICE = !isPhone ? "computer" : /iPhone|iPod|Android.*Mobile/.test(ua) ? "phone" : "tablet";

export const isInstalled =
  matchMedia("(display-mode: standalone)").matches ||
  (navigator as { standalone?: boolean }).standalone === true;

/**
 * Inside another app, such as Instagram, a link opens in that app's own small
 * browser. It keeps its records apart, cannot install MyLedger, and Google refuses
 * to sign people in there. On an iPhone only these leave out "Safari".
 */
export const isInsideAnotherApp =
  !isInstalled &&
  (/; wv\)|FBA[NV]|FB_IAB|Instagram|LinkedInApp|Snapchat|BytedanceWebview|musical_ly|\bLine\//.test(ua) || (isIOS && !/Safari\//.test(ua)));

const HOME = new URL("./", location.href).href;

/** Sends the app's address, never anything a person has recorded. */
export async function shareApp(): Promise<"shared" | "copied" | "cancelled"> {
  if (isPhone && navigator.share) {
    try {
      await navigator.share({ title: "MyLedger", text: "MyLedger: write down what you spend and earn. It is free.", url: HOME });
      return "shared";
    } catch (error) {
      if ((error as DOMException).name === "AbortError") return "cancelled";
    }
  }
  await copyAddress();
  return "copied";
}

export const copyAddress = () => navigator.clipboard.writeText(HOME);

interface InstallEvent extends Event {
  prompt(): Promise<unknown>;
}
let offer: InstallEvent | null = null;
const watchers = new Set<() => void>();
function setOffer(next: InstallEvent | null) {
  offer = next;
  for (const changed of watchers) changed();
}
// The browser may offer before anything is on screen, so this listens from the start.
addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  setOffer(event as InstallEvent);
});
addEventListener("appinstalled", () => setOffer(null));

export const installOffer = {
  get: () => offer,
  subscribe(changed: () => void) {
    watchers.add(changed);
    return () => void watchers.delete(changed);
  },
};

/** An offer works once. The browser makes a new one if the person says no. */
export async function install(): Promise<void> {
  const accepted = offer;
  setOffer(null);
  await accepted?.prompt();
}

/** Tells a person's own devices apart in their Google Drive. */
export const DEVICE_NAME = /iPhone/.test(ua)
  ? "iPhone"
  : isIOS
    ? "iPad"
    : /Android/.test(ua)
      ? `Android ${DEVICE}`
      : /Windows/.test(ua) ? "Windows computer" : /Macintosh/.test(ua) ? "Mac" : "computer";

/** Encryption and offline use need HTTPS (or localhost while developing). */
export const isSecure = window.isSecureContext && Boolean(crypto.subtle);

/** Windows drops mail links beyond about 2,000 characters. Phones take far longer ones. */
export const maxMailUrl = isPhone ? 8000 : 1900;

/** Asks the browser not to clear the records when storage runs low. */
export function keepStorage(): void {
  void navigator.storage?.persist?.().catch(() => {});
}

/**
 * The first version of a file this browser will share. JSON is often not on the
 * allowed list, so a backup falls back to .txt with the same content.
 */
export function backupFile(name: string, content: string): File {
  const json = new File([content], `${name}.json`, { type: "application/json" });
  const text = new File([content], `${name}.txt`, { type: "text/plain" });
  return canShare([json]) || !canShare([text]) ? json : text;
}

export function csvFile(name: string, content: string): File {
  return new File([content], `${name}.csv`, { type: "text/csv" });
}

export function canShare(files: File[]): boolean {
  return Boolean(navigator.canShare?.({ files }));
}

/**
 * Opens the share sheet, or saves the files where there is none. Must be called
 * straight from a tap: browsers refuse a share that starts later.
 */
export async function sendFiles(
  files: File[],
  title: string,
  share = canShare(files),
): Promise<"shared" | "saved" | "cancelled"> {
  if (share) {
    try {
      await navigator.share({ files, title });
      return "shared";
    } catch (error) {
      if ((error as DOMException).name === "AbortError") return "cancelled";
      if ((error as DOMException).name !== "NotAllowedError") throw error;
    }
  }
  download(files);
  return "saved";
}

type SavePicker = (options: { suggestedName: string; id: string }) => Promise<FileSystemFileHandle>;
const savePicker = () => (window as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;

/** Chrome and Edge on a computer let people pick the folder. Other browsers only save to Downloads. */
export const canChooseFolder = !isPhone && Boolean(savePicker());

/** Saves each file where the person chooses. The first is the one that counts, so stopping after it is not a cancel. */
export async function saveFiles(files: File[]): Promise<"saved" | "cancelled"> {
  if (!canChooseFolder) {
    download(files);
    return "saved";
  }
  for (const file of files) {
    try {
      const chosen = await savePicker()!({ suggestedName: file.name, id: "myledger" });
      const writer = await chosen.createWritable();
      await writer.write(file);
      await writer.close();
    } catch (error) {
      if ((error as DOMException).name !== "AbortError") throw error;
      return file === files[0] ? "cancelled" : "saved";
    }
  }
  return "saved";
}

function download(files: File[]): void {
  for (const file of files) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }
}

/** False for people who ask their phone for less motion, and while nobody can see the screen. */
export const wantsMotion = () => !document.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches;
