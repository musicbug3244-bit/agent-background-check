// Registers Lantern Tea House's operations with the agent runtime.
import { App } from "./js/tea-page.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
  }

  static readStateAction() {
    return {
      name: "get_tea_house_state",
      description: "Read Lantern Tea House's menu with prices, opening hours, pickup and delivery notes, and links to the Agent Background Check report page and the courier partner's page. Call it before answering about teas, prices, hours, pickup or delivery. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }
}

export const registerActions = SiteActions.registerActions;
