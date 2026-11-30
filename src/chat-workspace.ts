import type { Dict } from "./i18n";

type ChatStrings = Pick<Dict, "typing" | "chatYou" | "chatOnda" | "chatError" | "chatSending">;

export function mountChatWorkspace(root: HTMLElement, strings: ChatStrings, send: (text: string) => Promise<void>) {
  const find = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const tablist = find("workspaceTabs");
  const tabs = [find("overviewTab"), find("conversationTab")];
  const panels = [find("overviewPanel"), find("conversationPanel")];
  const conversation = find("conversation");
  const body = find("conversationBody");
  const log = find("chat");
  const input = find<HTMLTextAreaElement>("msg");
  const button = find<HTMLButtonElement>("send");
  const doc = root.ownerDocument;
  let active = 0;
  let pending = 0;

  const canSend = () => active === 0 || pending === 0;
  const updateButton = () => { button.disabled = !canSend(); };

  function select(index: number) {
    tabs[index].focus({ preventScroll: true });
    if (active === index) return;
    const top = (active === 0 ? log : body).scrollTop;
    active = index;
    tabs.forEach((tab, i) => {
      tab.setAttribute("aria-selected", String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
    panels[index].append(conversation);
    if (index === 0) body.removeAttribute("tabindex");
    else body.tabIndex = 0;
    (index === 0 ? log : body).scrollTop = top;
    updateButton();
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(index));
    tab.addEventListener("keydown", (event) => {
      const { key } = event;
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
      event.preventDefault();
      tabs[key === "Home" ? 0 : key === "End" ? 1 : 1 - index].focus();
    });
  });

  button.addEventListener("click", () => {
    const text = input.value;
    if (!canSend() || !text.trim()) return;
    input.value = "";
    input.focus();
    void send(text);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    button.click();
  });

  function append(message: HTMLElement) {
    log.append(message);
    message.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return message;
  }

  return {
    showTabs: () => tablist.classList.remove("hidden"),
    canSend,
    beginSend() {
      pending++;
      updateButton();
      return () => {
        pending--;
        updateButton();
      };
    },
    addMsg(kind: "me" | "bot" | "err", text: string) {
      const message = doc.createElement("div");
      message.className = "msg " + kind;
      const author = doc.createElement("span");
      author.className = "conversation-author";
      author.textContent = kind === "me" ? strings.chatYou : kind === "bot" ? strings.chatOnda : strings.chatError;
      const content = doc.createElement("p");
      content.textContent = text;
      message.append(author, content);
      return append(message);
    },
    addTyping() {
      const message = doc.createElement("div");
      message.className = "msg bot typing";
      const content = doc.createElement("p");
      for (let i = 0; i < 3; i++) {
        const bar = doc.createElement("i");
        bar.setAttribute("aria-hidden", "true");
        content.append(bar);
      }
      const quoting = doc.createElement("span");
      quoting.className = "overview-typing";
      quoting.textContent = strings.typing;
      const sending = doc.createElement("span");
      sending.className = "conversation-typing";
      sending.textContent = strings.chatSending;
      content.append(quoting, sending);
      message.append(content);
      return append(message);
    },
  };
}
