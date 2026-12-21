// tea-data.js — Lantern Tea House's menu and facts. The page, the site actions and the
// bridge all read this one object, so nothing is copied into instructions.
export const TEA_HOUSE = {
  name: "Lantern Tea House",
  tagline: "Loose-leaf tea, brewed slowly, on a quiet corner.",
  hours: [
    { days: "Tuesday to Friday", open: "10:00", close: "19:00" },
    { days: "Saturday and Sunday", open: "09:00", close: "20:00" },
    { days: "Monday", open: "closed", close: "" },
  ],
  pickupNote: "Order at the counter or call ahead; we hold pickup orders for 30 minutes.",
  delivery: "We do not deliver ourselves. The assistant can ask a courier partner what it offers, after a background check.",
  menu: [
    { id: "jade-mist", name: "Jade Mist green tea", kind: "green", pot: "$6.00", tin: "$14.00 (50 g)" },
    { id: "ember-oolong", name: "Ember roasted oolong", kind: "oolong", pot: "$7.00", tin: "$18.00 (50 g)" },
    { id: "night-market-chai", name: "Night Market chai", kind: "black, spiced", pot: "$6.50", tin: "$12.00 (80 g)" },
    { id: "silver-needle", name: "Silver Needle white tea", kind: "white", pot: "$9.00", tin: "$26.00 (30 g)" },
    { id: "barley-roast", name: "Toasted barley (caffeine-free)", kind: "grain", pot: "$4.50", tin: "$9.00 (150 g)" },
  ],
};
