// Registers Agent Background Check's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
import { App } from "./js/app.js";
import { Vouch } from "./js/trust-check.js";

/**
 * The page's operations as actions. Each wraps the same App.page method the page's own
 * buttons call, so the assistant and the page follow one set of rules.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.checkNetworkAction());
    actions.register(SiteActions.getPageStateAction());
    actions.register(SiteActions.showReportAction());
    actions.register(SiteActions.pinNetworkAction());
    actions.register(SiteActions.issueVouchAction());
  }

  /**
   * The network URL argument, shared by the actions that check a network.
   */
  static URL_SCHEMA = {
    type: "string",
    minLength: 8,
    maxLength: 300,
    description: "The network URL to check, exactly as the visitor or the calling site gave it: the site's folder, then the network name, such as https://site.example/shop_network.",
  };

  static checkNetworkAction() {
    return {
      name: "check_network",
      description: "Run a background check on another agent site's network: read its public agent-manifest.json, network file, links.json and published vouches, and check them with fixed rules. Returns the verdict (Clear, Call with care, Do not call, or Can't check), each problem with quoted evidence, which other sites and tools it can reach, signed vouches, and a fingerprint of the exact version read. Changes nothing on the page. Reads only public files of the site named in the url.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["url"],
        properties: { url: SiteActions.URL_SCHEMA },
      },
      execute: (args) => App.page.inspect(args.url),
    };
  }

  static getPageStateAction() {
    return {
      name: "get_page_state",
      description: "Read what this page shows now: today's date, the report on the page with its fingerprint and the page version, what changed since the visitor pinned that network, the visitor's pinned networks, their signing key id, the vouches they issued, and the example networks. Call it before pinning or vouching, and in each turn that needs it: the visitor can also use the page.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: () => App.page.getState(),
    };
  }

  static showReportAction() {
    return {
      name: "show_report",
      description: "Call it only when the visitor asks to see a report on the page, or before pinning or vouching. Runs the background check on the network URL and shows the full report on the page, replacing the report shown before. Returns the same summary as website_check_network, the new page version, and what changed since the visitor pinned it.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["url"],
        properties: { url: SiteActions.URL_SCHEMA },
      },
      execute: (args) => App.page.check(args.url),
    };
  }

  static pinNetworkAction() {
    return {
      name: "pin_network",
      description: "Call it only when the visitor asks to pin or watch the network on the page. Saves the fingerprint of the version shown, in this browser only, so a later check says exactly what changed. The visitor can unpin it on the page. Pass the fingerprint from website_get_page_state or website_show_report in this turn. Returns ok false with a reason when there is no report or it changed.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedFingerprint"],
        properties: {
          expectedFingerprint: { type: "string", minLength: 10, maxLength: 80, description: "The report's fingerprint, sha256:..., from website_get_page_state or website_show_report in this turn." },
        },
      },
      execute: (args) => App.page.pin(args.expectedFingerprint),
    };
  }

  static issueVouchAction() {
    return {
      name: "issue_vouch",
      description: "Sign a vouch for the exact version of the network shown on the page, with the visitor's signing key in this browser, and add it to their vouch log. It cannot be taken back: anyone can verify a shared vouch. Ask the visitor for the name to sign with and what the vouch says; never choose for them. In the turn you call it, first call website_get_page_state and wait for its result: this needs the current fingerprint. The browser asks the visitor to confirm. The site refuses a network whose check says Do not call or Can't check, and checked-clear for a report with cautions. Returns the vouch's number and signer id; the page shows the vouch to copy.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["says", "signerName", "expectedFingerprint"],
        properties: {
          says: { type: "string", enum: Object.keys(Vouch.SAYS), description: "What the vouch says, as the visitor chose: checked-clear (no problems found) or checked-with-care (usable with the report's cautions)." },
          signerName: { type: "string", minLength: 1, maxLength: 80, description: "The name the visitor wants to sign with." },
          expectedFingerprint: { type: "string", minLength: 10, maxLength: 80, description: "The report's fingerprint from website_get_page_state in this turn." },
        },
      },
      execute: (args) => App.page.issueVouch(args),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
