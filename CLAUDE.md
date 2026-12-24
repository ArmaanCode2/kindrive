# KinDrive: rules for Claude Code

"I" is the owner of this project.

## How much to do
- Run the tests for what you changed, once. Run the full suite once at the end.
- Don't benchmark, compare old and new, or re-run passing tests unless I ask.
- Do what I asked. If you notice other work worth doing, list it at the end and recommend what it will improve.
- For a bug that's hard to reproduce, or a risky change like a migration, check as much as you need to.

## My say
- Never push: I do that.
- Deploy only when I say so. One yes covers one deploy.
- Start a new phase only when I ask.
- Nothing that costs money or needs a card. TURN stays off.
- No new packages that ship to players without asking. New developer tools only after a licence check; list them in the report.
- Models: CC0, or CC BY with a credit in the game's settings and the README.
- At most 7 subagents at a time. What is limited on my computer is the processor (40 %, see below), not the number of agents.
- Look before you delete anything you did not make. Stop only programs you started.

## Privacy and security
- The repo is public: no private paths, addresses, email, keys or other projects of mine in files or commits.
- Never log or show players' IP addresses.
- No `innerHTML` with player text.

## Working here
- Windows 11, Git Bash and PowerShell, Node 24.
- Commit after each step on `main`; the message says what changed for players. Update `PROGRESS.md` with it, so a crash of the PC loses little.
- No allocation per frame in network, physics and drawing code.
- Browser checks run in my Brave with a temporary profile and no window. Never download a browser.
- Deploy a clean commit: `KINDRIVE_BUILD=$(git rev-parse --short=10 HEAD) npm run deploy`, then compare `/build-id.txt` with it. `npx wrangler rollback` goes back.
- Write to me in simple words, short, with tables, without emoji.

## Tests run in the cloud
Type checks, the test suite, the bots and the build run on a Claude Code cloud machine. My computer is only for a test that needs it (frame rate on my graphics cards, my screen, my devices); tell me why before you start one.

1. Commit first: only what is in git is uploaded. Never upload keys or passwords. Do not push for this; `scripts/cloudSession.ps1` uploads the local copy.
2. Write the task to a file, without a double quote in it, and start the script in a window of its own, as the top of the script shows. It saves the session's link.
3. The task says:
   - You only run tests and report. Do not edit, commit, push or open pull requests.
   - The right commit. If the branch is missing: `git checkout -b <branch> <commit>`.
   - The machine is Linux with 4 processors and 15 GB, and has no Windows tools. Run `npm ci` first.
   - Use Node 24 for every check (the machine starts with 22): `npx -y -p node@24 -c '<command>'`.
   - List each check with pass or fail, counts and seconds, and say what was not run.
4. More work for the same session: `claude -p "<message>" --cloud <session id>`.
5. Read the results with a tool for cloud sessions if there is one. Otherwise give me the link.

On my computer tests use at most 40 % of the processor, less while other programs are busy, one heavy job at a time: `node scripts/lib/capped.mjs <command>`. Keep the job name in `scripts/lib/cpuCap.ps1`: runs side by side share one limit through it. Both files are kept out of git. Stop any dev server you started when you are not using it.
