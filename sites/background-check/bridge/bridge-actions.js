// The actions Agent Background Check shares with other agent sites, through its action
// bridge. When another site's assistant calls this site's network, the bridge loads this
// file in a hidden frame on this site's origin. That frame has no page, so this file
// uses only the check engine.
import { TrustCheck } from "../js/trust-check.js";

/**
 * Shares the background check with every agent site.
 *
 * check_network returns only what anyone can read: the target's public files and the
 * fixed rules run on them. So it is shared with every site ("*"): any assistant can ask
 * for a check before it calls a partner.
 */
class BridgeActions {
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register(BridgeActions.checkNetworkAction());
  }

  static checkNetworkAction() {
    return {
      name: "check_network",
      description: "Run a background check on another agent site's network: read its public agent-manifest.json, network file, links.json and published vouches, and check them with fixed rules. Returns the verdict (Clear, Call with care, Do not call, or Can't check), each problem with quoted evidence, which other sites and tools it can reach, signed vouches, and a fingerprint of the exact version read. Reads only public files of the site named in the url.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["url"],
        properties: {
          url: {
            type: "string",
            minLength: 8,
            maxLength: 300,
            description: "The network URL to check, exactly as the visitor or the calling site gave it: the site's folder, then the network name, such as https://site.example/shop_network.",
          },
        },
      },
      execute: BridgeActions.checkNetwork,
    };
  }

  static async checkNetwork(args) {
    const report = await TrustCheck.inspect(args.url);
    if (!report.ok) {
      return { ok: false, reason: report.reason, field: "url" };
    }
    const summary = TrustCheck.summary(report);
    summary.reportPage = new URL(`../?check=${encodeURIComponent(report.target.url)}`, import.meta.url).href;
    return summary;
  }
}

export const registerActions = BridgeActions.registerActions;
