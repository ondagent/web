type Api = (method: string, path: string, body?: unknown) => Promise<any>;
type Cap = { symbol: string; bps: number };
type Plan = { revision: number; effectiveAt: string; targetSymbol: string; monthlyUsd: string; cap: Cap | null };
type Month = {
  month: string; closed: boolean; buyUsd: string; sellUsd: string;
  reconciledFills: number; unreconciledFills: number;
  revisions: { plan: Plan; targetBuyUsd: string; targetReached: boolean | null }[];
  fees: { knownLamports: string | null; totalLamports: string | null; fillsWithKnownFee: number; fillsWithoutKnownFee: number };
};
type Check = { reason: string; symbol: string; projectedBps: number; capBps: number };
type ApiError = Error & { code?: string; details?: Check };

const copy = (en: boolean) => en ? {
  trigger: "Plan & monthly activity", title: "Your paper plan", close: "Close",
  rules: "This plan only applies to simulated trades.",
  period: "Report period (UTC)", month: "Month", year: "Year", activity: "Monthly activity", inProgress: "Month in progress",
  buys: "Spent on buys", sells: "Received from sells", fees: "Total recorded fees",
  feeUnknown: "Unknown", known: "Known fee subtotal", notApplicable: "No fills",
  ledger: "Paper ledger only. This is activity, not investment returns.",
  missing: "Some ledger entries could not be reconciled. Only matched fills are included.",
  fills: (n: number) => n === 1 ? "1 reconciled fill" : `${n} reconciled fills`,
  missingFees: (n: number) => n === 1 ? "1 fill missing a fee" : `${n} fills missing a fee`,
  noPlan: "There was no active plan in this month.",
  targetHeading: "Contribution target", matched: "Spent on this target", targetMet: "Target reached", below: "Below target",
  revision: "Effective from", start: "Create a plan", edit: "Edit plan", amount: "Monthly target (USD)", asset: "Target asset",
  capLabel: "Concentration cap", capAsset: "Capped asset", capPct: "Maximum share (%)", noCap: "No cap",
  help: "The contribution target tracks buys; it does not limit them. The optional cap blocks proposals that would exceed that share of the paper portfolio.",
  historyHelp: "Edits take effect immediately. Each version tracks buys made while it applied; targets are not prorated or added together.",
  save: "Save plan", saving: "Saving…", saved: "Plan saved.", loading: "Loading…", retry: "Reload data",
  loadError: "Couldn’t load your paper plan or report.", changed: "Plan changed. Reload before editing.",
  invalid: "Enter a positive USD amount with up to two decimals, an eligible asset, and a cap from 0% to 100% if set.",
  badMonth: "Choose a valid month no later than the current UTC month.",
  accepted: "Paper plan checked · no concentration cap.",
  check: (p: string, symbol: string, cap: string) => `${symbol}: projected ${p}% · cap ${cap}% · checked again at signing.`,
  blocked: (p: string, symbol: string, cap: string) => `Blocked by your paper plan: ${symbol} would reach ${p}% (cap ${cap}%).`,
  noData: "Couldn’t verify your paper plan: a balance, quote detail or current price is missing. No trade was authorized.",
  noBalance: "The paper balance no longer covers this proposal.",
  planChanged: "Your plan changed after this proposal. Request a new quote.",
  expired: "The quote expired. Request a new quote.",
  replay: "This request already created a proposal. Check the original card.",
  request: "Refresh Onda before requesting another paper proposal.",
} : {
  trigger: "Plan y actividad mensual", title: "Tu plan paper", close: "Cerrar",
  rules: "Este plan se aplica solo a operaciones simuladas.",
  period: "Período del informe (UTC)", month: "Mes", year: "Año", activity: "Actividad del mes", inProgress: "Mes en curso",
  buys: "Gastado en compras", sells: "Recibido por ventas", fees: "Comisiones totales registradas",
  feeUnknown: "Desconocidas", known: "Subtotal conocido de comisiones", notApplicable: "Sin operaciones",
  ledger: "Datos del ledger paper. Es actividad, no rentabilidad de mercado.",
  missing: "No se pudieron conciliar algunos movimientos. Solo se incluyen las operaciones que coinciden.",
  fills: (n: number) => n === 1 ? "1 operación conciliada" : `${n} operaciones conciliadas`,
  missingFees: (n: number) => n === 1 ? "1 operación sin comisión registrada" : `${n} operaciones sin comisión registrada`,
  noPlan: "No había un plan vigente en este mes.",
  targetHeading: "Objetivo de aporte", matched: "Gastado en este objetivo", targetMet: "Objetivo alcanzado", below: "Por debajo del objetivo",
  revision: "Vigente desde", start: "Crear un plan", edit: "Editar plan", amount: "Objetivo mensual (USD)", asset: "Activo objetivo",
  capLabel: "Tope de concentración", capAsset: "Activo con tope", capPct: "Peso máximo (%)", noCap: "Sin tope",
  help: "El objetivo de aporte mide compras; no las limita. El tope opcional bloquea propuestas que superarían ese peso en el portfolio paper.",
  historyHelp: "Los cambios rigen al instante. Cada versión cuenta las compras de su vigencia; los objetivos no se prorratean ni se suman.",
  save: "Guardar plan", saving: "Guardando…", saved: "Plan guardado.", loading: "Cargando…", retry: "Recargar datos",
  loadError: "No pudimos cargar el plan o el informe paper.", changed: "El plan cambió. Recargá los datos antes de editar.",
  invalid: "Ingresá un importe positivo con hasta dos decimales, un activo disponible y, si hay tope, un máximo entre 0% y 100%.",
  badMonth: "Elegí un mes válido que no sea posterior al mes actual en UTC.",
  accepted: "Plan paper verificado · sin tope de concentración.",
  check: (p: string, symbol: string, cap: string) => `${symbol}: proyección ${p}% · tope ${cap}% · se verifica al firmar.`,
  blocked: (p: string, symbol: string, cap: string) => `Tu plan paper bloqueó la propuesta: ${symbol} quedaría en ${p}% (tope ${cap}%).`,
  noData: "No se pudo verificar tu plan paper: falta un saldo, un dato de la cotización o un precio vigente. No se autorizó la operación.",
  noBalance: "El saldo paper ya no alcanza para esta propuesta.",
  planChanged: "Tu plan cambió después de esta propuesta. Pedí una cotización nueva.",
  expired: "La cotización venció. Pedí una nueva.",
  replay: "Esta solicitud ya creó una propuesta. Revisá la tarjeta original.",
  request: "Actualizá Onda antes de crear otra propuesta paper.",
};

