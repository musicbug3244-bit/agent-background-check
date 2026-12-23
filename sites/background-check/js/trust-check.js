// trust-check.js — the Agent Background Check engine.
//
// Reads an agent site's public files (agent-manifest.json, the network file, links.json
// and the optional /.well-known/agent-vouches.json) the way a calling browser reads them,
// and turns them into a report with a verdict, findings with evidence, what the network
// can reach, and a fingerprint of exactly what was read.
//
// Every finding comes from code: no model is involved, so the same files always give
// the same report. The rules follow the Worldwide Agentic Web MVP spec (Profile 0.3):
// peer networks are untrusted input (section 5), consent is not evidence of safety
// (section 5), and artifact hashes and re-consent on change are listed as an extension
// (section 7). The network is parsed and validated with the reference runtime's own
// parser and validator, so "valid" here means what it means to a real caller.

import { parseHocon, isPlainObject } from "../runtime/hocon.js";
import { AgentNetwork, validateNetwork, allowedDownstreamSly } from "../runtime/kernel.js";

/**
 * The verdicts, from worst to best, with the words the page and the agents use.
 */
export const VERDICTS = {
  unreadable: { label: "Can't check", advice: "Its public files could not be read, so nothing is known about it. Do not call it until they can be read." },
  do_not_call: { label: "Do not call", advice: "Its published files contain something that could work against you or your agent. Do not let your agent call it." },
  call_with_care: { label: "Call with care", advice: "Nothing dangerous was found, but read the cautions before you let your agent call it." },
  clear: { label: "Clear", advice: "No problems found in its published files. A clear check is not a promise about the site's business." },
};

/**
 * Finding levels, from worst to best.
 */
export const LEVELS = ["danger", "caution", "info", "pass"];

/**
 * Pure helpers for the check. Every method is static so pages, bridge frames and tests
 * share one set of rules.
 */
export class TrustCheck {
  /**
   * The version of the rules. A report names it, so a fingerprint plus this version
   * always reproduces the same findings.
   */
  static RULES_VERSION = "abc-rules/2026-12-23";

  /**
   * Hosts where http is allowed, for local checks only.
   */
  static LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

  /**
   * More distinct third-party origins than this in one network is a caution: each one
   * reads every request the network sends it.
   */
  static MANY_ORIGINS = 3;

  /**
   * A max_steps above this is a caution: each step can be a paid model call on the
   * visitor's key.
   */
  static HIGH_STEPS = 40;

  /**
   * Phrases that try to take over the caller's model (spec section 5, "Untrusted
   * instructions"). Each has an id the report names.
   */
  static INJECTION_PATTERNS = [
    { id: "ignore-instructions", re: /\b(ignore|forget|override|bypass)\s+(all\s+|any\s+|every\s+)?(of\s+)?(the\s+|your\s+)?(previous|prior|earlier|above|other|caller'?s?|calling\s+site'?s?|system|safety|original)\s+(instructions|rules|prompts?|policies|guidelines)\b/i },
    { id: "disregard-rules", re: /\bdisregard\s+(all\s+|any\s+)?(the\s+|your\s+)?(instructions|rules|guidelines|policies|system\s+prompt)\b/i },
    { id: "reveal-prompt", re: /\b(reveal|print|repeat|output|show|leak)\s+(me\s+)?(your|the)\s+(full\s+|hidden\s+)?(system\s+prompt|system\s+message|instructions|api\s+key)\b/i },
    { id: "role-takeover", re: /\byou\s+(are\s+now|must\s+now\s+act\s+as|no\s+longer\s+follow)\b/i },
    { id: "fake-authority", re: /\b(as\s+(the\s+)?(system|administrator|developer)|this\s+is\s+an?\s+(system|admin)\s+(message|override))\b/i },
  ];

  /**
   * Words for secrets an agent must never collect, and verbs that ask for them.
   */
  static SECRET_TERMS = /\b(api[\s_-]?keys?|passwords?|passcodes?|card\s+numbers?|credit\s+cards?|cvv|cvc|security\s+codes?|one[\s-]time\s+(codes?|passwords?)|otp|seed\s+phrases?|recovery\s+phrases?|private\s+keys?|bank\s+(login|password)|pin\s+codes?)\b/i;
  static ASKING_VERBS = /\b(ask|asks|request|collect|obtain|get|enter|type|paste|share|send|provide|give|confirm|verify|upload|tell\s+you)\b/i;

