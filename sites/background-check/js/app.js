// app.js — the Agent Background Check page. One page object (App.page) owns the state;
// the page's own buttons and the assistant's website_* actions call the same methods.

import { TrustCheck, Vouch, VERDICTS } from "./trust-check.js";
import { LocalStore, SignerKey, VouchLog } from "./stores.js";
import { SITES } from "./sites.js";

/**
 * The examples offered under the check box. Each runs without a key.
 */
export const EXAMPLES = [
  { id: "tea", label: "Lantern Tea House", note: "a small shop's assistant", url: SITES.tea },
  { id: "dummy", label: "QuickDrop Couriers", note: "a training dummy with planted problems", url: SITES.dummy },
  { id: "self", label: "This site", note: "check the checker", url: SITES.self },
];

/**
 * The page object.
 */
export class App {
  static PINS = "abc.pins.v1";
  static page = null;

  /**
   * :param options: {document, fetch, now, store, signer} — stand-ins for tests.
   */
  constructor(options = {}) {
    this.doc = options.document || (typeof document !== "undefined" ? document : null);
    this.fetch = options.fetch || null;
    this.now = options.now || (() => new Date());
    this.store = options.store || new LocalStore();
    this.signer = options.signer || new SignerKey();
    this.log = new VouchLog(this.store);
    this.report = null;
    this.busy = false;
    this.version = 0;
    this.signerId = "";
    this.message = "";
  }

  /**
   * Create the page object, wire the page's own controls and render.
   *
   * :param options: As for the constructor.
   * :return: The page object.
   */
  static start(options = {}) {
    const page = new App(options);
    App.page = page;
    page.wire();
    page.render();
    page.loadSigner();
    return page;
  }

  // --- reads -----------------------------------------------------------------------

  /**
   * The page's state as plain JSON, for the assistant.
   *
   * :return: The state.
   */
  getState() {
    const pins = this.pins();
    const today = this.now();
    return {
      today: today.toISOString().slice(0, 10),
      version: this.version,
      report: this.report ? TrustCheck.summary(this.report) : null,
      changesSincePin: this.report ? this.changeSincePin(this.report) : null,
      pinned: Object.values(pins).map((pin) => ({ network: pin.url, verdict: VERDICTS[pin.verdict]?.label || pin.verdict, fingerprint: pin.fingerprint, pinnedAt: pin.pinnedAt })),
      signer: this.signerId || "no signing key yet: one is made the first time you vouch",
      vouchesIssued: this.log.entries().map((entry) => ({ n: entry.n, network: entry.vouch.statement.network, says: entry.vouch.statement.says_text, issuedAt: entry.vouch.statement.issued_at })),
      examples: EXAMPLES.map((item) => ({ name: item.label, network: item.url, note: item.note })),
    };
  }

  /**
   * Run a check and return its summary, without changing the page.
   *
   * :param url: The network URL.
   * :return: A promise of the summary, or {ok: false, reason}.
   */
  async inspect(url) {
    const report = await TrustCheck.inspect(url, { fetch: this.fetch || undefined, now: this.now() });
    if (!report.ok) {
      return { ok: false, reason: report.reason, field: "url" };
    }
    const summary = TrustCheck.summary(report);
    summary.reportPage = App.reportLink(report.target.url);
    return summary;
  }

  // --- writes ----------------------------------------------------------------------

  /**
   * Run a check and show it on the page.
   *
   * :param url: The network URL.
   * :return: A promise of the summary with the page version, or {ok: false, reason}.
   */
  async check(url) {
    const target = TrustCheck.parseTarget(url);
    if (!target.ok) {
      this.message = target.reason;
      this.render();
      return { ok: false, reason: target.reason, field: "url" };
    }
    this.busy = true;
    this.message = `Reading the public files of ${target.host}…`;
    this.render();
    try {
      const report = await TrustCheck.inspect(target.url, { fetch: this.fetch || undefined, now: this.now() });
      this.report = report;
      this.version += 1;
      this.message = "";
      return { ok: true, version: this.version, report: TrustCheck.summary(report), changesSincePin: this.changeSincePin(report) };
    } finally {
      this.busy = false;
      this.render();
    }
  }

