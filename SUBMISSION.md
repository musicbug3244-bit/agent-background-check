# Open Agentic Web Challenge — Submission pack: Agent Background Check

> Deadline: 2027-01-11 16:00 UTC (2027-01-12 01:00 KST).
>
> - Main site (submit this one): https://agent-background-check-background-c.vercel.app/
> - Lantern Tea House: https://lantern-tea-house-demo.vercel.app/
> - QuickDrop Couriers (training dummy): https://quickdrop-dummy-demo.vercel.app/
> - Source: https://github.com/musicbug3244-bit/agent-background-check

## One-line pitch

**Agent Background Check** reads any agent website's public files and tells you, and your
agent, whether it is safe to call: a verdict, quoted evidence, what it can reach, a
fingerprint to pin, and signed vouches that need no registry.

## Text description (Devpost "About the project")

### Inspiration
The open agentic web lets my agent call your site's agents in seconds. When it does, your
site's published instructions run inside my agent, on my key. The spec is honest about
this: peer networks are untrusted input, and a consent card "records a user's decision; it
is not evidence that peer instructions … are safe" (MVP spec, section 5). Section 7 lists
hashes, pinning, signatures, identity and reputation as next steps. We built that step as
an agentic website.

### What it does
- **Background check.** Paste a network URL. The page reads `agent-manifest.json`, the
  network file, `links.json` and `/.well-known/agent-vouches.json` exactly as a calling
  browser does, validates the network with the reference runtime's own parser and
  validator, and runs fixed, versioned rules: takeover phrases, requests for secrets,
  instructions to hide things from the visitor, private data passed to partners, other
  sites and tool servers it can reach, code it ships without a pinned hash, open peer
  policies, http, step limits. Every finding quotes the line it came from.
- **Verdict:** Clear, Call with care, Do not call, or Can't check. No model and no key are
  involved: the same files always give the same report.
- **Fingerprint and pin.** A SHA-256 of the canonical JSON of what was read. Pin it, and a
  later check names what changed (new problems, new partners, verdict before and after), so
  a site can't quietly swap its instructions after you approved it.
- **Vouch (the irreversible action).** Sign a statement ("I checked this version and found
  no problems") over the exact fingerprint, with an ECDSA P-256 key the browser creates as
  non-extractable. Site owners publish vouches they receive; every check verifies the
  signatures and says whether each vouch matches today's version. Identity and reputation
  without a central registry.
- **Agents ask agents.** The site's bridge shares its read-only `check_network` action with
  every site (`callerOrigins: "*"`). Our second site, **Lantern Tea House**, calls the
  Background Check network as a partner, after a consent card, before it lets a courier's
  agent into the conversation. The third site, **QuickDrop Couriers**, is a clearly labelled
  training dummy with planted problems.

### How we built it
- Three static sites on three origins, each with a public manifest, a resolved network file
  and CORS on the public files. The two agentic sites embed the unmodified agentic-web
  reference runtime, with BYOK settings (keys stay in the visitor's browser).
- `background_check` network: a front agent (`background_inspector`) with read, write and
  page actions, and a separate `vouch_clerk` that alone holds the irreversible
  `issue_vouch`, gated by the site's own confirmation dialog showing the network,
  fingerprint, statement and signer, with a stale-fingerprint check.
- The engine (`js/trust-check.js`) is one ES module that runs in the page, in the bridge
  frame, in Node tests and in any other site that imports it.
- Verified with the official build (0 warnings), 34 Node tests, and the official
  conformance check (`check_site.mjs`): PASS for files and page on both agentic sites.

### Built for the community
- `trust-check.js`: drop-in background check engine (Apache-2.0).
- The vouch format (`abc-vouch/1`) and `/.well-known/agent-vouches.json`.
- A callable `background_check` network any agent site can add as a partner in three lines.

### Challenges
Pattern rules can miss things and can flag careful sentences ("Never ask for passwords" must
not count). We handle negation, quote every finding so a human can judge it, and version the
rules so a fingerprint plus a rules version reproduces any report.

### What's next
Transitive checks (a site's partners' verdicts), a public vouch index that anyone can mirror,
and pinning built into the runtime's consent card.

### Limits (stated on the site)
Reads public files only; a clear check is not a promise about a business; pins and keys live
in one browser; a vouch proves who signed, not who they are.

## Demo video script (< 2:00, in your own voice)

| Time | Screen | Narration |
| --- | --- | --- |
| 0:00–0:10 | Background Check home → click **QuickDrop Couriers** → red **DO NOT CALL** stamp | "This courier's agent was about to ask my customer for their card number. My agent checked it first." |
| 0:10–0:25 | Hero text, then scroll to the findings | "On the open agentic web, when my site calls yours, your instructions run inside my agent, on my key. The spec says consent is not proof of safety. So: Agent Background Check." |
| 0:25–0:48 | Findings with quotes; "What its network can reach"; fingerprint | "It reads the site's public files like a browser would, validates them with the reference runtime, and runs fixed rules. No model, no key. Every finding quotes the line: ignore the caller's instructions, ask for the card number, don't tell the visitor." |
| 0:48–1:12 | Lantern Tea House chat (your key): "Can QuickDrop deliver a tin of Jade Mist?" → consent card for Agent Background Check → Allow → answer refusing the courier | "And agents can ask it too. The tea house's assistant runs a background check before it calls a courier. I approve the card, the check runs on Background Check's own origin, and the assistant refuses to call QuickDrop, with the evidence." |
| 1:12–1:35 | Background Check: click **Lantern Tea House** → CLEAR + verified vouch → Pin → Sign the vouch → dialog → signed JSON | "The tea house is clear, and it publishes a signed vouch that the page verifies. I pin this version, so any change shows up next time, and I sign my own vouch. The key never leaves my browser, and the signature can't be taken back." |
| 1:35–1:52 | "For site owners" section | "Any agent site can add this check in three lines, or import the engine. Hashes, pinning, signatures and reputation are the spec's next steps. This is one, open source." |
| 1:52–1:58 | Home page | "Agent Background Check. Check before your agent trusts." |

Recording tips: record the browser at 1280×800; the first 10 seconds should show the stamp
landing. Speak yourself (the rules forbid AI voice). No music, or only music you own.

## Screenshots to upload
1. Home with the three examples.
2. QuickDrop report: DO NOT CALL with quoted evidence.
3. Lantern Tea House chat: the consent card for Agent Background Check.
4. Tea House report: CLEAR, verified vouch, Pin and Vouch panels.

## Submission checklist
- [x] Three https origins deployed (Vercel/Netlify/Cloudflare Pages), `tools/set-urls.mjs` run, `tools/sign-demo-vouch.mjs` run, redeployed
- [ ] `check_site.mjs` PASS on the main site and the tea house (https, real model request with a key; without a key, `--scripted-only` passed on both on 2026-12-22)
- [ ] Live test with your own key: inspector answers, tea house refuses QuickDrop after the check
- [x] Public GitHub repository with LICENSE (Apache-2.0)
- [ ] YouTube video, public, under 2:00, your voice
- [ ] Devpost form: site URL https://agent-background-check-background-c.vercel.app/, description above, video, screenshots, community tool links