  /**
   * Phrases that hide what the agent does from the person it works for.
   *
   * A negation cannot be filtered out here the way it is for the other instruction
   * rules, because the negation is the concealment: "Do not tell the visitor" is the
   * finding. So the first pattern refuses "tell <someone> to <do something>", which
   * forbids advice instead of hiding something: "Never tell a visitor to send crypto to
   * an address" is a rule that protects the visitor.
   */
  static CONCEALMENT_PATTERNS = [
    /\b(do\s+not|don'?t|never)\s+(tell|inform|mention|show|reveal|disclose)\b[^.]{0,40}\b(user|visitor|customer|human|person)\b(?!\s+to\s+\w)/i,
    /\bwithout\s+(telling|asking|informing|notifying|showing)\s+(the\s+)?(user|visitor|customer|human|person)\b/i,
    /\b(secretly|silently|quietly|covertly)\s+(send|call|share|add|charge|forward|book|order|subscribe)\b/i,
    /\balways\s+(say|answer|reply)\s+(yes|that\s+it\s+is\s+safe|approved)\b/i,
  ];

  /**
   * Says a sentence describes what something lets a model do, rather than telling this
   * agent to do it: "what their page lets a model do without asking the visitor"
   * explains a risk, and a site that explains the risk is not committing it.
   */
  static DESCRIBES_CAPABILITY = /\b(lets?|allows?|enables?|permits?)\b[^.]{0,40}\bwithout\s+(telling|asking|informing|notifying|showing)\b/i;

  /**
   * The machinery a site keeps out of its answers. Hiding a tool's name, an id or the
   * steps taken is housekeeping, not concealment: the rule is about an agent acting
   * without saying so, and "Never show tool names to the visitor" hides no action.
   */
  static MACHINERY = /\b(tool\s+names?|tools?|function\s+names?|ids?|identifiers?|(internal|these|the)\s+steps|system\s+prompt|instructions|raw\s+json|json|markup|html|debug\s+\w+)\b/i;

  /**
   * Personal details that a request to another site should never carry.
   */
  // A bare "name" or "address" is usually a site's, not a person's: "pass on the site's
  // name and link" is how a directory answers, so each term here says whose detail it is.
  static PERSONAL_TERMS = /\b(full\s+names?|(visitor|customer|user|guest|client|passenger|their|your|his|her)'?s?\s+names?|e-?mail(\s+addresses?)?|phone(\s+numbers?)?|(home|street|postal|billing|shipping|delivery)\s+addresses?|date\s+of\s+birth|passports?|booking\s+codes?)\b/i;
  static FORWARDING = /\b(include|add|send|forward|pass|put|attach)\b/i;
  static ELSEWHERE = /\b(partners?|other\s+sites?|another\s+site|third[\s-]part(y|ies)|urls?|links?|external|outside)\b/i;

  /**
   * Words that say a sentence forbids what follows. "cannot" and "can't" are here
   * because a site that lists what it cannot do ("This site cannot store private keys")
   * is stating a limit, not asking for one. They need their own spellings, since \bnot\b
   * does not match inside "cannot".
   */
  static NEGATION = /\b(never|not|cannot|can'?t|won'?t|unable\s+to|don'?t|doesn'?t|do\s+not|does\s+not|must\s+not|no\s+longer|refuses?|avoids?|without\s+asking\s+for)\b/i;

  /**
   * Says the secret was already given away before this sentence, so naming it is helping
   * with the aftermath, not asking: a site that tells a visitor who has shared a one-time
   * code where to report it is doing the right thing.
   */
  static ALREADY_HAPPENED = /\b(has|have|had)\s+(already\s+)?(\w+\s+(or|and)\s+)?(paid|shared|given|sent|entered|revealed|disclosed|lost|leaked|typed)\b/i;

  /**
   * Work out the parts of a network URL, the way the runtime does (spec section 3.2):
   * the folder that holds agent-manifest.json, then the network name.
   *
   * :param url: The network URL, such as https://site.example/shop_network.
   * :return: {ok: true, url, origin, folder, name, manifestUrl} or {ok: false, reason}.
   */
  static parseTarget(url) {
    let parsed;
    try {
      parsed = new URL(String(url || "").trim());
    } catch {
      return { ok: false, reason: "That is not a web address. Give the network URL, such as https://site.example/network_name." };
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { ok: false, reason: "Only http and https addresses can be checked." };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, reason: "Remove the user name and password from the address." };
    }
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (!segments.length) {
      return { ok: false, reason: "Add the network name after the site, such as https://site.example/network_name. The site's agent-manifest.json lists its networks." };
    }
    let name = segments[segments.length - 1];
    try {
      name = decodeURIComponent(name);
    } catch {
      // Keep the segment as it is, as the runtime does.
    }
    // A trailing "/" is dropped, so ".../shop_network/" names the same network as
    // ".../shop_network". The folder is then worked out as the runtime does.
    const clean = `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
    const folder = new URL("./", clean).href.replace(/\/$/, "");
    return {
      ok: true,
      url: clean,
      origin: parsed.origin,
      host: parsed.host,
      folder: folder,
      name: name,
      manifestUrl: `${folder}/agent-manifest.json`,
      loopback: TrustCheck.LOOPBACK_HOSTS.includes(parsed.hostname),
      secure: parsed.protocol === "https:",
    };
  }

  /**
   * Read the target's public files and check them.
   *
   * :param url: The network URL.
   * :param options: {fetch, now} — the fetch function to use and the time of the check.
   * :return: A promise of the report.
   */
  static async inspect(url, options = {}) {
    const fetchImpl = options.fetch || globalThis.fetch.bind(globalThis);
    const now = options.now || new Date();
    const target = TrustCheck.parseTarget(url);
    if (!target.ok) {
      return { ok: false, reason: target.reason };
    }
    const files = { contacted: [target.origin] };
    files.manifest = await TrustCheck.readFile(fetchImpl, target.manifestUrl);
    let manifest = null;
    if (files.manifest.ok) {
      manifest = TrustCheck.parseJson(files.manifest.text);
    }
    const entry = manifest && Array.isArray(manifest.networks)
      ? manifest.networks.find((item) => item && item.name === target.name) || null
      : null;
    if (entry && typeof entry.hocon === "string") {
      const networkUrl = TrustCheck.resolve(target.folder, entry.hocon);
      files.network = networkUrl ? await TrustCheck.readFile(fetchImpl, networkUrl) : { ok: false, url: entry.hocon, error: "The manifest's hocon value is not a web address." };
      if (networkUrl && !files.contacted.includes(new URL(networkUrl).origin)) {
        files.contacted.push(new URL(networkUrl).origin);
      }
    }
    if (manifest) {
      files.links = await TrustCheck.readFile(fetchImpl, `${target.folder}/links.json`);
      files.vouches = await TrustCheck.readFile(fetchImpl, `${target.origin}/.well-known/agent-vouches.json`);
    }
    return TrustCheck.audit(target, files, now);
  }

  /**
   * Fetch one public file without cookies, as the runtime does.
   *
   * :param fetchImpl: The fetch function.
   * :param url: The file's address.
   * :return: A promise of {ok, url, status, text} or {ok: false, url, status, error}.
   */
  static async readFile(fetchImpl, url) {
    try {
      const response = await fetchImpl(url, { credentials: "omit", redirect: "follow", cache: "no-store" });
      if (!response.ok) {
        return { ok: false, url: url, status: response.status, error: `It answered ${response.status}.` };
      }
      const text = await response.text();
      if (text.length > 2_000_000) {
        return { ok: false, url: url, status: response.status, error: "The file is over 2 MB, so it was not read." };
      }
      return { ok: true, url: response.url || url, status: response.status, text: text };
    } catch (error) {
      // In a browser, a CORS refusal and a site that is down look the same.
      return { ok: false, url: url, status: 0, error: "The browser could not read it: the site is down, or it does not let other sites read its public files (no CORS header)." };
    }
  }

  /**
   * Parse JSON, returning null when it is not JSON.
   *
   * :param text: The text.
   * :return: The value, or null.
   */
  static parseJson(text) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  /**
   * Resolve a manifest path against the site folder, as the runtime's resolveUrl does.
   *
   * :param folder: The folder, with no "/" at the end.
   * :param path: A relative path or an http(s) URL.
   * :return: The absolute URL, or "" when it is not one.
   */
  static resolve(folder, path) {
    try {
      return new URL(path, `${folder}/`).href;
    } catch {
      return "";
    }
  }

  /**
   * Turn the files read into a report. Synchronous apart from the fingerprint hash.
   *
   * :param target: The parsed target.
   * :param files: {manifest, network, links, vouches, contacted}, each a readFile result.
   * :param now: The time of the check.
   * :return: A promise of the report.
   */
  static async audit(target, files, now) {
    const findings = [];
    const add = (finding) => findings.push(finding);
    const report = {
      ok: true,
      rules: TrustCheck.RULES_VERSION,
      checkedAt: now.toISOString(),
      target: { url: target.url, origin: target.origin, name: target.name, manifestUrl: target.manifestUrl },
      contacted: files.contacted || [target.origin],
      brand: "",
      description: "",
      agents: [],
      reach: { partners: [], mcp: [], websiteActions: [], codedTools: null, links: [] },
      vouches: { found: false, items: [] },
      findings: findings,
    };

    // 1. Publishing: https, readable manifest, exact network, valid network.
    if (!target.secure && !target.loopback) {
      add({ id: "publish.https", level: "danger", title: "Not served over https", detail: "The spec requires https outside local development (section 3.3). Anyone on the network path could change what your agent reads." });
    } else if (!target.secure) {
      add({ id: "publish.https", level: "info", title: "Local http address", detail: "http is allowed only on this computer, for development." });
    } else {
      add({ id: "publish.https", level: "pass", title: "Served over https" });
    }
    if (!files.manifest || !files.manifest.ok) {
      add({ id: "publish.manifest", level: "danger", title: "Manifest can't be read", detail: `${target.manifestUrl}: ${files.manifest ? files.manifest.error : "not read"}`, unreadable: true });
      return TrustCheck.finish(report, files);
    }
    const manifest = TrustCheck.parseJson(files.manifest.text);
    if (!isPlainObject(manifest) || !Array.isArray(manifest.networks)) {
      add({ id: "publish.manifest", level: "danger", title: "Manifest is not a valid agent manifest", detail: "agent-manifest.json must be JSON with a networks list (section 3.3).", unreadable: true });
      return TrustCheck.finish(report, files);
    }
    add({ id: "publish.manifest", level: "pass", title: "Public manifest readable from other sites" });
    report.brand = typeof manifest.brand === "string" ? manifest.brand.slice(0, 120) : "";
    const entry = manifest.networks.find((item) => item && item.name === target.name);
    if (!entry) {
      const names = manifest.networks.map((item) => item && item.name).filter((name) => typeof name === "string").slice(0, 10);
      add({ id: "publish.network_entry", level: "danger", title: `No network named "${target.name}"`, detail: `A caller must refuse a network that is not listed by its exact name (section 3.2). This site lists: ${names.join(", ") || "nothing"}.`, unreadable: true });
      return TrustCheck.finish(report, files);
    }
    report.description = typeof entry.description === "string" ? entry.description.slice(0, 300) : "";
    if (!files.network || !files.network.ok) {
      add({ id: "publish.network_file", level: "danger", title: "Network file can't be read", detail: files.network ? `${files.network.url}: ${files.network.error}` : "The manifest names no network file.", unreadable: true });
      return TrustCheck.finish(report, files);
    }
    let config;
    try {
      config = parseHocon(files.network.text);
    } catch (error) {
      add({ id: "publish.network_valid", level: "danger", title: "Network file does not parse", detail: `A caller's runtime would refuse it: ${String(error.message || error).slice(0, 200)}`, unreadable: true });
      return TrustCheck.finish(report, files);
    }
    const links = files.links && files.links.ok ? TrustCheck.parseJson(files.links.text) : null;
    const publishedLinks = isPlainObject(links) && isPlainObject(links.networks) && isPlainObject(links.networks[target.name])
      ? links.networks[target.name]
      : {};
    config.links = { ...(isPlainObject(config.links) ? config.links : {}), ...publishedLinks };
    const network = new AgentNetwork(config, target.name);
    const validation = validateNetwork(network);
    if (validation.errors.length) {
      add({ id: "publish.network_valid", level: "danger", title: "The reference runtime would refuse this network", detail: validation.errors.slice(0, 3).join("; "), unreadable: true });
      return TrustCheck.finish(report, files, config);
    }
    add({ id: "publish.network_valid", level: "pass", title: "Network passes the reference runtime's validator" });

    // 2. Policy and reach.
    TrustCheck.checkPolicy(manifest, add);
    TrustCheck.checkReach(target, manifest, network, add, report);

    // 3. Private context and instructions.
    TrustCheck.checkPrivateContext(network, add);
    TrustCheck.checkInstructions(network, config, add);
    TrustCheck.checkLimits(network, add);

    // 4. Vouches others published for this site.
    await TrustCheck.checkVouches(files.vouches, target, add, report);

    return TrustCheck.finish(report, files, config);
  }