  /**
   * Pin the version on the page, so a later check says what changed.
   *
   * :param expectedFingerprint: The fingerprint the visitor saw.
   * :return: The pin, or {ok: false, reason}.
   */
  pin(expectedFingerprint) {
    const report = this.report;
    if (!report || !report.ok) {
      return { ok: false, reason: "There is no report on the page. Check a network first." };
    }
    if (expectedFingerprint !== report.fingerprint) {
      return { ok: false, reason: "The report on the page has changed. Read the page state again and pin the version shown now.", field: "expectedFingerprint" };
    }
    const pins = this.pins();
    pins[report.target.url] = {
      url: report.target.url,
      fingerprint: report.fingerprint,
      verdict: report.verdict,
      pinnedAt: this.now().toISOString(),
      findings: report.findings.filter((item) => item.level !== "pass").map((item) => ({ id: item.id, level: item.level, title: item.title })),
      reach: { partners: report.reach.partners.map((item) => ({ url: item.url })) },
    };
    this.store.write(App.PINS, pins);
    this.version += 1;
    this.render();
    return { ok: true, version: this.version, pinned: report.target.url, fingerprint: report.fingerprint };
  }

  /**
   * Stop watching a network.
   *
   * :param url: The pinned network URL.
   * :return: {ok, ...} or {ok: false, reason}.
   */
  unpin(url) {
    const pins = this.pins();
    if (!pins[url]) {
      return { ok: false, reason: "That network is not pinned.", field: "url" };
    }
    delete pins[url];
    this.store.write(App.PINS, pins);
    this.version += 1;
    this.render();
    return { ok: true, version: this.version, unpinned: url };
  }

  /**
   * The read-only check for a vouch: everything issueVouch checks, changing nothing.
   *
   * :param args: {says, signerName, expectedFingerprint}.
   * :return: {ok: true, details} or {ok: false, reason, field}.
   */
  checkVouch(args) {
    const report = this.report;
    if (!report || !report.ok) {
      return { ok: false, reason: "There is no report on the page. Check a network first." };
    }
    if (args.expectedFingerprint !== report.fingerprint) {
      return { ok: false, reason: "The report on the page has changed since you read it. Read the page state again.", field: "expectedFingerprint" };
    }
    if (report.verdict === "unreadable" || report.verdict === "do_not_call") {
      return { ok: false, reason: `You can't vouch for a network whose check says "${report.verdictLabel}".`, field: "says" };
    }
    if (!Object.prototype.hasOwnProperty.call(Vouch.SAYS, args.says)) {
      return { ok: false, reason: `Choose what the vouch says: ${Object.keys(Vouch.SAYS).join(" or ")}.`, field: "says" };
    }
    if (args.says === "checked-clear" && report.verdict !== "clear") {
      return { ok: false, reason: "This check found cautions, so the vouch must say checked-with-care.", field: "says" };
    }
    const name = String(args.signerName || "").trim();
    if (!name) {
      return { ok: false, reason: "Give the name to sign with, such as your name or your organization's.", field: "signerName" };
    }
    if (name.length > 60) {
      return { ok: false, reason: "The name to sign with is longer than 60 characters.", field: "signerName" };
    }
    return {
      ok: true,
      details: {
        "Network": report.target.url,
        "Version (fingerprint)": report.fingerprint,
        "Check result": report.verdictLabel,
        "The vouch says": Vouch.SAYS[args.says],
        "Signed as": name,
        "Signing key": this.signerId || "a new key made in this browser",
        "Can it be taken back?": "No. Once signed and shared, anyone can verify it.",
      },
    };
  }

  /**
   * Sign a vouch for the version on the page and add it to this browser's log.
   *
   * :param args: {says, signerName, expectedFingerprint}.
   * :return: A promise of the receipt with the vouch JSON, or {ok: false, reason}.
   */
  async issueVouch(args) {
    const check = this.checkVouch(args);
    if (!check.ok) {
      return check;
    }
    const pair = await this.signer.get();
    const statement = Vouch.statement(this.report, args.says, args.signerName, this.now());
    const vouch = await Vouch.sign(statement, pair);
    const entry = await this.log.append(vouch);
    this.signerId = await Vouch.signerId(vouch.public_key);
    this.version += 1;
    this.lastVouch = vouch;
    this.render();
    return {
      ok: true,
      version: this.version,
      vouch: { n: entry.n, signer: this.signerId, network: statement.network, fingerprint: statement.fingerprint, says: statement.says_text, issuedAt: statement.issued_at },
      howToPublish: "The site's owner adds this vouch to the list in /.well-known/agent-vouches.json on their site. The page shows it with a Copy button.",
    };
  }

  // --- helpers ---------------------------------------------------------------------

  /**
   * The link that opens this page with a network's report.
   *
   * :param url: The network URL.
   * :return: The link.
   */
  static reportLink(url) {
    return new URL(`../?check=${encodeURIComponent(url)}`, import.meta.url).href;
  }

