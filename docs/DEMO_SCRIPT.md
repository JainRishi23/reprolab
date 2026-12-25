# Demo script

A five-minute walk-through for an interview or a screen share. Each part has
what to click and what to say. Say only what is true on the day: check the
"Before the demo" list first.

## Before the demo

1. Open the live site 5 minutes early. The free API sleeps after 15 quiet
   minutes and needs about a minute to wake. Wait for "Server is ready".
2. Check **Run history**. If today's two bug-report runs are already used,
   you cannot start a live one. Plan to use a past run or a recorded run.
3. Open these in tabs: the site, the GitHub repo, `docs/ARCHITECTURE.md`.
4. Know which statements are true today:
   - Is the site deployed? If not, demo locally with `npm run dev`.
   - Has the agent run with a real AI model? If not, say so. The recorded
     run that ships with the repo was made with a script in place of the
     model, and the page says that.
   - Is there a benchmark? If the Benchmark page is empty, say it has not
     been measured yet.

## 1. The problem (30 seconds)

**Say:** "A bug report is a paragraph of English. Before anyone can fix the
bug, someone has to turn that paragraph into steps that fail reliably.
ReproLab does that: it takes a plain-English report and produces a
Playwright test that fails because of the bug, and it proves the test is
real by running it."

## 2. Pick a report (30 seconds)

**Click:** the home page. Point at the six report cards.

**Say:** "A visitor can only pick one of these. There is no text box. That is
deliberate: the only thing my API accepts from the public is the id of a
report from a fixed list, so there is nothing to inject. One of the six is a
false report, where the shop is right and the reporter is wrong. The right
answer for that one is 'not reproduced'."

## 3. Watch a run (2 minutes)

**Click:** Reproduce on "Checkout total is wrong after I remove a coupon".
If you cannot start a live run, open one from **Run history**, or click
**Watch a recorded run**.

**Say, while it loads:** "The API does not run a browser. Its free server has
half a gigabyte of memory. It starts a GitHub Actions job instead, and
passes exactly two values: the run id and the report id. The job starts a
fresh copy of a small demo shop with that bug switched on."

**Point at the plan:** "First the model turns the report into a plan: steps,
the expected result, the reported result."

**Point at the timeline as steps arrive:** "Then it works one action at a
time. It reads the page the way a screen reader does, picks one action from
a menu of seven, and my code checks that action against a schema before
running it. Each step and screenshot comes back to the API as a signed
message."

**If it is a recorded run, say so:** "This one is a recording, which is why
it loaded instantly. The banner at the top says so." If it is the scripted
recording: "And this particular recording used a script instead of the AI
model, which the page also says. Everything else in it is real."

## 4. The verdict (1 minute)

**Scroll to:** Verdict.

**Say:** "This is the part I care about most. The AI saying 'I found it'
counts for nothing. The agent hands over its steps and one assertion as
data, and a fixed template writes this test. Then the test is run six
times: three with the bug switched on, three with it off, each time on a
brand new shop. It is 'reproduced' only if it fails on its assertion three
out of three times with the bug, and passes three out of three without it.
A missing element or a timeout does not count. If the runs disagree, the
result is 'flaky'."

**Click:** Copy on the test. "And this is a real Playwright test someone
could drop into a project."

## 5. Evidence and limits (30 seconds)

**Scroll to:** the video, console errors and network calls.

**Say:** "For debugging there is a video of the session, console errors, and
the API calls the page made."

**Then be upfront:** "It runs entirely on free tiers, so it has real limits.
The AI budget allows about two full runs a day, the API sleeps, and a run
takes several minutes. That is why recorded runs exist."

## If something goes wrong

| Problem | What to do and say |
|---|---|
| "Server is waking up" | Keep talking through part 1 and 2. It takes about a minute. "This is the free server waking. The page tells the visitor what is happening." |
| "The site has used its free runs for today" | Open a past run from Run history. "The daily limit protects the free AI budget." |
| A run ends as Error | Open it and read the reason out loud. "Errors are shown, not hidden. Here the AI model was rate limited." |
| A run ends as Not reproduced on a real bug | Do not hide it. "The agent did not manage this one. The verifier refused to call it reproduced, which is the system working as designed." |
| The whole API is down | Click **Watch a recorded run**. "Recorded runs are static files, so they work with the API down." |

## Questions you are likely to get

Longer answers are in [INTERVIEW.md](INTERVIEW.md).

- **"How do you know the AI did not just make up a test that fails?"** The
  test must pass on the healthy shop too. A made-up failing test fails in
  both, and that is "not reproduced".
- **"What if the page tells the agent to do something bad?"** The model can
  only pick from seven actions inside the shop, and the browser is locked to
  the shop at the network level. The worst case is a wasted run.
- **"Why not let the model write the test code?"** Code from a model would
  have to be run without being trusted. Data can be checked with a schema.
  The template can only produce a few known Playwright calls.
- **"How accurate is it?"** Answer from the Benchmark page, with the number
  of runs it is based on. If it is empty, say it has not been measured yet.
- **"What would you do with a budget?"** A model with higher limits, a
  server that does not sleep, runs in parallel, and a real app instead of a
  demo shop.