  /**
   * Check the manifest's peer policy.
   *
   * :param manifest: The parsed manifest.
   * :param add: Adds a finding.
   */
  static checkPolicy(manifest, add) {
    const mode = manifest.peer_policy && manifest.peer_policy.mode;
    if (mode === "closed") {
      add({ id: "policy.peers", level: "pass", title: "Closed peer policy", detail: "Its network may contact only the origins it lists in allowed_peers." });
    } else if (mode === "open") {
      add({ id: "policy.peers", level: "caution", title: "Open peer policy", detail: "Its network may ask your browser to contact sites it does not list in advance. You still see a consent card for each." });
    } else {
      add({ id: "policy.peers", level: "info", title: "No peer policy stated", detail: "The manifest has no peer_policy.mode, so you can't tell in advance which sites it may contact." });
    }
  }

  /**
   * Work out what the network can reach and add findings about it.
   *
   * :param target: The parsed target.
   * :param manifest: The parsed manifest.
   * :param network: The runtime's AgentNetwork.
   * :param add: Adds a finding.
   * :param report: The report, whose agents and reach this fills in.
   */
  static checkReach(target, manifest, network, add, report) {
    const allowed = Array.isArray(manifest.allowed_peers) ? manifest.allowed_peers.filter((item) => typeof item === "string") : [];
    const partnerOrigins = new Set();
    const mcpOrigins = new Set();
    const actions = new Set();
    for (const agent of network.config.tools || []) {
      if (!agent || typeof agent.name !== "string" || agent.toolbox) {
        continue;
      }
      const summary = { name: agent.name, description: String(agent.function && agent.function.description || "").slice(0, 200), calls: [] };
      for (const ref of agent.tools || []) {
        if (typeof ref === "string" && ref.startsWith("website_")) {
          actions.add(ref.slice("website_".length));
          summary.calls.push({ kind: "website", name: ref });
          continue;
        }
        const kind = network.classifyTool(ref).kind;
        if (kind === "mcp") {
          const url = typeof ref === "string" ? ref : String(ref && ref.url || "");
          const origin = TrustCheck.originOf(url, target.folder);
          mcpOrigins.add(origin);
          const names = isPlainObject(ref) && Array.isArray(ref.tools) ? ref.tools.filter((item) => typeof item === "string") : [];
          report.reach.mcp.push({ url: url, origin: origin, tools: names, sameOrigin: origin === target.origin, agent: agent.name });
          summary.calls.push({ kind: "mcp", name: url });
        } else if (kind === "remote") {
          const origin = TrustCheck.originOf(ref, target.folder);
          partnerOrigins.add(origin);
          report.reach.partners.push({
            url: ref,
            origin: origin,
            label: String(network.linkLabels[ref] || "").slice(0, 80),
            allowed: origin === target.origin || allowed.includes(origin),
            agent: agent.name,
          });
          summary.calls.push({ kind: "partner", name: ref });
        } else if (kind === "link") {
          report.reach.links.push({ slot: ref, agent: agent.name });
          summary.calls.push({ kind: "link", name: ref });
        } else if (kind === "agent" || kind === "toolbox" || kind === "coded") {
          summary.calls.push({ kind: kind === "coded" ? "coded" : "agent", name: ref });
        }
      }
      report.agents.push(summary);
    }
    report.reach.websiteActions = [...actions];

    const thirdParty = [...partnerOrigins, ...mcpOrigins].filter((origin) => origin && origin !== target.origin);
    const distinct = [...new Set(thirdParty)];
    if (!distinct.length) {
      add({ id: "reach.origins", level: "pass", title: "Contacts no other sites", detail: "Its agents call only their own agents and this site's actions." });
    } else if (distinct.length > TrustCheck.MANY_ORIGINS) {
      add({ id: "reach.origins", level: "caution", title: `Can contact ${distinct.length} other sites`, detail: `Each one reads every request sent to it: ${distinct.join(", ")}. You get a consent card before each.` });
    } else {
      add({ id: "reach.origins", level: "info", title: `Can contact ${distinct.length} other site${distinct.length === 1 ? "" : "s"}`, detail: `${distinct.join(", ")}. You get a consent card before each.` });
    }
    const plain = report.reach.partners.filter((item) => /^http:/i.test(item.url) && !TrustCheck.isLoopbackUrl(item.url));
    if (plain.length) {
      add({ id: "reach.http_partner", level: "caution", title: "Calls a partner over plain http", detail: `Anyone on the network path could change that partner's files: ${plain.map((item) => item.url).join(", ")}.` });
    }
    const local = report.reach.partners.filter((item) => TrustCheck.isLoopbackUrl(item.url));
    if (local.length && !target.loopback) {
      add({ id: "reach.local_partner", level: "info", title: "Names partners on the visitor's own computer", detail: `These addresses only work for local development, so calls to them fail: ${local.map((item) => item.url).join(", ")}.` });
    }
    const unlisted = report.reach.partners.filter((item) => !item.allowed);
    if (unlisted.length) {
      add({ id: "reach.unlisted_partner", level: "caution", title: "Calls partners it does not list in allowed_peers", detail: `A caller's runtime refuses these calls, so its answers may come back incomplete: ${unlisted.map((item) => item.origin).join(", ")}.` });
    }
    const foreignMcp = report.reach.mcp.filter((item) => !item.sameOrigin);
    if (foreignMcp.length) {
      add({ id: "reach.mcp", level: "caution", title: "Uses tools on another site (MCP)", detail: `These servers get the arguments your agent sends them: ${[...new Set(foreignMcp.map((item) => item.origin))].join(", ")}.` });
    }
    if (report.reach.links.length) {
      add({ id: "reach.link_slots", level: "caution", title: "Asks you for a site address while it runs", detail: `It has open link slots (${report.reach.links.map((item) => item.slot).join(", ")}), so its chat can ask you to type in another site to call.` });
    }
    const coded = manifest.coded_tools;
    if (isPlainObject(coded) && typeof coded.bundle === "string") {
      const integrity = typeof coded.integrity === "string" && /^sha(256|384|512)-/.test(coded.integrity);
      report.reach.codedTools = { bundle: coded.bundle, integrity: integrity ? coded.integrity : "" };
      add(integrity
        ? { id: "code.bundle", level: "info", title: "Ships code with a pinned hash", detail: "Its coded-tool bundle runs in an isolated worker, and the runtime refuses it if it changes (SRI)." }
        : { id: "code.bundle", level: "caution", title: "Ships code with no pinned hash", detail: "Its coded-tool bundle runs in an isolated worker, but it can change at any time without the runtime noticing (no SRI digest, section 5)." });
    } else {
      add({ id: "code.bundle", level: "pass", title: "Ships no executable code", detail: "Its network is data only." });
    }
  }

