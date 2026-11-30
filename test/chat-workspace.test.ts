import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { mountChatWorkspace } from "../src/chat-workspace.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const strings = { typing: "Cotizando…", chatYou: "Vos", chatOnda: "Onda", chatError: "Error", chatSending: "Esperando respuesta…" };

function fixture() {
  const { window } = new JSDOM(html);
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const find = <T extends HTMLElement = HTMLElement>(id: string) => window.document.getElementById(id)! as T;
  const sent: string[] = [];
  const chat = mountChatWorkspace(find("appShell"), strings, async (text) => { sent.push(text); });
  const key = (el: HTMLElement, key: string, options = {}) => el.dispatchEvent(new window.KeyboardEvent("keydown", { key, cancelable: true, ...options }));
  return { find, doc: window.document, chat, sent, key, input: find<HTMLTextAreaElement>("msg"), send: find<HTMLButtonElement>("send") };
}

test("tabs move the same draft, log and proposal without sending", () => {
  const { find, doc, chat, sent, key, input } = fixture();
  assert.ok(find("workspaceTabs").classList.contains("hidden"));
  chat.showTabs();
  const home = find("overviewTab");
  const tab = find("conversationTab");
  const card = doc.createElement("button");
  let cardClicks = 0;
  card.addEventListener("click", () => { cardClicks++; });
  find("card").append(card);
  input.value = "Borrador";
  const reply = chat.addMsg("bot", "<b>Respuesta</b>");
  assert.equal(reply.querySelector("b"), null);

  home.focus();
  key(home, "ArrowRight");
  assert.equal(doc.activeElement, tab);
  assert.equal(home.getAttribute("aria-selected"), "true");
  tab.click();
  assert.equal(tab.getAttribute("aria-selected"), "true");
  assert.equal(home.tabIndex, -1);
  assert.ok(find("overviewPanel").hidden);
  assert.ok(find("conversationPanel").contains(card));
  assert.ok(find("conversationPanel").contains(reply));
  assert.ok(find("conversationPanel").contains(input));
  assert.equal(input.value, "Borrador");
  home.click();
  assert.ok(find("conversationPanel").hidden);
  assert.ok(find("overviewPanel").contains(card));
  assert.equal(cardClicks, 0);
  assert.deepEqual(sent, []);
});

test("Chat blocks another submission while pending without clearing the next draft", () => {
  const { find, chat, sent, key, input, send } = fixture();
  const finish = chat.beginSend();
  assert.equal(send.disabled, false);
  find("conversationTab").click();
  assert.equal(send.disabled, true);
  input.value = "Otro mensaje";
  key(input, "Enter");
  assert.equal(input.value, "Otro mensaje");
  assert.deepEqual(sent, []);
  finish();
  assert.equal(send.disabled, false);
  assert.equal(key(input, "Enter", { isComposing: true }), true);
  assert.equal(key(input, "Enter", { shiftKey: true }), true);
  assert.deepEqual(sent, []);
  assert.equal(key(input, "Enter"), false);
  assert.deepEqual(sent, ["Otro mensaje"]);
  assert.equal(input.value, "");
});
