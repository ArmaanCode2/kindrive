# KinDrive: rules for Claude Code

## Tests run in the cloud, not on the owner's computer
Asked for on 2026-12-23.

- Edit the code here. Run tests on a Claude Code cloud machine: type checks, the test suite, the bots, the build.
- Use this computer's processor or graphics card only for a test that truly needs it (frame rate on its graphics cards, its screen, its devices), and tell the owner why before starting it.

### Starting a cloud session
1. Commit first: files that are not in git are not uploaded. Never upload keys or passwords.
2. Do not push for this. `scripts/cloudSession.ps1` sets `CCR_FORCE_BUNDLE=1`, so the local copy is uploaded and not GitHub's version.
3. Write the task to a file, without a double quote in it, and open the script in a window of its own: `claude --cloud` works only from a real terminal. The top of the script shows the command. It saves the session's link to a file.
4. Check that the cloud has the right commit. If the branch is missing there, tell it: `git checkout -b <branch> <commit>`.
5. More work for the same session: `claude -p "<message>" --cloud <session id>`.
6. Read the results with a tool for cloud sessions if there is one. Otherwise give the owner the link.

### What the task says
- You only run tests and report. Do not edit, commit, push or open pull requests.
- The machine is Linux with 4 processors and 15 GB, and has no Windows tools. Run `npm ci` first.
- List each check with pass or fail, counts and seconds, and say what was not run.

### On this computer
- Tests may use at most 40 % of the processor, and less while other programs are busy: `node scripts/lib/capped.mjs <command>`. It uses `scripts/lib/cpuCap.ps1`, whose job name must stay as it is, because the owner's projects share one limit through it. Both files are on this computer only and kept out of git.
- Stop any dev server you started when you are not using it.