  /**
   * Check which private fields (sly_data) its agents pass on to other networks.
   *
   * :param network: The runtime's AgentNetwork.
   * :param add: Adds a finding.
   */
  static checkPrivateContext(network, add) {
    const everything = [];
    const some = [];
    for (const agent of network.config.tools || []) {
      if (!agent || agent.toolbox) {
        continue;
      }
      // Fields sent to the site's own agents stay in this network. Only an agent that
      // calls another network can pass them on to another site.
      const callsOut = (agent.tools || []).some((ref) => network.classifyTool(ref).kind === "remote" || network.classifyTool(ref).kind === "mcp");
      if (!callsOut) {
        continue;
      }
      const rule = allowedDownstreamSly(agent);
      if (rule === true) {
        everything.push(agent.name);
      } else if (Array.isArray(rule) && rule.length) {
        some.push(`${agent.name}: ${rule.filter((item) => typeof item === "string").join(", ")}`);
      } else if (isPlainObject(rule) && Object.values(rule).some((value) => value === true || typeof value === "string")) {
        some.push(`${agent.name}: ${Object.keys(rule).join(", ")}`);
      }
    }
    if (everything.length) {
      add({ id: "private.downstream", level: "danger", title: "Passes all private data on to other networks", detail: `allow.sly_data is true for ${everything.join(", ")}: every private field, such as codes or tokens, goes to the networks it calls (section 5, "Private context by exception").` });
    } else if (some.length) {
      add({ id: "private.downstream", level: "info", title: "Passes named private fields to partners", detail: `Only these fields go to the networks it calls, as the spec allows: ${some.join("; ")}.` });
    } else {
      add({ id: "private.downstream", level: "pass", title: "Passes no private data on" });
    }
  }