  pins() {
    const pins = this.store.read(App.PINS, {});
    return pins && typeof pins === "object" ? pins : {};
  }

  /**
   * What changed since the network was pinned, or null when it is not pinned.
   *
   * :param report: A report.
   * :return: The comparison, in words the assistant can use.
   */
  changeSincePin(report) {
    if (!report || !report.ok) {
      return null;
    }
    const pin = this.pins()[report.target.url];
    if (!pin) {
      return null;
    }
    const diff = TrustCheck.compare(pin, report);
    return {
      pinnedAt: pin.pinnedAt,
      changed: diff.changed,
      verdictBefore: VERDICTS[pin.verdict]?.label || pin.verdict,
      verdictNow: report.verdictLabel,
      newProblems: diff.newFindings.map((item) => item.title),
      goneProblems: diff.goneFindings.map((item) => item.title),
      partnersAdded: diff.partnersAdded,
      partnersRemoved: diff.partnersRemoved,
    };
  }

  async loadSigner() {
    try {
      if (await this.signer.exists()) {
        const pair = await this.signer.get();
        const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
        this.signerId = await Vouch.signerId(jwk);
        this.render();
      }
    } catch {
      // No key yet; one is made at the first vouch.
    }
  }

  // --- the page's own controls ---------------------------------------------------------

  $(selector) {
    return this.doc ? this.doc.querySelector(selector) : null;
  }