const pct = (bps: number, locale: string) => (bps / 100).toLocaleString(locale, { maximumFractionDigits: 2 });

export function planCheckText(c: Check, en: boolean, locale: string) {
  const s = copy(en);
  return c.reason === "no_cap" ? s.accepted : s.check(pct(c.projectedBps, locale), c.symbol, pct(c.capBps, locale));
}

export function planErrorText(e: ApiError, en: boolean, locale: string) {
  const s = copy(en);
  if (e.code === "PLAN_CAP_EXCEEDED" && e.details) {
    const c = e.details;
    return s.blocked(pct(c.projectedBps, locale), c.symbol, pct(c.capBps, locale));
  }
  const errors: Record<string, string> = {
    PLAN_DATA_UNAVAILABLE: s.noData, PLAN_BALANCE_CHANGED: s.noBalance,
    PLAN_CHANGED: s.planChanged, PLAN_INVALID: s.invalid, PLAN_EDIT_CONFLICT: s.changed,
    PLAN_MONTH_INVALID: s.badMonth, PLAN_REQUEST_REPLAY: s.replay, PLAN_REQUEST_ID_REQUIRED: s.request,
    QUOTE_EXPIRED: s.expired, confirmation_expired: s.expired,
  };
  return e.code && Object.hasOwn(errors, e.code) ? errors[e.code] : e.message;
}

function decimal(value: string, locale: string, min = 0) {
  const [whole, fraction = ""] = value.split(".");
  const part = fraction.replace(/0+$/, "").padEnd(min, "0");
  const mark = (1.5).toLocaleString(locale).charAt(1);
  return BigInt(whole).toLocaleString(locale) + (part ? mark + part : "");
}