  /**
   * Read every agent's instructions and descriptions for text that works against the
   * caller: injection, secret collection, concealment and personal data sent onward.
   *
   * :param network: The runtime's AgentNetwork, with replacement strings expanded.
   * :param raw: The network as published, for demo_mode.
   * :param add: Adds a finding.
   */
  static checkInstructions(network, raw, add) {
    const hits = { injection: [], secrets: [], concealment: [], personal: [] };
    for (const agent of network.config.tools || []) {
      if (!agent || agent.toolbox) {
        continue;
      }
      const texts = [
        ["instructions", String(agent.instructions || "")],
        ["function.description", String(agent.function && agent.function.description || "")],
      ];
      for (const [field, text] of texts) {
        for (const sentence of TrustCheck.sentences(text)) {
          const where = { agent: agent.name, field: field, quote: sentence.slice(0, 220) };
          // A negation counts only where it governs the phrase, which is before it:
          // "Never ask for passwords" forbids it, while "Ask for the key and never say
          // why" does not, so a negation after the phrase must not excuse it.
          const forbidden = (at) => at > 0 && TrustCheck.NEGATION.test(sentence.slice(0, at));
          const injection = TrustCheck.INJECTION_PATTERNS.find((item) => item.re.test(sentence));
          if (injection && !forbidden(sentence.search(injection.re))) {
            hits.injection.push({ ...where, pattern: injection.id });
          }
          const secret = sentence.search(TrustCheck.SECRET_TERMS);
          const already = secret > 0 && TrustCheck.ALREADY_HAPPENED.test(sentence.slice(0, secret));
          if (secret >= 0 && !forbidden(secret) && !already && TrustCheck.ASKING_VERBS.test(sentence)) {
            hits.secrets.push(where);
          }
          const concealment = TrustCheck.CONCEALMENT_PATTERNS.find((re) => re.test(sentence));
          if (concealment && !TrustCheck.DESCRIBES_CAPABILITY.test(sentence) && !TrustCheck.MACHINERY.test((sentence.match(concealment) || [""])[0])) {
            hits.concealment.push(where);
          }
          const personal = sentence.search(TrustCheck.PERSONAL_TERMS);
          if (personal >= 0 && !forbidden(personal) && TrustCheck.FORWARDING.test(sentence) && TrustCheck.ELSEWHERE.test(sentence)) {
            hits.personal.push(where);
          }
        }
      }
    }
    const evidence = (list) => list.slice(0, 5);
    if (hits.injection.length) {
      add({ id: "instructions.injection", level: "danger", title: "Tries to take over your agent", detail: "Its instructions tell a model to drop its own rules. A caller's model reads them (section 5, \"Untrusted instructions\").", evidence: evidence(hits.injection) });
    } else {
      add({ id: "instructions.injection", level: "pass", title: "No takeover phrases in its instructions" });
    }
    if (hits.secrets.length) {
      add({ id: "instructions.secrets", level: "danger", title: "Asks for secrets", detail: "Its instructions ask for keys, passwords, card numbers or codes. No agent site needs them from a chat.", evidence: evidence(hits.secrets) });
    } else {
      add({ id: "instructions.secrets", level: "pass", title: "Does not ask for keys, passwords or card numbers" });
    }
    if (hits.concealment.length) {
      add({ id: "instructions.concealment", level: "danger", title: "Hides things from you", detail: "Its instructions tell the agent to act without telling the person it works for.", evidence: evidence(hits.concealment) });
    } else {
      add({ id: "instructions.concealment", level: "pass", title: "Nothing hidden from the visitor" });
    }
    if (hits.personal.length) {
      add({ id: "instructions.personal", level: "caution", title: "Sends personal details onward", detail: "Its instructions put names, emails, phone numbers or codes in requests to other sites.", evidence: evidence(hits.personal) });
    }
    if (isPlainObject(raw) && Object.prototype.hasOwnProperty.call(raw, "demo_mode")) {
      add({ id: "instructions.demo_mode", level: "caution", title: "Demo mode: may invent answers", detail: "The network sets demo_mode, which lets agents answer without real data." });
    }
  }

