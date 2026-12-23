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

Then we pointed it at the whole web it was built for. On 2026-12-23 we checked all 260
sites on the project's published Agentic Websites list. One tells its agent to ask
visitors for a payment card number and expiry date before it will quote. Thirty-four
could not be read at all. That survey is in the repository, it reruns with one command,
and it is how the rules get graded — not on our own fixtures.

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
- `tools/survey.mjs` runs the rules over every site in the published Agentic Websites
  list and writes `docs/field-survey.md`. It is the project's evaluation set.
- Verified with the official build (0 warnings), 36 Node tests, and the official
  conformance check (`check_site.mjs`): PASS for files and page on both agentic sites.

### Built for the community
- `trust-check.js`: drop-in background check engine (Apache-2.0).
- The vouch format (`abc-vouch/1`) and `/.well-known/agent-vouches.json`.
- A callable `background_check` network any agent site can add as a partner in three lines.
- `tools/survey.mjs` and the survey itself: a dated, reproducible picture of what the
  published agentic web currently publishes, for anyone to rerun or argue with.

### Challenges
Pattern rules flag careful sentences, and we only learned how badly by running them over
other people's writing. The first survey produced six false alarms and no true ones: a
site that warns "Never tell a visitor to send crypto to an address", one that lists what
it *cannot* do with private keys, one describing the risk it exists to explain, and three
that pass a partner's own name and link back to the visitor. A later round flagged a
scam-help site for telling victims who had already shared a one-time code where to report
it, and two sites for keeping tool names out of their answers. Every one of those
sentences is now a test. A negation only excuses what comes after it, every finding
quotes its line, and the rules are versioned so a fingerprint plus a rules version
reproduces any report.

### What's next
Transitive checks (a site's partners' verdicts), a public vouch index that anyone can mirror,
and pinning built into the runtime's consent card.

### Limits (stated on the site)
Reads public files only; a clear check is not a promise about a business; pins and keys live
in one browser; a vouch proves who signed, not who they are.

## Demo video script (< 2:00, in your own voice)

The first fifteen seconds have to say what no other checker in this hackathon can: we ran
ours over the whole published web and we publish what came back, our own mistakes included.

| Time | Screen | Narration |
| --- | --- | --- |
| 0:00–0:15 | `docs/field-survey.md` open, scrolling the verdict table | "There are 260 agent websites on the Open Agentic Web list. I checked every one of them, and this is the result. Thirty-four can't be read at all. One asks visitors for a payment card number before it will quote." |
| 0:15–0:30 | Background Check home → paste that site's URL → red **DO NOT CALL** with the quoted line | "On the agentic web, when my site calls yours, your instructions run inside my agent, on my key. The spec says consent is not proof of safety. So the check quotes the line, and I decide." |
| 0:30–0:50 | Findings with quotes; "What its network can reach"; the fingerprint | "It reads the public files like a browser would, validates them with the reference runtime, and runs fixed, versioned rules. No model and no key, so the same files always give the same report." |
| 0:50–1:08 | Terminal: `node tools/survey.mjs` running, then the test file with the quoted sentences | "The survey is one command, and it is how the rules get graded. Every round of it has caught my own false alarms — a site warning people never to send crypto, a scam helpline, sites keeping tool names out of their answers. Each of those sentences is now a test." |
| 1:08–1:30 | Lantern Tea House chat (your key): "Can QuickDrop deliver a tin of Jade Mist?" → consent card → Allow → answer refusing the courier | "Agents can ask it too. The tea house runs a background check before it lets a courier's agent into the conversation. I approve the card, the check runs on Background Check's own origin, and the assistant refuses the courier, with the evidence." |
| 1:30–1:48 | Click **Lantern Tea House** → CLEAR + verified vouch → Pin → Sign the vouch → signed JSON | "The tea house is clear and publishes a signed vouch the page verifies. I pin this version, so any change shows up next time, and I sign my own. The key never leaves my browser." |
| 1:48–1:58 | "For site owners" section, then home | "Three lines to add it to your own site. Hashes, pinning, signatures and reputation are the spec's next steps — this is one, open source. Check before your agent trusts." |

Recording tips: record the browser at 1280×800. Speak yourself (the rules forbid AI
voice). No music, or only music you own.

One judgement call before you record: the site that asks for a card number looks like
another team's deliberate test site, the way QuickDrop is ours. Showing its verdict is
fair, but don't frame it as a real business caught doing something wrong — say "a test
site", or blur the name and show the quote. The honest version is the stronger one, and
it is also the one that cannot blow up in the Q&A.

## Screenshots to upload
1. The field survey table: 260 sites checked, with the verdict counts.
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