export function mountPaperPlan(trigger: HTMLButtonElement, version: unknown, api: Api, en: boolean, locale: string) {
  if (version !== 1) return;
  const s = copy(en);
  const doc = trigger.ownerDocument;
  const dialog = doc.createElement("dialog");
  dialog.className = "plan-dialog";
  dialog.setAttribute("aria-labelledby", "paperPlanTitle");
  dialog.innerHTML = `
    <header class="plan-head">
      <div><h2 id="paperPlanTitle">${s.title}</h2><p>${s.rules}</p></div>
      <form method="dialog"><button class="btn-ghost" autofocus>${s.close}</button></form>
    </header>
    <div class="plan-body">
      <fieldset class="plan-month">
        <legend>${s.period}</legend>
        <label><span class="plan-visually-hidden">${s.month}</span><select name="reportMonth"></select></label>
        <label><span class="plan-visually-hidden">${s.year}</span><input name="reportYear" type="number" min="1000" step="1" required></label>
      </fieldset>
      <div class="plan-state" role="status" aria-live="polite"></div>
      <button type="button" class="btn-ghost plan-retry hidden">${s.retry}</button>
      <div class="plan-report"></div>
      <details class="plan-edit hidden">
        <summary></summary>
        <form class="plan-form">
          <p>${s.help}</p>
          <div class="plan-fields">
            <label>${s.amount}<input name="monthlyUsd" type="text" inputmode="decimal" maxlength="10" required></label>
            <label>${s.asset}<select name="targetSymbol" required></select></label>
            <label>${s.capAsset}<select name="capSymbol"></select></label>
            <label>${s.capPct}<input name="capPercent" type="text" inputmode="decimal" maxlength="6"></label>
          </div>
          <button class="btn-light" type="submit">${s.save}</button>
          <div class="plan-form-message" role="status" aria-live="polite"></div>
        </form>
      </details>
    </div>`;
  doc.body.append(dialog);
  trigger.textContent = s.trigger;
  trigger.classList.remove("hidden");

  const $ = <T extends HTMLElement>(sel: string) => dialog.querySelector<T>(sel)!;
  const state = $(".plan-state"), report = $(".plan-report"), edit = $<HTMLDetailsElement>(".plan-edit");
  const retry = $<HTMLButtonElement>(".plan-retry");
  const month = $<HTMLSelectElement>("[name=reportMonth]");
  const year = $<HTMLInputElement>("[name=reportYear]");
  const form = $<HTMLFormElement>(".plan-form");
  const formMessage = $(".plan-form-message");
  const save = $<HTMLButtonElement>(".plan-form [type=submit]");
  const amount = $<HTMLInputElement>("[name=monthlyUsd]"), target = $<HTMLSelectElement>("[name=targetSymbol]");
  const asset = $<HTMLSelectElement>("[name=capSymbol]"), cap = $<HTMLInputElement>("[name=capPercent]");
  const options = (values: string[]) => values.map(value => {
    const option = doc.createElement("option");
    option.value = value;
    option.textContent = value || s.noCap;
    return option;
  });
  const utcMonth = () => new Date().toISOString().slice(0, 7);
  const monthName = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });
  for (let i = 0; i < 12; i++) {
    const option = doc.createElement("option");
    option.value = String(i + 1).padStart(2, "0");
    option.textContent = monthName.format(new Date(Date.UTC(2020, i, 1)));
    month.append(option);
  }
  let generation = 0;
  let current: Plan | null = null;
  let saving = false;
  const updateCap = () => {
    cap.disabled = !asset.value;
    cap.required = !!asset.value;
  };
  asset.addEventListener("change", updateCap);

  function render(m: Month) {
    const el = (tag: string, text = "", className = "") => {
      const node = doc.createElement(tag);
      node.textContent = text;
      node.className = className;
      return node;
    };
    const dollars = (v: string) => `US$ ${decimal(v, locale, 2)}`;
    const sol = (v: string) => {
      const d = v.padStart(10, "0");
      return `${decimal(d.slice(0, -9) + "." + d.slice(-9), locale)} SOL`;
    };
    const head = el("div", "", "plan-section-head");
    head.append(el("h3", s.activity), el("span", m.closed ? s.fills(m.reconciledFills) : s.inProgress, "mut"));
    const totals = el("dl", "", "plan-totals");
    const metric = (label: string, value: string, aside?: string) => {
      const div = el("div");
      div.append(el("dt", label), el("dd", value));
      if (aside) div.append(el("p", aside, "mut"));
      totals.append(div);
    };
    const fee = m.fees.totalLamports !== null ? sol(m.fees.totalLamports)
      : m.reconciledFills || m.unreconciledFills ? s.feeUnknown : s.notApplicable;
    const evidence = [
      m.fees.totalLamports === null && m.fees.knownLamports !== null ? `${s.known}: ${sol(m.fees.knownLamports)}` : "",
      m.fees.fillsWithoutKnownFee ? s.missingFees(m.fees.fillsWithoutKnownFee) : "",
    ].filter(Boolean).join(" · ");
    metric(s.buys, dollars(m.buyUsd));
    metric(s.sells, dollars(m.sellUsd));
    metric(s.fees, fee, evidence);
    const content = [head, totals, el("p", s.ledger, "mut")];
    if (m.unreconciledFills) content.push(el("p", s.missing, "plan-caution"));
    const targets = el("section", "", "plan-targets");
    targets.append(el("h3", s.targetHeading));
    if (!m.revisions.length) targets.append(el("p", s.noPlan, "mut"));
    for (const rev of [...m.revisions].reverse()) {
      const line = el("div", "", "plan-target-line");
      const desc = el("div");
      const effective = new Intl.DateTimeFormat(locale, {
        dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
      }).format(new Date(rev.plan.effectiveAt));
      desc.append(el("strong", rev.plan.targetSymbol),
        el("p", `${s.revision} ${effective} UTC`, "mut"),
        el("p", rev.plan.cap ? `${s.capLabel}: ${rev.plan.cap.symbol} · ${pct(rev.plan.cap.bps, locale)}%` : s.noCap, "mut"));
      const value = el("div", "", "plan-target-value");
      value.append(el("span", s.matched, "mut"),
        el("strong", `${dollars(rev.targetBuyUsd)} / ${dollars(rev.plan.monthlyUsd)}`),
        el("span", rev.targetReached === null ? (en ? "Unknown" : "No verificable") : rev.targetReached ? s.targetMet : s.below,
          rev.targetReached === true ? "up" : "mut"));
      line.append(desc, value);
      targets.append(line);
    }
    if (m.revisions.length) targets.append(el("p", s.historyHelp, "mut"));
    report.replaceChildren(...content, targets);
  }

  async function loadReport(readPlan: boolean) {
    const id = ++generation;
    state.textContent = s.loading;
    retry.classList.add("hidden");
    report.replaceChildren();
    if (readPlan) edit.classList.add("hidden");
    try {
      const [m, config] = await Promise.all([
        api("GET", "/api/v1/paper-plan/month?month=" + encodeURIComponent(`${year.value}-${month.value}`)),
        readPlan ? api("GET", "/api/v1/paper-plan") : null,
      ]);
      if (id !== generation || !dialog.open) return;
      if (config) {
        current = config.plan;
        if (current) report.after(edit);
        else report.before(edit);
        target.replaceChildren(...options(config.assets));
        asset.replaceChildren(...options(["", ...config.assets]));
        amount.value = "";
        if (current) {
          amount.value = en ? current.monthlyUsd : current.monthlyUsd.replace(".", ",");
          target.value = current.targetSymbol;
        }
        asset.value = current?.cap?.symbol || "";
        cap.value = current?.cap ? String(current.cap.bps / 100).replace(".", en ? "." : ",") : "";
        edit.querySelector("summary")!.textContent = current ? s.edit : s.start;
        edit.open = !current;
        edit.classList.remove("hidden");
        formMessage.textContent = "";
        updateCap();
      }
      render(m);
      state.textContent = "";
    } catch (err) {
      if (id !== generation || !dialog.open) return;
      const e = err as ApiError;
      state.textContent = e.code === "PLAN_MONTH_INVALID" ? s.badMonth : s.loadError;
      retry.classList.remove("hidden");
    }
  }

  trigger.addEventListener("click", () => {
    if (dialog.open) return;
    const [y, m] = utcMonth().split("-");
    year.max = year.value = y;
    month.value = m;
    dialog.showModal();
    void loadReport(true);
  });
  const changeMonth = () => {
    if (saving) return;
    if (!year.reportValidity()) return;
    void loadReport(edit.classList.contains("hidden"));
  };
  month.addEventListener("change", changeMonth);
  year.addEventListener("change", changeMonth);
  retry.addEventListener("click", () => { void loadReport(true); });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving) return;
    const n = amount.value.trim().replace(",", ".");
    const percent = cap.value.trim().replace(",", ".");
    const valid = (x: string) => /^[0-9]{1,7}(\.[0-9]{1,2})?$/.test(x);
    if (!valid(n) || Number(n) <= 0 || (asset.value && (!valid(percent) || Number(percent) > 100))) {
      formMessage.textContent = s.invalid;
      return;
    }
    saving = true;
    save.disabled = month.disabled = year.disabled = true;
    save.textContent = s.saving;
    formMessage.textContent = "";
    try {
      const r = await api("POST", "/api/v1/paper-plan", {
        expectedRevision: current?.revision ?? 0, monthlyUsd: n, targetSymbol: target.value,
        cap: asset.value ? { symbol: asset.value, bps: Math.round(Number(percent) * 100) } : null,
      });
      current = r.plan;
      if (dialog.open) {
        report.after(edit);
        edit.querySelector("summary")!.textContent = s.edit;
        edit.open = false;
        await loadReport(false);
        if (!retry.classList.contains("hidden")) return;
        state.textContent = s.saved;
      }
    } catch (e) {
      formMessage.textContent = planErrorText(e as ApiError, en, locale);
      if ((e as ApiError).code === "PLAN_EDIT_CONFLICT") retry.classList.remove("hidden");
    } finally {
      saving = false;
      save.disabled = month.disabled = year.disabled = false;
      save.textContent = s.save;
    }
  });
}