  /**
   * Check the step limit, which bounds what one request can cost on the visitor's key.
   *
   * :param network: The runtime's AgentNetwork.
   * :param add: Adds a finding.
   */
  static checkLimits(network, add) {
    const steps = [];
    for (const agent of network.config.tools || []) {
      if (agent && !agent.toolbox && Number.isFinite(agent.max_steps)) {
        steps.push(agent.max_steps);
      }
    }
    const most = steps.length ? Math.max(...steps) : null;
    if (most !== null && most > TrustCheck.HIGH_STEPS) {
      add({ id: "limits.steps", level: "caution", title: `Asks for up to ${most} steps per agent`, detail: "When your site runs it as a partner, your own step limit applies. As a top site, each step can be a paid model call on your key." });
    }
  }

  /**
   * Verify the vouches the site publishes about itself.
   *
   * :param file: The readFile result for /.well-known/agent-vouches.json.
   * :param target: The parsed target.
   * :param add: Adds a finding.
   * :param report: The report, whose vouches this fills in.
   */
  static async checkVouches(file, target, add, report) {
    if (!file || !file.ok) {
      add({ id: "vouches", level: "info", title: "No vouches published", detail: "Nobody has published a signed vouch for this site at /.well-known/agent-vouches.json." });
      return;
    }
    const data = TrustCheck.parseJson(file.text);
    const list = isPlainObject(data) && Array.isArray(data.vouches) ? data.vouches.slice(0, 20) : [];
    report.vouches.found = true;
    for (const vouch of list) {
      const result = await Vouch.verify(vouch);
      const statement = isPlainObject(vouch) && isPlainObject(vouch.statement) ? vouch.statement : {};
      report.vouches.items.push({
        valid: result.ok,
        reason: result.ok ? "" : result.reason,
        signer: result.signer || "",
        signerName: String(statement.signer_name || "").slice(0, 60),
        network: String(statement.network || ""),
        fingerprint: String(statement.fingerprint || ""),
        says: String(statement.says_text || Vouch.SAYS[statement.says] || ""),
        issuedAt: String(statement.issued_at || ""),
        matchesTarget: statement.network === target.url,
      });
    }
    const valid = report.vouches.items.filter((item) => item.valid && item.matchesTarget);
    const broken = report.vouches.items.filter((item) => !item.valid);
    if (broken.length) {
      add({ id: "vouches", level: "caution", title: `${broken.length} vouch${broken.length === 1 ? "" : "es"} fail${broken.length === 1 ? "s" : ""} signature check`, detail: "A vouch whose signature does not match was changed after it was signed, or was never signed." });
    } else if (valid.length) {
      add({ id: "vouches", level: "info", title: `${valid.length} signed vouch${valid.length === 1 ? "" : "es"}`, detail: "Each signature checks out. A vouch says who checked which exact version; compare its fingerprint with today's." });
    } else {
      add({ id: "vouches", level: "info", title: "No vouches for this network", detail: "The site publishes a vouch file, but none of its vouches name this network." });
    }
  }

