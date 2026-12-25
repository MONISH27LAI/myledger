import { useSyncExternalStore } from "react";
import { Icon } from "./icons";
import { DEVICE, install, installOffer, isInstalled } from "./platform";

/** Only where the browser offers it: Chrome, Edge and Samsung Internet. An iPhone gets instructions instead. */
export function InstallButton({ look }: { look: "quiet" | "secondary wide" }) {
  const offered = useSyncExternalStore(installOffer.subscribe, installOffer.get);
  if (!offered || isInstalled) return null;
  return (
    <button type="button" className={look} onClick={() => void install()}>
      <Icon name="addToHome" />Install on this {DEVICE}
    </button>
  );
}
