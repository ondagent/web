import { createRoot } from "react-dom/client";
import { PrivyPanel } from "./PrivyPanel";

export function mountPrivyPanel(host: HTMLElement) {
  createRoot(host).render(<PrivyPanel />);
}