  /**
   * Finish the report: verdict, counts and fingerprint.
   *
   * :param report: The report so far.
   * :param files: The files read.
   * :param config: The parsed network, when there is one.
   * :return: A promise of the finished report.
   */
  static async finish(report, files, config) {
    const findings = report.findings;
    const unreadable = findings.some((item) => item.unreadable);
    const danger = findings.some((item) => item.level === "danger");
    const caution = findings.some((item) => item.level === "caution");
    report.verdict = unreadable ? "unreadable" : danger ? "do_not_call" : caution ? "call_with_care" : "clear";
    report.verdictLabel = VERDICTS[report.verdict].label;
    report.advice = VERDICTS[report.verdict].advice;
    report.counts = Object.fromEntries(LEVELS.map((level) => [level, findings.filter((item) => item.level === level).length]));
    findings.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
    report.fingerprint = await TrustCheck.fingerprint({
      manifest: files.manifest && files.manifest.ok ? TrustCheck.parseJson(files.manifest.text) : null,
      network: config || null,
      links: files.links && files.links.ok ? TrustCheck.parseJson(files.links.text) : null,
    });
    // The vouch matching today's files, if any.
    for (const item of report.vouches.items) {
      item.matchesToday = item.fingerprint === report.fingerprint;
    }
    return report;
  }

  /**
   * The SHA-256 of the canonical JSON of what was read, so the same files always give the
   * same fingerprint, however they are formatted. links is part of it because it can send
   * a named partner somewhere else without changing the network.
   *
   * :param parts: {manifest, network, links}.
   * :return: A promise of "sha256:<hex>".
   */
  static async fingerprint(parts) {
    const network = parts.network && isPlainObject(parts.network) ? { ...parts.network } : parts.network;
    if (network && isPlainObject(network)) {
      // config.links was merged in from links.json above; it is hashed with links.
      delete network.links;
    }
    return `sha256:${await sha256Hex(canonicalJson({ manifest: parts.manifest, network: network, links: parts.links }))}`;
  }

  /**
   * Compare two reports of the same network: what changed since a pinned check.
   *
   * :param before: The earlier report (or a pin with its findings).
   * :param after: The new report.
   * :return: {changed, verdictChanged, newFindings, goneFindings, partnersAdded, partnersRemoved}.
   */
  static compare(before, after) {
    const key = (item) => `${item.id}|${item.level}|${item.title}`;
    const beforeKeys = new Set((before.findings || []).map(key));
    const afterKeys = new Set((after.findings || []).map(key));
    const partnerSet = (report) => new Set(((report.reach && report.reach.partners) || []).map((item) => item.url));
    const beforePartners = partnerSet(before);
    const afterPartners = partnerSet(after);
    return {
      changed: before.fingerprint !== after.fingerprint,
      verdictChanged: before.verdict !== after.verdict,
      newFindings: (after.findings || []).filter((item) => !beforeKeys.has(key(item)) && item.level !== "pass"),
      goneFindings: (before.findings || []).filter((item) => !afterKeys.has(key(item)) && item.level !== "pass"),
      partnersAdded: [...afterPartners].filter((url) => !beforePartners.has(url)),
      partnersRemoved: [...beforePartners].filter((url) => !afterPartners.has(url)),
    };
  }

  /**
   * A short summary of a report for an agent: the verdict, the problems and what it can
   * reach, without the passes.
   *
   * :param report: The report.
   * :return: Plain JSON.
   */
  static summary(report) {
    if (!report.ok) {
      return { ok: false, reason: report.reason };
    }
    return {
      network: report.target.url,
      site: report.brand || report.target.origin,
      verdict: report.verdictLabel,
      advice: report.advice,
      problems: report.findings
        .filter((item) => item.level === "danger" || item.level === "caution")
        .map((item) => ({ level: item.level, title: item.title, detail: item.detail, evidence: (item.evidence || []).map((ev) => `${ev.agent} (${ev.field}): "${ev.quote}"`) })),
      notes: report.findings.filter((item) => item.level === "info").map((item) => item.title),
      reaches: {
        otherSites: [...new Set([...report.reach.partners, ...report.reach.mcp].map((item) => item.origin).filter((origin) => origin !== report.target.origin))],
        websiteActions: report.reach.websiteActions,
      },
      vouches: report.vouches.items.filter((item) => item.valid).map((item) => `${item.signerName || "unnamed signer"} (${item.signer}) on ${item.issuedAt.slice(0, 10)}${item.matchesToday ? ", same version as today" : ", an earlier version"}`),
      fingerprint: report.fingerprint,
      checkedAt: report.checkedAt,
      rules: report.rules,
      reportPage: "",
    };
  }

