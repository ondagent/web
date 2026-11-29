import { PRIVY_ENABLED } from "./config";

export function mountPrivyIfEnabled(after: HTMLElement) {
  if (!PRIVY_ENABLED) return { show() {} };
  const host = document.createElement("div");
  host.id = "walletOnda";
  host.className = "rsec hidden";
  after.insertAdjacentElement("afterend", host);
  void import("./mount").then((m) => m.mountPrivyPanel(host));
  return { show: () => host.classList.remove("hidden") };
}
