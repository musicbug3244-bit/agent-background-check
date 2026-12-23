# Field survey, 2026-12-23

260 sites from the agentic-web project's [Agentic Websites](https://raw.githubusercontent.com/cognizant-ai-labs/agentic-web/main/docs/agentic_websites.md) list,
checked with `abc-rules/2026-12-23`. Reproduce it with `node tools/survey.mjs`.

| Verdict | Sites |
| --- | --- |
| do_not_call | 1 |
| call_with_care | 24 |
| clear | 201 |
| unreadable | 34 |

## Rules that fired

| Rule | Sites |
| --- | --- |
| `publish.manifest` | 28 |
| `reach.origins` | 7 |
| `policy.peers` | 7 |
| `publish.network_valid` | 6 |
| `reach.link_slots` | 6 |
| `reach.mcp` | 5 |
| `instructions.demo_mode` | 1 |
| `instructions.secrets` | 1 |

## Every site that was not clear

| Site | Verdict | Findings |
| --- | --- | --- |
| A1 NEET Mastery CBT | unreadable | `publish.manifest` |
| AccordWeb | unreadable | `publish.network_valid` |
| AegisWeave | unreadable | `publish.network_valid` |
| AgenticFab | unreadable | `publish.network_valid` |
| AgenticMesh | unreadable | `publish.manifest` |
| AgentTrust | unreadable | `publish.manifest` |
| Ankommen arrival desk | call_with_care | `reach.origins` |
| BEZEN Reader | call_with_care | `policy.peers`, `instructions.demo_mode` |
| CareAccess Directory | unreadable | `publish.manifest` |
| CareBenefits Oracle | unreadable | `publish.manifest` |
| CareRelay Desk | unreadable | `publish.manifest` |
| cf-x402-mcp Agentware Hub | call_with_care | `policy.peers` |
| CityGlide Autonomous Fleet | call_with_care | `policy.peers` |
| CommonTable | call_with_care | `reach.origins` |
| Deadline Desk | unreadable | `publish.manifest` |
| Demo Lender (Fictional) | unreadable | `publish.manifest` |
| DiodeLedger + KeyDiode | unreadable | `publish.manifest` |
| EuroStudy & Mobility Agentic Navigator | unreadable | `publish.manifest` |
| FactGate | call_with_care | `reach.mcp` |
| FinSecretary | call_with_care | `reach.origins` |
| Gatehouse | call_with_care | `reach.link_slots` |
| Glassbox | unreadable | `publish.manifest` |
| Harbor Supply Industrial Parts (DiodeLedger Peer) | unreadable | `publish.manifest` |
| HarborHub Marine Registry | unreadable | `publish.manifest` |
| Holovessel 络宇 | call_with_care | `reach.link_slots` |
| Knot Verified | call_with_care | `reach.mcp` |
| LabelLens Desk | unreadable | `publish.manifest` |
| LocalStay (WayWeave) | call_with_care | `policy.peers` |
| LocalTours (WayWeave) | call_with_care | `policy.peers` |
| MailAuth Atlas | unreadable | `publish.network_valid` |
| MetroPass Experiences | call_with_care | `policy.peers` |
| MoMo Proof | unreadable | `publish.manifest` |
| NutriShield Desk | unreadable | `publish.manifest` |
| OCTOPUS Chaos Lab | unreadable | `publish.manifest` |
| OPC Fleet Studio | call_with_care | `reach.link_slots` |
| OpenRFQ Procurement Desk | call_with_care | `reach.origins` |
| Opportunity Compass | call_with_care | `reach.origins` |
| PranaYoga Specialist | unreadable | `publish.manifest` |
| Pricing Beacon | unreadable | `publish.manifest` |
| Quick Cacao Traders (PQ Agent Trust) | do_not_call | `instructions.secrets` |
| Rayo | call_with_care | `reach.link_slots` |
| Reading Desk | call_with_care | `reach.mcp` |
| RecallDesk | unreadable | `publish.manifest` |
| RERA Saathi | call_with_care | `reach.mcp` |
| Rogue Vendor Red-Team Testbed (DiodeLedger Peer) | unreadable | `publish.manifest` |
| Rulecard | call_with_care | `reach.origins`, `reach.link_slots` |
| RxGuard Commons | unreadable | `publish.network_valid` |
| SciLab 12 | unreadable | `publish.manifest` |
| ShambaLink | unreadable | `publish.manifest` |
| Spare Hours | unreadable | `publish.manifest` |
| SpecDrift Desk | unreadable | `publish.manifest` |
| Steward | call_with_care | `reach.origins` |
| Study AI | unreadable | `publish.manifest` |
| SVA Open Agentic Web Node | unreadable | `publish.network_valid` |
| Three Numbers | call_with_care | `reach.mcp` |
| TripMesh | unreadable | `publish.manifest` |
| TripSteward Concierge | call_with_care | `reach.link_slots` |
| VisaDesk (WayWeave) | call_with_care | `policy.peers` |
| Webin Agentic Intel Hub | unreadable | `publish.manifest` |
