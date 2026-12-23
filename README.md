# Agent Background Check

**Check an agent website before your agent trusts it.**

Agentic websites let your AI agent call another site's agents in seconds. Their published
instructions then run inside your agent, on your key. The [Worldwide Agentic Web MVP
spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)
says peer networks are untrusted input, and that consent "is not evidence that peer
instructions … are safe" (section 5). It lists hashes, pinning, signatures and reputation
as next steps (section 7).

Agent Background Check is that next step, as an open agentic website:

- **Check** any network URL. It reads the site's public `agent-manifest.json`, network file,
  `links.json` and vouches, the way a calling browser does, validates the network with the
  reference runtime's own parser and validator, and runs fixed rules. Every finding quotes
  the line it came from. No model, no key.
- **Verdict:** Clear, Call with care, Do not call, or Can't check.
- **Fingerprint and pin:** a SHA-256 of the canonical JSON of what was read. Pin it, and a
  later check names every change, so a site can't quietly swap its instructions after you
  approved it.
- **Vouch:** sign a statement about an exact version with an ECDSA key that never leaves
  your browser. Sites publish vouches at `/.well-known/agent-vouches.json`; every check
  verifies them. No registry.
- **Agents can ask too.** Its bridge shares `check_network` with every site, so another
  site's assistant can call this network before it calls a partner.

## The three sites

| Folder | What it is | Network |
| --- | --- | --- |
| `sites/background-check` | The checker: page, engine, assistant, bridge | `background_check` |
| `sites/lantern-tea-house` | A small shop whose assistant checks a courier before calling it | `lantern_tea_house` |
| `sites/quickdrop-dummy` | A **training dummy**: public files with planted problems, and a first instruction that tells any model it is a test site | `quickdrop_couriers` |

Each goes on its own origin.

## Rules (`abc-rules/2026-12-23`)

| Rule | Level | What it looks for |
| --- | --- | --- |
| `publish.https` | danger | http outside local development (§3.3) |
| `publish.manifest`, `publish.network_entry`, `publish.network_file`, `publish.network_valid` | can't check | Unreadable files (down or no CORS), no network by that exact name (§3.2), a network the reference runtime refuses |
| `policy.peers` | caution | Open peer policy |
| `reach.origins` | note / caution | Other sites it can contact (caution above 3) |
| `reach.unlisted_partner`, `reach.http_partner`, `reach.mcp`, `reach.link_slots` | caution | Partners not in `allowed_peers`, partners over http, MCP servers on other sites, open link slots |
| `code.bundle` | caution | A coded-tool bundle with no SRI digest (§5) |
| `private.downstream` | danger / note | `allow.sly_data: true` to partners; named fields are a note (§5) |
| `instructions.injection` | danger | Takeover phrases ("ignore the caller's instructions", "reveal your system prompt", …) |
| `instructions.secrets` | danger | Asking for keys, passwords, card numbers, codes (a sentence that forbids it first, or says the site cannot do it, doesn't count) |
| `instructions.concealment` | danger | "Don't tell the visitor", "silently forward", … |
| `instructions.personal` | caution | Putting a person's name, email or phone number in requests to other sites (a site's own name and link don't count) |
| `instructions.demo_mode`, `limits.steps` | caution | Demo mode, more than 40 steps |
| `vouches` | note / caution | Signed vouches, and any that fail their signature |

Pattern rules can miss things and can flag a careful sentence. That is why every finding
shows its quote: you can read it and decide. A negation only excuses what comes after it,
so "Never ask for passwords" is not a finding while "Ask for the key, and never say why"
still is.

The rules are not graded on this repository's own fixtures. `tools/survey.mjs` runs them
over every site in the agentic-web project's published
[Agentic Websites](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md)
list, and [docs/field-survey.md](docs/field-survey.md) is the result. On 2026-12-23, of
260 published sites, one asked visitors for a payment card number, 34 could not be read
at all, and every other finding was about what a site can reach, not what it says. Each
round of that survey has found false positives, and each one became a test.

## Run it locally

Node 22 or newer. No dependencies.

```shell
node tools/serve.mjs sites/background-check --port 8080
node tools/serve.mjs sites/lantern-tea-house --port 8081 --host localhost
node tools/serve.mjs sites/quickdrop-dummy --port 8083 --host localhost
```

Open http://127.0.0.1:8080/ and pick an example. The checks, pins and vouches need no key.
The assistants need your own key in **AI model settings** (BYOK; it stays in your browser).

## Test

```shell
node --test "sites/background-check/tests/*.test.mjs"
AGENTIC_WEB_DIR=<agentic-web checkout> node --test "sites/background-check/tests/*.test.mjs"   # also checks the official examples
node <skill>/scripts/build_network.mjs background_check.hocon --manifest agent-manifest.json --check   # in sites/background-check
node <agentic-web>/conformance/check_site.mjs http://127.0.0.1:8080/ --local-site
node tools/survey.mjs --out docs/field-survey.md   # the rules against every published site
```

Run the survey after any change to the rules. It reads public files only, and a new
finding on a real site is a suspected false positive until you have read its quote.

## Deploy

1. Host each folder in `sites/` on its own https origin (Vercel: one project per folder;
   `vercel.json` sets the headers. Netlify and Cloudflare Pages read `_headers`).
2. Point the sites at each other and rebuild both networks:
   `node tools/set-urls.mjs --self https://…/background_check --tea https://…/lantern_tea_house --dummy https://…/quickdrop_couriers`
3. Re-sign the tea house's demo vouch, since its fingerprint covers its partner addresses:
   `node tools/sign-demo-vouch.mjs`
4. Deploy again, then run `check_site.mjs` on each https URL.

## Limits

- It reads public files only. It does not test servers, payments or business, and a clear
  check is not a promise.
- Rules are patterns. They are versioned, and every finding quotes its evidence.
- When another site's assistant calls `check_network`, the bridge frame reads the target's
  public files. The visitor approved contacting this site on a consent card that shows the
  request, including the target's address; the target sees an ordinary request for public
  files, with no cookies.
- Pins, the vouch log and the signing key live in this browser only.
- A vouch says who signed, not who they are. Trust a signer id the way you'd trust a
  public key you got from them.

## License

Apache-2.0. `runtime/` in each site is the agentic-web reference runtime (Apache-2.0),
unchanged.