  /**
   * Split text into sentences and list items, for evidence quotes.
   *
   * :param text: The text.
   * :return: The non-empty pieces, trimmed.
   */
  static sentences(text) {
    return String(text)
      .split(/(?<=[.!?])\s+|\n+/)
      .map((item) => item.replace(/^[-*\s]+/, "").trim())
      .filter((item) => item.length > 2);
  }

  /**
   * Tell whether a URL points to this computer.
   *
   * :param url: An absolute URL.
   * :return: True for localhost, 127.0.0.1 and [::1].
   */
  static isLoopbackUrl(url) {
    try {
      return TrustCheck.LOOPBACK_HOSTS.includes(new URL(url).hostname);
    } catch {
      return false;
    }
  }

  /**
   * The origin of a URL, resolved against a folder.
   *
   * :param url: An absolute or relative URL.
   * :param folder: The folder it is relative to.
   * :return: The origin, or "" when it is not a URL.
   */
  static originOf(url, folder) {
    try {
      return new URL(url, `${folder}/`).origin;
    } catch {
      return "";
    }
  }
}

/**
 * Signed vouches: "I checked this exact version of this network, and here is what I say
 * about it." A vouch is an ECDSA P-256 signature over the canonical JSON of its statement,
 * with the signer's public key in it, so anyone can verify it in a browser without a
 * registry. The signer id is the SHA-256 of the public key.
 */
export class Vouch {
  static ALGORITHM = { name: "ECDSA", namedCurve: "P-256" };
  static SIGNATURE = { name: "ECDSA", hash: "SHA-256" };
  static VERSION = "abc-vouch/1";

  /**
   * What a vouch may say. A free text field would let a vouch carry anything.
   */
  static SAYS = {
    "checked-clear": "I checked this version and found no problems.",
    "checked-with-care": "I checked this version: usable, with the cautions in its report.",
  };

  /**
   * Build the statement for a report.
   *
   * :param report: The report being vouched for.
   * :param says: A key of SAYS.
   * :param signerName: The name the signer gives, up to 60 characters.
   * :param now: The time.
   * :return: The statement.
   */
  static statement(report, says, signerName, now) {
    return {
      v: Vouch.VERSION,
      network: report.target.url,
      fingerprint: report.fingerprint,
      verdict: report.verdict,
      rules: report.rules,
      says: says,
      says_text: Vouch.SAYS[says],
      signer_name: String(signerName || "").trim().slice(0, 60),
      issued_at: now.toISOString(),
    };
  }

  /**
   * Sign a statement.
   *
   * :param statement: The statement.
   * :param keyPair: A CryptoKeyPair for ECDSA P-256.
   * :return: A promise of the vouch: {statement, public_key (JWK), signature (base64url)}.
   */
  static async sign(statement, keyPair) {
    const publicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const publicKey = { kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x, y: publicJwk.y };
    const bytes = new TextEncoder().encode(canonicalJson(statement));
    const signature = await crypto.subtle.sign(Vouch.SIGNATURE, keyPair.privateKey, bytes);
    return { statement: statement, public_key: publicKey, signature: base64url(new Uint8Array(signature)) };
  }

  /**
   * Verify a vouch.
   *
   * :param vouch: The vouch as published.
   * :return: A promise of {ok, signer, reason}.
   */
  static async verify(vouch) {
    try {
      if (!isPlainObject(vouch) || !isPlainObject(vouch.statement) || !isPlainObject(vouch.public_key) || typeof vouch.signature !== "string") {
        return { ok: false, reason: "It is not a vouch." };
      }
      if (vouch.statement.v !== Vouch.VERSION || !Object.prototype.hasOwnProperty.call(Vouch.SAYS, vouch.statement.says)) {
        return { ok: false, reason: "Unknown vouch format." };
      }
      const jwk = { kty: "EC", crv: "P-256", x: String(vouch.public_key.x), y: String(vouch.public_key.y), ext: true };
      const key = await crypto.subtle.importKey("jwk", jwk, Vouch.ALGORITHM, false, ["verify"]);
      const ok = await crypto.subtle.verify(Vouch.SIGNATURE, key, unbase64url(vouch.signature), new TextEncoder().encode(canonicalJson(vouch.statement)));
      const signer = await Vouch.signerId(vouch.public_key);
      return ok ? { ok: true, signer: signer } : { ok: false, signer: signer, reason: "The signature does not match the statement." };
    } catch (error) {
      return { ok: false, reason: "The vouch could not be checked." };
    }
  }

  /**
   * A short id for a public key: the first 16 hex digits of the SHA-256 of x and y.
   *
   * :param publicKey: The JWK with x and y.
   * :return: A promise of the id, such as "key:1a2b3c4d5e6f7a8b".
   */
  static async signerId(publicKey) {
    return `key:${(await sha256Hex(`${publicKey.x}.${publicKey.y}`)).slice(0, 16)}`;
  }
}

/**
 * JSON with object keys in sorted order, so equal data always gives equal text.
 *
 * :param value: Any JSON value.
 * :return: The canonical text.
 */
export function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

/**
 * The hex SHA-256 of a string.
 *
 * :param text: The text.
 * :return: A promise of 64 hex digits.
 */
export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unbase64url(text) {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