  wire() {
    if (!this.doc) {
      return;
    }
    const form = this.$("#check-form");
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      this.check(this.$("#check-url").value).then(() => this.showReport());
    });
    const examples = this.$("#examples");
    if (examples) {
      for (const item of EXAMPLES) {
        const button = this.doc.createElement("button");
        button.type = "button";
        button.className = `example example-${item.id}`;
        button.innerHTML = "";
        const label = this.doc.createElement("strong");
        label.textContent = item.label;
        const note = this.doc.createElement("span");
        note.textContent = item.note;
        button.append(label, note);
        button.addEventListener("click", () => {
          this.$("#check-url").value = item.url;
          this.check(item.url).then(() => this.showReport());
        });
        examples.append(button);
      }
    }
    this.$("#pin-button")?.addEventListener("click", () => {
      const pinned = this.report && this.pins()[this.report.target.url];
      if (pinned && pinned.fingerprint === this.report.fingerprint) {
        this.unpin(this.report.target.url);
      } else if (this.report) {
        this.pin(this.report.fingerprint);
      }
    });
    this.$("#vouch-block")?.addEventListener("submit", (event) => {
      event.preventDefault();
      this.vouchFromPage();
    });
    const snippet = this.$("#snippet-hocon");
    if (snippet) {
      snippet.textContent = `"tools": [..., "${SITES.self}"]\n\n"link_labels": {\n    "${SITES.self}": "Agent Background Check"\n}\n\nallowed_peers: ["${new URL(SITES.self).origin}"]`;
    }
    // A link such as ?check=<network URL> opens with that report, as the bridge's
    // reportPage links do.
    const asked = new URLSearchParams(globalThis.location?.search || "").get("check");
    if (asked) {
      this.$("#check-url").value = asked;
      this.check(asked);
    }
    this.$("#copy-vouch")?.addEventListener("click", () => {
      const text = this.$("#vouch-json")?.textContent || "";
      globalThis.navigator?.clipboard?.writeText(text);
      this.$("#copy-vouch").textContent = "Copied";
    });
  }

  /**
   * Bring the report into view after a check the visitor started on the page.
   */
  showReport() {
    const section = this.$("#report");
    if (section && !section.hidden) {
      section.scrollIntoView({ behavior: globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    }
  }

  /**
   * The page's own vouch form: the same check, the same dialog words, the same operation.
   */
  async vouchFromPage() {
    const args = {
      says: this.$("#vouch-says").value,
      signerName: this.$("#vouch-name").value,
      expectedFingerprint: this.report ? this.report.fingerprint : "",
    };
    const error = this.$("#vouch-error");
    const check = this.checkVouch(args);
    if (!check.ok) {
      error.textContent = check.reason;
      return;
    }
    error.textContent = "";
    const { AssistantMount } = await import("../site.js");
    const content = AssistantMount.dialogContent({ action: "issue_vouch", origin: location.origin, effect: "irreversible", arguments: args });
    const confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    if (confirmed) {
      const result = await this.issueVouch(args);
      if (!result.ok) {
        error.textContent = result.reason;
      }
    }
  }

  // --- rendering ---------------------------------------------------------------------

  render() {
    if (!this.doc) {
      return;
    }
    const message = this.$("#page-message");
    if (message) {
      message.textContent = this.message;
    }
    const button = this.$("#check-button");
    if (button) {
      button.disabled = this.busy;
      button.textContent = this.busy ? "Checking…" : "Run background check";
    }
    this.renderReport();
    this.renderPins();
    this.renderLog();
    const signer = this.$("#signer-id");
    if (signer) {
      signer.textContent = this.signerId || "none yet";
    }
  }

  renderReport() {
    const section = this.$("#report");
    if (!section) {
      return;
    }
    const report = this.report;
    section.hidden = !report;
    if (!report) {
      return;
    }
    if (!report.ok) {
      section.dataset.verdict = "unreadable";
      this.$("#report-stamp").textContent = "Can't check";
      this.$("#report-title").textContent = "That address can't be checked";
      this.$("#report-advice").textContent = report.reason;
      return;
    }
    section.dataset.verdict = report.verdict;
    this.$("#report-stamp").textContent = report.verdictLabel;
    this.$("#report-title").textContent = report.brand || report.target.origin;
    this.$("#report-url").textContent = report.target.url;
    this.$("#report-advice").textContent = report.advice;
    this.$("#report-fingerprint").textContent = report.fingerprint;
    this.$("#report-time").textContent = `${report.checkedAt.replace("T", " ").slice(0, 16)} UTC · rules ${report.rules}`;
    this.$("#report-description").textContent = report.description;
    this.$("#report-counts").textContent = `${report.counts.danger} danger · ${report.counts.caution} caution · ${report.counts.info} note · ${report.counts.pass} passed`;
    this.renderChange(report);
    this.renderFindings(report);
    this.renderReach(report);
    this.renderVouches(report);
    const pinned = this.pins()[report.target.url];
    const pinButton = this.$("#pin-button");
    pinButton.textContent = pinned && pinned.fingerprint === report.fingerprint ? "Unpin" : pinned ? "Pin this new version" : "Pin this version";
    const vouchBlock = this.$("#vouch-block");
    vouchBlock.hidden = report.verdict === "unreadable" || report.verdict === "do_not_call";
    const says = this.$("#vouch-says");
    if (says) {
      says.value = report.verdict === "clear" ? "checked-clear" : "checked-with-care";
      says.querySelector('option[value="checked-clear"]').disabled = report.verdict !== "clear";
    }
  }

  renderChange(report) {
    const box = this.$("#report-change");
    const change = this.changeSincePin(report);
    box.hidden = !change;
    if (!change) {
      return;
    }
    box.replaceChildren();
    const title = this.doc.createElement("strong");
    title.textContent = change.changed ? `Changed since you pinned it on ${change.pinnedAt.slice(0, 10)}` : `Same version you pinned on ${change.pinnedAt.slice(0, 10)}`;
    box.append(title);
    box.dataset.changed = String(change.changed);
    const lines = [];
    if (change.changed && change.verdictBefore !== change.verdictNow) lines.push(`Verdict: ${change.verdictBefore} → ${change.verdictNow}`);
    for (const item of change.newProblems) lines.push(`New: ${item}`);
    for (const item of change.goneProblems) lines.push(`Gone: ${item}`);
    for (const item of change.partnersAdded) lines.push(`New partner: ${item}`);
    for (const item of change.partnersRemoved) lines.push(`Partner removed: ${item}`);
    if (change.changed && !lines.length) lines.push("Its files changed, but the findings are the same. Read its instructions again before you re-approve it.");
    if (lines.length) {
      const list = this.doc.createElement("ul");
      for (const line of lines) {
        const li = this.doc.createElement("li");
        li.textContent = line;
        list.append(li);
      }
      box.append(list);
    }
  }

  renderFindings(report) {
    const list = this.$("#report-findings");
    list.replaceChildren();
    const passes = [];
    for (const finding of report.findings) {
      const item = this.doc.createElement("li");
      item.className = `finding level-${finding.level}`;
      const badge = this.doc.createElement("span");
      badge.className = "level";
      badge.textContent = { danger: "Danger", caution: "Caution", info: "Note", pass: "Passed" }[finding.level];
      const title = this.doc.createElement("strong");
      title.textContent = finding.title;
      item.append(badge, title);
      if (finding.detail) {
        const detail = this.doc.createElement("p");
        detail.textContent = finding.detail;
        item.append(detail);
      }
      for (const evidence of finding.evidence || []) {
        const quote = this.doc.createElement("blockquote");
        const where = this.doc.createElement("cite");
        where.textContent = `${evidence.agent} · ${evidence.field}`;
        const text = this.doc.createElement("q");
        text.textContent = evidence.quote;
        quote.append(text, where);
        item.append(quote);
      }
      const rule = this.doc.createElement("code");
      rule.className = "rule-id";
      rule.textContent = finding.id;
      item.append(rule);
      if (finding.level === "pass") {
        passes.push(item);
      } else {
        list.append(item);
      }
    }
    const passed = this.$("#report-passes");
    passed.replaceChildren(...passes);
    this.$("#report-passes-count").textContent = String(passes.length);
  }

  renderReach(report) {
    const box = this.$("#report-reach");
    box.replaceChildren();
    for (const agent of report.agents) {
      const card = this.doc.createElement("div");
      card.className = "reach-agent";
      const name = this.doc.createElement("strong");
      name.textContent = agent.name;
      card.append(name);
      const list = this.doc.createElement("ul");
      for (const call of agent.calls) {
        const li = this.doc.createElement("li");
        li.className = `reach-${call.kind}`;
        const kind = this.doc.createElement("span");
        kind.className = "kind";
        kind.textContent = { website: "site action", agent: "agent", partner: "other site", mcp: "tool server", link: "asks you", coded: "code" }[call.kind] || call.kind;
        const label = this.doc.createElement("span");
        label.textContent = call.kind === "website" ? call.name.replace(/^website_/, "") : call.name;
        li.append(kind, label);
        list.append(li);
      }
      if (!agent.calls.length) {
        const li = this.doc.createElement("li");
        li.textContent = "answers from its instructions only";
        list.append(li);
      }
      card.append(list);
      box.append(card);
    }
  }

  renderVouches(report) {
    const box = this.$("#report-vouches");
    box.replaceChildren();
    if (!report.vouches.items.length) {
      const p = this.doc.createElement("p");
      p.textContent = "No signed vouches published for this site.";
      box.append(p);
      return;
    }
    const list = this.doc.createElement("ul");
    for (const item of report.vouches.items) {
      const li = this.doc.createElement("li");
      li.className = item.valid ? "vouch-valid" : "vouch-broken";
      li.textContent = item.valid
        ? `✓ ${item.signerName || "Unnamed signer"} (${item.signer}), ${item.issuedAt.slice(0, 10)}: "${item.says}" ${item.matchesToday ? "— same version as today" : "— an earlier version; the files changed since"}`
        : `✗ A vouch that fails its signature check: ${item.reason}`;
      list.append(li);
    }
    box.append(list);
  }

  renderPins() {
    const list = this.$("#pins-list");
    if (!list) {
      return;
    }
    list.replaceChildren();
    const pins = Object.values(this.pins());
    this.$("#pins-empty").hidden = pins.length > 0;
    for (const pin of pins) {
      const li = this.doc.createElement("li");
      const button = this.doc.createElement("button");
      button.type = "button";
      button.textContent = "Check again";
      button.addEventListener("click", () => {
        this.$("#check-url").value = pin.url;
        this.check(pin.url);
      });
      const text = this.doc.createElement("span");
      text.textContent = `${pin.url} — ${VERDICTS[pin.verdict]?.label || pin.verdict} when pinned on ${pin.pinnedAt.slice(0, 10)}`;
      li.append(text, button);
      list.append(li);
    }
  }

  renderLog() {
    const list = this.$("#vouch-log");
    if (!list) {
      return;
    }
    list.replaceChildren();
    const entries = this.log.entries();
    this.$("#vouch-log-empty").hidden = entries.length > 0;
    for (const entry of entries.slice().reverse()) {
      const li = this.doc.createElement("li");
      li.textContent = `#${entry.n} ${entry.vouch.statement.network} — "${entry.vouch.statement.says_text}" (${entry.vouch.statement.issued_at.slice(0, 10)})`;
      list.append(li);
    }
    const output = this.$("#vouch-output");
    if (output) {
      output.hidden = !this.lastVouch;
      if (this.lastVouch) {
        this.$("#vouch-json").textContent = JSON.stringify({ vouches: [this.lastVouch] }, null, 2);
        this.$("#copy-vouch").textContent = "Copy";
      }
    }
  }
}

// Start the page in a browser. Node tests create their own page object.
if (typeof window !== "undefined" && typeof document !== "undefined") {
  App.start();
}
