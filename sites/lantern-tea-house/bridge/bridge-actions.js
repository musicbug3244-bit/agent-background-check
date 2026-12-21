// The reads Lantern Tea House shares with other agent sites. They return only what the
// public page shows (menu, prices, hours), so every site may use them.
import { TEA_HOUSE } from "../js/tea-data.js";
import { SITES } from "../js/sites.js";

class BridgeActions {
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register(BridgeActions.readStateAction());
  }

  static readStateAction() {
    return {
      name: "get_tea_house_state",
      description: "Read Lantern Tea House's menu with prices, opening hours, pickup and delivery notes, and links. Call it before answering about teas, prices, hours, pickup or delivery. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: BridgeActions.readState,
    };
  }

  static readState() {
    return {
      name: TEA_HOUSE.name,
      menu: TEA_HOUSE.menu.map((item) => ({ ...item })),
      hours: TEA_HOUSE.hours.map((item) => ({ ...item })),
      pickup: TEA_HOUSE.pickupNote,
      delivery: TEA_HOUSE.delivery,
      links: {
        page: new URL("../", import.meta.url).href,
        backgroundCheckReports: SITES.self.replace(/[^/]+$/, ""),
        courierPartnerPage: SITES.dummy.replace(/[^/]+$/, ""),
      },
    };
  }
}

export const registerActions = BridgeActions.registerActions;
