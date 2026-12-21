// tea-page.js — Lantern Tea House's page. It renders the menu and hours from TEA_HOUSE
// and exports the page object the site actions read.
import { TEA_HOUSE } from "./tea-data.js";
import { SITES } from "./sites.js";

export class App {
  static page = null;

  constructor(doc) {
    this.doc = doc || null;
  }

  static start(doc) {
    App.page = new App(doc);
    App.page.render();
    return App.page;
  }

  /**
   * The menu, hours and the page's facts, as plain JSON.
   *
   * :return: The state.
   */
  getState() {
    return {
      name: TEA_HOUSE.name,
      menu: TEA_HOUSE.menu.map((item) => ({ ...item })),
      hours: TEA_HOUSE.hours.map((item) => ({ ...item })),
      pickup: TEA_HOUSE.pickupNote,
      delivery: TEA_HOUSE.delivery,
      links: {
        backgroundCheckReports: SITES.self.replace(/[^/]+$/, ""),
        courierPartnerPage: SITES.dummy.replace(/[^/]+$/, ""),
      },
    };
  }

  render() {
    if (!this.doc) {
      return;
    }
    const menu = this.doc.querySelector("#menu-list");
    for (const item of TEA_HOUSE.menu) {
      const li = this.doc.createElement("li");
      const name = this.doc.createElement("strong");
      name.textContent = item.name;
      const kind = this.doc.createElement("span");
      kind.className = "kind";
      kind.textContent = item.kind;
      const price = this.doc.createElement("span");
      price.className = "price";
      price.textContent = `${item.pot} a pot · ${item.tin} tin`;
      li.append(name, kind, price);
      menu.append(li);
    }
    const hours = this.doc.querySelector("#hours-list");
    for (const item of TEA_HOUSE.hours) {
      const li = this.doc.createElement("li");
      li.textContent = item.open === "closed" ? `${item.days}: closed` : `${item.days}: ${item.open}–${item.close}`;
      hours.append(li);
    }
    this.doc.querySelector("#pickup-note").textContent = TEA_HOUSE.pickupNote;
    this.doc.querySelector("#delivery-note").textContent = TEA_HOUSE.delivery;
    const check = this.doc.querySelector("#check-link");
    check.href = `${SITES.self.replace(/[^/]+$/, "")}?check=${encodeURIComponent(SITES.tea)}`;
  }
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  App.start(document);
}
