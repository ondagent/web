type Api = (method: string, path: string, body?: unknown) => Promise<any>;
type Cap = { symbol: string; bps: number };
type Plan = { revision: number; effectiveAt: string; targetSymbol: string; monthlyUsd: string; cap: Cap | null; contributionDay?: number | null };
type Offer = { id: string; period: string; dueDate: string; amountUsd: string; boughtUsd: string; shortfallUsd: string; status: "due" | "covered" | "upcoming" | "unverified" };
type Month = {
  month: string; closed: boolean; buyUsd: string; sellUsd: string;
  reconciledFills: number; unreconciledFills: number;
  revisions: { plan: Plan; targetBuyUsd: string; targetReached: boolean | null; shortfallUsd: string | null }[];
  fees: { knownLamports: string | null; totalLamports: string | null; fillsWithKnownFee: number; fillsWithoutKnownFee: number };
};
type Check = { reason: string; symbol: string; projectedBps: number; capBps: number };
export type ApiError = Error & { code?: string; details?: Check };

const copy = (en: boolean) => en ? {
  trigger: "Plan and monthly activity", back: "Back to the chat",
  pageTitle: "Your paper plan", kicker: "Paper · simulation only",
  rules: "This plan only applies to simulated trades. Nothing here moves real money or schedules a purchase.",
  emptyTitle: "No plan yet", emptyBody: "Set a monthly target and, if you want, a concentration cap. You can edit it at any time; every change keeps its own revision.",
  summaryTarget: "Monthly target", summaryCap: "Concentration cap", summaryNoCap: "No cap",
  effective: "In effect since", revisionLabel: "revision",
  formTitle: "Target and cap", amount: "Monthly target (USD)", asset: "Target asset",
  capAsset: "Capped asset", capPct: "Maximum share (%)", noCap: "No cap",
  help: "The target tracks buys; it does not limit them. The cap blocks a proposal that would push that asset past its share of the paper portfolio.",
  save: "Save plan", saving: "Saving…", saved: "Plan saved.",
  reportTitle: "Monthly activity", period: "Report period (UTC)", month: "Month", year: "Year",
  inProgress: "Month in progress", buys: "Spent on buys", sells: "Received from sells", fees: "Total recorded fees",
  feeUnknown: "Unknown", known: "Known fee subtotal", notApplicable: "No fills",
  ledger: "Paper ledger only. This is activity, not investment returns.",
  missing: "Some ledger entries could not be reconciled. Only matched fills are included.",
  fills: (n: number) => n === 1 ? "1 reconciled fill" : n + " reconciled fills",
  missingFees: (n: number) => n === 1 ? "1 fill missing a fee" : n + " fills missing a fee",
  noPlan: "There was no active plan in this month.",
  targetHeading: "Contribution target", matched: "Spent on this target", targetMet: "Target reached", below: "Below target", unverifiable: "Not verifiable",
  historyHelp: "Edits take effect immediately. Each version counts the buys made while it applied; targets are not prorated or added together.",
  historyTitle: "Revision history", historyEmpty: "No revisions yet.",
  scheduleTitle: "Scheduled contributions", scheduleHelp: "A contribution day only records an expectation. Nothing is quoted or bought on its own: a due contribution becomes a proposal when you prepare it here, with the same cap and the same signature.",
  contributionDay: "Contribution day (1–28)", dayOff: "No scheduled contributions",
  noOffers: "No contribution is due yet.", statusDue: "Due", statusCovered: "Covered", statusUpcoming: "Scheduled", statusUnverified: "Not verifiable",
  prepare: "Prepare contribution", preparing: "Preparing…", dueOn: "due", planned: "planned",
  missingAmount: (value: string) => value + " short of the monthly target",
  colWhen: "Effective from (UTC)", colAmount: "Monthly target", colCap: "Concentration cap", currentBadge: "current",
  loading: "Loading…", retry: "Reload", loadError: "Couldn’t load your paper plan. Try again.",
  unknownError: "Something went wrong. Try again.",
  invalid: "Enter a positive USD amount with up to two decimals, an eligible asset, and a cap from 0% to 100% if set.",
  badMonth: "Choose a valid month no later than the current UTC month.",
  accepted: "Paper plan checked · no concentration cap.",
  check: (p: string, symbol: string, cap: string) => symbol + ": projected " + p + "% · cap " + cap + "% · checked again at signing.",
  blocked: (p: string, symbol: string, cap: string) => "Blocked by your paper plan: " + symbol + " would reach " + p + "% (cap " + cap + "%).",
  noData: "Couldn’t verify your paper plan: a balance, quote detail or current price is missing. No trade was authorized.",
  noBalance: "The paper balance no longer covers this proposal.",
  planChanged: "Your plan changed after this proposal. Request a new quote.",
  expired: "The quote expired. Request a new quote.",
  replay: "This request already created a proposal. Check the original card.",
  request: "Refresh Onda before requesting another paper proposal.",
} : {
  trigger: "Plan y actividad mensual", back: "Volver al chat",
  pageTitle: "Tu plan paper", kicker: "Paper · solo simulación",
  rules: "Este plan se aplica solo a operaciones simuladas. Acá no se mueve dinero real ni se programa ninguna compra.",
  emptyTitle: "Todavía no hay plan", emptyBody: "Definí un objetivo mensual y, si querés, un tope de concentración. Podés editarlo cuando quieras: cada cambio conserva su propia revisión.",
  summaryTarget: "Objetivo mensual", summaryCap: "Tope de concentración", summaryNoCap: "Sin tope",
  effective: "Vigente desde", revisionLabel: "revisión",
  formTitle: "Objetivo y tope", amount: "Objetivo mensual (USD)", asset: "Activo objetivo",
  capAsset: "Activo con tope", capPct: "Peso máximo (%)", noCap: "Sin tope",
  help: "El objetivo mide compras; no las limita. El tope bloquea una propuesta que dejaría a ese activo por encima de su peso en el portfolio paper.",
  save: "Guardar plan", saving: "Guardando…", saved: "Plan guardado.",
  reportTitle: "Actividad del mes", period: "Período del informe (UTC)", month: "Mes", year: "Año",
  inProgress: "Mes en curso", buys: "Gastado en compras", sells: "Recibido por ventas", fees: "Comisiones totales registradas",
  feeUnknown: "Desconocidas", known: "Subtotal conocido de comisiones", notApplicable: "Sin operaciones",
  ledger: "Datos del ledger paper. Es actividad, no rentabilidad de mercado.",
  missing: "No se pudieron conciliar algunos movimientos. Solo se incluyen las operaciones que coinciden.",
  fills: (n: number) => n === 1 ? "1 operación conciliada" : n + " operaciones conciliadas",
  missingFees: (n: number) => n === 1 ? "1 operación sin comisión registrada" : n + " operaciones sin comisión registrada",
  noPlan: "No había un plan vigente en este mes.",
  targetHeading: "Objetivo de aporte", matched: "Gastado en este objetivo", targetMet: "Objetivo alcanzado", below: "Por debajo del objetivo", unverifiable: "No verificable",
  historyHelp: "Los cambios rigen al instante. Cada versión cuenta las compras de su vigencia; los objetivos no se prorratean ni se suman.",
  historyTitle: "Historial de revisiones", historyEmpty: "Todavía no hay revisiones.",
  scheduleTitle: "Aportes programados", scheduleHelp: "El día de aporte solo registra una expectativa. Nada se cotiza ni se compra solo: un aporte vencido se convierte en propuesta cuando lo preparás acá, con el mismo tope y la misma firma.",
  contributionDay: "Día del aporte (1–28)", dayOff: "Sin aportes programados",
  noOffers: "Todavía no hay un aporte pendiente.", statusDue: "Pendiente", statusCovered: "Cubierto", statusUpcoming: "Programado", statusUnverified: "No verificable",
  prepare: "Preparar aporte", preparing: "Preparando…", dueOn: "vence", planned: "planificado",
  missingAmount: (value: string) => "Faltan " + value + " para el objetivo del mes",
  colWhen: "Vigente desde (UTC)", colAmount: "Objetivo mensual", colCap: "Tope de concentración", currentBadge: "actual",
  loading: "Cargando…", retry: "Recargar", loadError: "No pudimos cargar tu plan paper. Probá de nuevo.",
  unknownError: "Algo falló. Probá de nuevo.",
  invalid: "Ingresá un importe positivo con hasta dos decimales, un activo disponible y, si hay tope, un máximo entre 0% y 100%.",
  badMonth: "Elegí un mes válido que no sea posterior al mes actual en UTC.",
  accepted: "Plan paper verificado · sin tope de concentración.",
  check: (p: string, symbol: string, cap: string) => symbol + ": proyección " + p + "% · tope " + cap + "% · se verifica al firmar.",
  blocked: (p: string, symbol: string, cap: string) => "Tu plan paper bloqueó la propuesta: " + symbol + " quedaría en " + p + "% (tope " + cap + "%).",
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

export function planErrorText(e: ApiError, en: boolean, locale: string, fallback?: string) {
  const s = copy(en);
  if (e.code === "PLAN_CAP_EXCEEDED" && e.details) {
    const c = e.details;
    return s.blocked(pct(c.projectedBps, locale), c.symbol, pct(c.capBps, locale));
  }
  const errors: Record<string, string> = {
    PLAN_DATA_UNAVAILABLE: s.noData, PLAN_BALANCE_CHANGED: s.noBalance,
    PLAN_CHANGED: s.planChanged, PLAN_INVALID: s.invalid, PLAN_EDIT_CONFLICT: s.planChanged,
    PLAN_MONTH_INVALID: s.badMonth, PLAN_REQUEST_REPLAY: s.replay, PLAN_REQUEST_ID_REQUIRED: s.request,
    QUOTE_EXPIRED: s.expired, confirmation_expired: s.expired, CONFIRMATION_NOT_PENDING: s.planChanged,
    CONFIRMATION_SUPERSEDED: s.planChanged,
  };
  if (e.code && Object.hasOwn(errors, e.code)) return errors[e.code];
  return fallback ?? e.message;
}
export function mountPlanPage(app: HTMLElement, version: unknown, api: Api, en: boolean, locale: string, options?: { navigate?: (path: string) => void }): boolean {
  if (version !== 1) return false;
  const navigate = options?.navigate ?? ((path: string) => location.assign(path));
  const s = copy(en);
  const doc = app.ownerDocument;
  const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const split = (value: string) => {
    const [whole, fraction = ""] = value.split(".");
    return { whole, fraction };
  };
  const money = (value: string) => {
    const { whole, fraction } = split(value);
    const part = fraction.padEnd(2, "0");
    const mark = (1.5).toLocaleString(locale).charAt(1);
    return "US$ " + BigInt(whole).toLocaleString(locale) + mark + part;
  };
  const moneyTrimmed = (value: string) => {
    const { whole, fraction } = split(value);
    const part = fraction.replace(/0+$/, "").padEnd(2, "0");
    const mark = (1.5).toLocaleString(locale).charAt(1);
    return "US$ " + BigInt(whole).toLocaleString(locale) + mark + part;
  };
  const sol = (lamports: string) => {
    const padded = lamports.padStart(10, "0");
    const mark = (1.5).toLocaleString(locale).charAt(1);
    return BigInt(padded.slice(0, -9)).toLocaleString(locale) + mark + padded.slice(-9).replace(/0+$/, "").padEnd(1, "0") + " SOL";
  };
  const utcStamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
  const when = (iso: string) => utcStamp.format(new Date(iso)) + " UTC";
  const monthNames = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });

  const page = h("section", "planpage");
  page.setAttribute("aria-labelledby", "planPageTitle");
  const inner = h("div", "planpage-inner");
  const back = h("a", "planpage-back", "← " + s.back);
  back.setAttribute("href", "/");
  const head = h("header", "planpage-head");
  head.append(h("p", "planpage-kicker", s.kicker), h("h1", "", s.pageTitle));
  head.lastElementChild!.id = "planPageTitle";
  head.append(h("p", "planpage-lede", s.rules));
  const hero = h("div", "plan-hero");

  const form = h("form", "planpage-card plan-form");
  form.setAttribute("novalidate", "");
  form.append(h("h2", "", s.formTitle), h("p", "plan-help", s.help));
  const fields = h("div", "plan-fields");
  const field = (label: string, control: HTMLElement) => {
    const wrap = h("label");
    wrap.append(h("span", "", label), control);
    fields.append(wrap);
    return control;
  };
  const amount = field(s.amount, h("input")) as HTMLInputElement;
  amount.name = "monthlyUsd";
  amount.type = "text";
  amount.inputMode = "decimal";
  amount.autocomplete = "off";
  amount.maxLength = 10;
  const target = field(s.asset, h("select")) as HTMLSelectElement;
  target.name = "targetSymbol";
  const capAsset = field(s.capAsset, h("select")) as HTMLSelectElement;
  capAsset.name = "capSymbol";
  const dayField = field(s.contributionDay, h("input")) as HTMLInputElement;
  dayField.name = "contributionDay";
  dayField.type = "number";
  dayField.min = "0";
  dayField.max = "28";
  dayField.step = "1";
  dayField.placeholder = s.dayOff;
  const capPct = field(s.capPct, h("input")) as HTMLInputElement;
  capPct.name = "capPercent";
  capPct.type = "text";
  capPct.inputMode = "decimal";
  capPct.autocomplete = "off";
  capPct.maxLength = 6;
  const formFoot = h("div", "plan-form-foot");
  const save = h("button", "btn-light", s.save);
  save.type = "submit";
  const formMsg = h("p", "plan-form-message");
  formMsg.setAttribute("role", "status");
  formMsg.setAttribute("aria-live", "polite");
  formFoot.append(save, formMsg);
  form.append(fields, formFoot);

  const reportCard = h("section", "planpage-card plan-report");
  const reportHead = h("div", "plan-report-head");
  reportHead.append(h("h2", "", s.reportTitle));
  const period = h("div", "plan-period");
  period.append(h("span", "plan-period-label", s.period));
  const month = h("select") as HTMLSelectElement;
  month.name = "reportMonth";
  month.setAttribute("aria-label", s.month);
  const year = h("input") as HTMLInputElement;
  year.name = "reportYear";
  year.type = "number";
  year.min = "1000";
  year.step = "1";
  year.setAttribute("aria-label", s.year);
  period.append(month, year);
  reportHead.append(period);
  const reportBody = h("div", "plan-report-body");
  reportCard.append(reportHead, reportBody);

  const scheduleCard = h("section", "planpage-card plan-schedule");
  scheduleCard.append(h("h2", "", s.scheduleTitle), h("p", "plan-help", s.scheduleHelp));
  const scheduleBody = h("div", "plan-schedule-body");
  const scheduleMsg = h("p", "plan-caution");
  scheduleMsg.setAttribute("role", "status");
  scheduleMsg.setAttribute("aria-live", "polite");
  scheduleCard.append(scheduleBody, scheduleMsg);

  const historyCard = h("section", "planpage-card plan-history");
  historyCard.append(h("h2", "", s.historyTitle));
  const historyBody = h("div", "plan-history-body");
  historyCard.append(historyBody);

  const grid = h("div", "planpage-grid");
  grid.append(form, reportCard);
  inner.append(back, head, hero, grid, scheduleCard, historyCard);
  page.append(inner);
  app.append(page);

  for (let i = 0; i < 12; i++) {
    const option = h("option", "", monthNames.format(new Date(Date.UTC(2020, i, 1))));
    option.value = String(i + 1).padStart(2, "0");
    month.append(option);
  }
  let current: Plan | null = null;
  let ordinal = 0;
  let pendingRequest: string | null = null;
  let busy = false;
  const errorText = (err: unknown) => planErrorText(err as ApiError, en, locale, s.unknownError);

  const updateCap = () => {
    capPct.disabled = !capAsset.value;
    capPct.required = false;
  };
  capAsset.addEventListener("change", updateCap);

  function renderHero() {
    hero.replaceChildren();
    if (!current) {
      hero.classList.add("is-empty");
      hero.append(h("p", "k", s.emptyTitle), h("p", "hero-body", s.emptyBody));
      return;
    }
    hero.classList.remove("is-empty");
    const line = h("div", "hero-line");
    line.append(h("p", "k", s.summaryTarget), h("p", "v num", money(current.monthlyUsd)), h("p", "sym", current.targetSymbol));
    const side = h("div", "hero-side");
    side.append(h("p", "k", s.summaryCap),
      h("p", "v2 num", current.cap ? current.cap.symbol + " · " + pct(current.cap.bps, locale) + "%" : s.summaryNoCap));
    side.append(h("p", "t", s.effective + " " + when(current.effectiveAt) + (ordinal ? " · " + s.revisionLabel + " " + ordinal : "")));
    hero.append(line, side);
  }

  function renderSchedule(items: Offer[]) {
    scheduleBody.replaceChildren();
    scheduleMsg.textContent = "";
    if (!items.length) {
      scheduleBody.append(h("p", "plan-note", s.noOffers));
      return;
    }
    const labels: Record<Offer["status"], string> = {
      due: s.statusDue, covered: s.statusCovered, upcoming: s.statusUpcoming, unverified: s.statusUnverified,
    };
    for (const item of items) {
      const row = h("div", "plan-offer");
      const left = h("div");
      left.append(h("strong", "", item.period + " · " + money(item.amountUsd)),
        h("p", "mut", s.dueOn + " " + item.dueDate + " · " + s.statusCovered.toLowerCase() + " " + moneyTrimmed(item.boughtUsd) + " / " + money(item.amountUsd)));
      const right = h("div", "plan-offer-action");
      right.append(h("span", "plan-status " + item.status, labels[item.status]));
      if (item.status === "due") {
        const button = h("button", "btn-light plan-prepare", s.prepare) as HTMLButtonElement;
        button.type = "button";
        button.addEventListener("click", async () => {
          if (button.disabled) return;
          button.disabled = true;
          button.textContent = s.preparing;
          try {
            const prepared = await api("POST", "/api/v1/paper-plan/offers/" + encodeURIComponent(item.id) + "/prepare", {});
            navigate(prepared.signingPath);
          } catch (err) {
            button.disabled = false;
            button.textContent = s.prepare;
            scheduleMsg.textContent = errorText(err);
          }
        });
        right.append(button);
      }
      row.append(left, right);
      scheduleBody.append(row);
    }
    scheduleBody.append(h("p", "plan-note", s.scheduleHelp));
  }

  function renderHistory(items: Plan[]) {
    ordinal = items.length;
    renderHero();
    historyBody.replaceChildren();
    if (!items.length) {
      historyBody.append(h("p", "mut", s.historyEmpty));
      return;
    }
    const table = h("table", "plan-table");
    const caption = h("caption", "plan-visually-hidden", s.historyTitle);
    const thead = h("thead");
    const headRow = h("tr");
    for (const label of [s.colWhen, s.colAmount, s.colCap]) headRow.append(h("th", "", label));
    thead.append(headRow);
    const tbody = h("tbody");
    items.forEach((item, index) => {
      const row = h("tr");
      if (index === 0) row.className = "is-current";
      const stamp = h("td");
      stamp.append(h("span", "num", when(item.effectiveAt)));
      if (index === 0) stamp.append(h("span", "plan-badge", s.currentBadge));
      row.append(stamp, h("td", "num", money(item.monthlyUsd) + " · " + item.targetSymbol),
        h("td", "num", item.cap ? item.cap.symbol + " · " + pct(item.cap.bps, locale) + "%" : s.noCap));
      tbody.append(row);
    });
    table.append(caption, thead, tbody);
    historyBody.append(table, h("p", "plan-note", s.historyHelp));
  }

  function renderReport(m: Month) {
    reportBody.replaceChildren();
    const totals = h("dl", "plan-totals");
    const metric = (label: string, value: string, aside?: string) => {
      const cell = h("div");
      cell.append(h("dt", "", label), h("dd", "num", value));
      if (aside) cell.append(h("p", "mut", aside));
      totals.append(cell);
    };
    const feeValue = m.fees.totalLamports !== null ? sol(m.fees.totalLamports)
      : (m.reconciledFills || m.unreconciledFills) ? s.feeUnknown : s.notApplicable;
    const evidence = [
      m.fees.totalLamports === null && m.fees.knownLamports !== null ? s.known + ": " + sol(m.fees.knownLamports) : "",
      m.fees.fillsWithoutKnownFee ? s.missingFees(m.fees.fillsWithoutKnownFee) : "",
    ].filter(Boolean).join(" · ");
    metric(s.buys, money(m.buyUsd));
    metric(s.sells, money(m.sellUsd));
    metric(s.fees, feeValue, evidence);
    reportBody.append(totals, h("p", "plan-note", s.ledger));
    if (m.unreconciledFills) reportBody.append(h("p", "plan-caution", s.missing));
    const targets = h("section", "plan-targets");
    const targetHead = h("div", "plan-section-head");
    targetHead.append(h("h3", "", s.targetHeading), h("span", "mut", m.closed ? s.fills(m.reconciledFills) : s.inProgress));
    targets.append(targetHead);
    if (!m.revisions.length) targets.append(h("p", "plan-note", s.noPlan));
    for (const rev of [...m.revisions].reverse()) {
      const line = h("div", "plan-target-line");
      const desc = h("div");
      desc.append(h("strong", "", rev.plan.targetSymbol),
        h("p", "mut", s.effective + " " + when(rev.plan.effectiveAt)),
        h("p", "mut", rev.plan.cap ? s.summaryCap + ": " + rev.plan.cap.symbol + " · " + pct(rev.plan.cap.bps, locale) + "%" : s.summaryNoCap));
      const value = h("div", "plan-target-value");
      const state = rev.targetReached === null ? s.unverifiable : rev.targetReached ? s.targetMet : s.below;
      value.append(h("span", "mut", s.matched),
        h("strong", "num", moneyTrimmed(rev.targetBuyUsd) + " / " + money(rev.plan.monthlyUsd)),
        h("span", rev.targetReached === true ? "up" : "mut", state));
      if (rev.shortfallUsd && rev.shortfallUsd !== "0.000000") value.append(h("span", "plan-drift", s.missingAmount(moneyTrimmed(rev.shortfallUsd))));
      line.append(desc, value);
      targets.append(line);
    }
    reportBody.append(targets);
  }

  function fillForm(config: { plan: Plan | null; assets: string[] }) {
    current = config.plan;
    const options = (values: string[]) => values.map(value => {
      const option = h("option", "", value || s.noCap);
      option.value = value;
      return option;
    });
    target.replaceChildren(...options(config.assets));
    capAsset.replaceChildren(...options([""].concat(config.assets)));
    amount.value = current ? (en ? current.monthlyUsd : current.monthlyUsd.replace(".", ",")) : "";
    if (current) target.value = current.targetSymbol;
    capAsset.value = current && current.cap ? current.cap.symbol : "";
    capPct.value = current && current.cap ? String(current.cap.bps / 100).replace(".", en ? "." : ",") : "";
    dayField.value = current && current.contributionDay ? String(current.contributionDay) : "";
    updateCap();
    renderHero();
  }

  async function loadReport() {
    const id = month.value && year.value ? year.value + "-" + month.value : "";
    reportBody.replaceChildren(h("p", "mut", s.loading));
    try {
      const data = await api("GET", "/api/v1/paper-plan/month?month=" + encodeURIComponent(id));
      renderReport(data as Month);
    } catch (err) {
      reportBody.replaceChildren(h("p", "plan-caution", errorText(err)));
    }
  }

  async function load(initial: boolean) {
    if (initial) {
      const now = new Date().toISOString().slice(0, 7).split("-");
      year.max = year.value = now[0];
      month.value = now[1];
    }
    historyBody.replaceChildren(h("p", "mut", s.loading));
    try {
      const [config, history, offers] = await Promise.all([
        api("GET", "/api/v1/paper-plan"),
        api("GET", "/api/v1/paper-plan/revisions"),
        api("GET", "/api/v1/paper-plan/offers"),
      ]);
      fillForm(config);
      renderHistory((history.items || []) as Plan[]);
      renderSchedule((offers.items || []) as Offer[]);
    } catch (err) {
      historyBody.replaceChildren(h("p", "plan-caution", errorText(err)));
      return;
    }
    await loadReport();
  }

  const changePeriod = () => {
    if (busy) return;
    if (!year.value || Number(year.value) < 1000) {
      formMsg.textContent = s.badMonth;
      return;
    }
    void loadReport();
  };
  month.addEventListener("change", changePeriod);
  year.addEventListener("change", changePeriod);

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    const clean = (value: string) => value.trim().replace(",", ".");
    const valid = (value: string) => {
      const { whole, fraction } = split(value);
      return whole.length > 0 && whole.length <= 7 && whole.split("").every(c => c >= "0" && c <= "9") &&
        fraction.split("").every(c => c >= "0" && c <= "9") && fraction.length <= 2;
    };
    const value = clean(amount.value);
    const percent = clean(capPct.value);
    if (!valid(value) || Number(value) <= 0 || (capAsset.value && (!valid(percent) || Number(percent) > 100))) {
      formMsg.textContent = s.invalid;
      return;
    }
    busy = true;
    save.disabled = true;
    save.textContent = s.saving;
    formMsg.textContent = "";
    pendingRequest = pendingRequest ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
    try {
      await api("POST", "/api/v1/paper-plan", {
        expectedRevision: current ? current.revision : 0,
        contributionDay: dayField.value ? Number(dayField.value) : 0,
        monthlyUsd: value,
        targetSymbol: target.value,
        cap: capAsset.value ? { symbol: capAsset.value, bps: Math.round(Number(percent) * 100) } : null,
        requestId: pendingRequest,
      });
      pendingRequest = null;
      formMsg.textContent = s.saved;
      await load(false);
    } catch (err) {
      formMsg.textContent = errorText(err);
    } finally {
      busy = false;
      save.disabled = false;
      save.textContent = s.save;
    }
  });

  void load(true);
  return true;
}

export function planTriggerLabel(en: boolean) { return copy(en).trigger; }

export function mountPlanUnavailable(app: HTMLElement, en: boolean) {
  const doc = app.ownerDocument;
  const page = doc.createElement("section");
  page.className = "planpage";
  const inner = doc.createElement("div");
  inner.className = "planpage-inner";
  const back = doc.createElement("a");
  back.className = "planpage-back";
  back.setAttribute("href", "/");
  back.textContent = "← " + copy(en).back;
  const title = doc.createElement("h1");
  title.textContent = copy(en).pageTitle;
  const note = doc.createElement("p");
  note.className = "planpage-lede";
  note.textContent = en
    ? "This server doesn’t offer the paper plan yet. The chat and portfolio work as usual."
    : "Este servidor todavía no ofrece el plan paper. El chat y el portfolio funcionan como siempre.";
  inner.append(back, title, note);
  page.append(inner);
  app.append(page);
}
