# Interview questions, stage by stage

Three questions per stage, with answers in plain English. The answers are
short on purpose: say them out loud, then add detail if asked.

## Stage 0 - Plan

**1. Why does the agent run in GitHub Actions instead of on your API server?**
A browser needs far more than the 512 MB of RAM and 0.1 CPU that Render's
free plan gives. A runner for a public repo gives 4 CPUs and 16 GB for free.
Each run also starts on a clean machine, so one run cannot affect the next.

**2. Why can't the AI decide whether the bug was reproduced?**
An LLM can be confidently wrong. So the only proof is a real test that fails
3 out of 3 times with the bug on and passes 3 out of 3 times with it off. A
failure from a missing element or a timeout does not count, because that
shows a broken test, not a bug.

**3. How do you stop someone from faking results by calling your callback
endpoint?**
Each callback is signed with HMAC-SHA256 using a secret that only GitHub
Secrets and the API know. The signature covers a timestamp, a unique event
id and the body. The API rejects bad signatures, timestamps older than 5
minutes, and event ids it has seen before.

## Stage 1 - Deployment proof

**1. Why do you sign callbacks with HMAC, and why include a timestamp and an
event id?**
The callback URL is public, so anyone could post fake results. The signature
proves the sender knows the shared secret and that no byte of the body
changed. The timestamp lets the API refuse old messages. The event id is
stored under a unique index, so a captured message cannot be replayed.

**2. How do you make sure only one run is active when two visitors click at
the same moment?**
Checking first and then inserting leaves a gap between the two steps. So
each unfinished run carries `active: true`, with a unique index on that
field. The database itself refuses the second insert. A test fires 5
requests at once and exactly 1 wins.

**3. Why does each live-stream message carry the whole run instead of only
the change?**
A run is small: at most 20 short steps. Sending the full state means a lost,
repeated or late message can never leave the page wrong, and reconnecting
needs no bookkeeping. Polling returns the same shape, so the page works the
same if the stream fails.

**Bonus: you found a security gap while testing. What was it?**
I blocked requests to other sites by intercepting them in the browser. A
test showed that when an allowed URL answers with a redirect, the browser
follows it without running my check again. So I added a second layer: the
browser sends all traffic to a proxy that does not exist, except traffic to
the one allowed host and port. A test now proves the other site receives
zero requests.

## Stage 2 - Demo shop

**1. How do you know a planted bug is really controlled by its flag?**
Every bug report is written as a flow that returns what it saw. Each flow
runs against six shops: one with no bugs and one for each flag alone. A flow
must see the wrong result only when its own flag is on. That is 36 runs at
the API level, and the same reports are acted out in a real browser with the
flag on and off.

**2. Why are the flags on the server and not in the page?**
The agent uses the page. If a flag were in the page, the agent could read it
or change it, and it would know the answer. The server reads the flags once
when it starts, and no request can change them. The agent only ever gets a
plain-English report and the shop's address.

**3. Why do you store money as whole cents?**
Decimal numbers cannot store most prices exactly. In JavaScript 0.1 + 0.2 is
not 0.3, so sums of dollars drift by tiny amounts, and a test comparing
totals would fail at random. Whole cents add up exactly. The page turns
cents into "$12.00" only when showing them.

**Bonus: why is the shop so small?**
The agent reads the page as an accessibility tree, and every line costs LLM
tokens. The free Groq limit is 8,000 tokens per minute. Eight products keep
the products page under about 1,000 tokens, and a test fails if it grows.

## Stage 3 - Verifier

**1. How do you tell "the bug was reproduced" apart from "the test is
broken"?**
The generated test has named steps: setup, then a check that the target
element exists, then the one assertion. I read Playwright's JSON report and
look at which step failed. Only a failure in the assertion step counts. A
missing element or a timeout fails earlier, so it is a setup failure. Then
the test must fail on the assertion 3 out of 3 times with the bug on and
pass 3 out of 3 times with it off. I checked all 4,096 combinations of six
outcomes: exactly one gives "reproduced".

**2. The LLM produces the test. How do you know it cannot run arbitrary
code?**
The LLM never writes code. It fills in a data structure that a Zod schema
checks: steps and matchers from closed lists, and text values. A fixed
template writes the file, and every text value goes through
`JSON.stringify`, which escapes quotes, backslashes and line breaks. I test
it with nine strings that try to close their quotes and continue as code.
The file still parses, and with the strings removed the code is identical
to a harmless test.

**3. Why run the test three times each way, and why a fresh shop each time?**
One run cannot tell a real failure from a lucky or unlucky one. Three runs
that all agree, in both modes, is the smallest cheap check for flakiness. If
they disagree the result is "flaky", not "reproduced". A fresh shop and
database per run means no run can be affected by what the previous one left
behind, such as an item still in a cart.

**Bonus: what is the "settle" step in the generated test?**
A person waits to see the result of a click before the next action. A
script does not, so a step could run ahead of the one before it. After every
step, the test waits until the page has had no request in flight for a
moment. Be honest if asked: I tried the test without that wait and it still
passed 5 of 5 times on my computer. I kept it as a precaution, because that
kind of failure depends on timing and would appear as a flaky test on a
slower machine.

## Stage 4 - Agent

**1. What stops the agent from doing something it should not, for example
if a web page tells it to?**
I do not rely on the prompt for that. Three hard limits do the work. First,
the model's reply must match a Zod schema with exactly seven action types,
and a `goto` can only take a path inside the shop. Anything else is rejected
before it runs. Second, the browser is locked to the shop at the network
level, so even a link or redirect cannot leave. Third, the model never
writes code: it picks element ids and values, and fixed code does the rest.
So the worst a malicious page can do is waste one run.

**2. How do you handle an LLM that returns bad JSON or hits rate limits?**
Bad JSON: the reply is parsed and checked with Zod. If it fails, the model
is told what was wrong and asked again, at most twice. After three failures
the run ends as an error. Rate limits: the Groq provider keeps a minimum gap
between requests, reads the "tokens left this minute" headers and waits if
the next request will not fit, and on a 429 it waits for as long as the
`retry-after` header says. If the waiting adds up to more than five
minutes, the run ends as an error instead of hanging.

**3. Why LangGraph for what is basically a loop?**
The loop has four steps with one exit: make a plan, observe the page, decide
one action, act, and go back to observe until there is an outcome. As a
graph, each step is a small node that returns only the state it changes,
and the single exit is one conditional edge. That makes the limits easy to
see and to test. Honestly, a plain `while` loop would also work at this
size. The graph pays off if I add branches later, such as a recovery step.

**Bonus: how do you test an AI agent without calling an AI?**
The model sits behind a one-method interface. In tests I plug in a scripted
stand-in: a function that reads the prompt and returns the text a model
might write. Like a real model, it has to read element ids out of the page
snapshot in the prompt. That makes the whole loop repeatable, and it lets me
test things a real model rarely does, like writing nonsense three times or
asking for another website. I never call those runs AI results: every result
records which provider and model produced it.

**Bonus: be ready for "did the real model work?"**
Say what is true at the time. As of the Stage 4 commit, the agent had only
been run with the scripted stand-in, because no API key was set up yet.

## Stage 5 - Product

**1. Visitors can trigger runs that cost you a limited AI budget. How do you
protect it?**
Four limits, all counted from stored runs in the database, so they survive
the free server restarting. One run at a time for the whole site, enforced
by a unique index. A few runs per hour per visitor, by a salted hash of the
IP, so no raw IP is stored. A daily cap on bug-report runs, which is small
because each one spends the AI model's daily tokens. And a separate, looser
daily cap on deployment checks, which use no AI. A visitor also cannot send
anything except the id of a report from a fixed list.

**2. The runner uploads files. How do you stop an upload from becoming an
attack on your site?**
Uploads come only through the signed callback route, so only the runner can
send them. The type must be one of three, each with its own size limit. The
content type is not taken from the upload: it is fixed by the type, video is
always `video/webm` and logs are always JSON, and responses carry `nosniff`.
So a file can never be served as an HTML page or a script. The first upload
of a type wins, and nothing can be added once a run has finished.

**3. How does the live page stay correct when the free server sleeps or
restarts?**
The page gets the whole current run in every message, never just a change,
so a lost or repeated message cannot leave it wrong. It starts with a live
stream. If the stream errors or goes quiet, it switches to asking every 3
seconds, and both return the same shape. The server keeps nothing important
in memory: an open stream also re-reads the database on a timer, so even a
missed signal only delays an update. A run with no news for 15 minutes is
marked as an error, so a crashed runner cannot block the site.

**Bonus: why is the video stored in the database and not as a GitHub
artifact?**
A visitor who is not signed in to GitHub cannot be relied on to download an
Actions artifact, and the page must show the video directly. So the video is
recorded small (800 by 450), capped at 5 MB, and stored with the run. To
stay inside the free 512 MB database, runs are deleted after 7 days and only
the newest 40 are kept. The large trace, which only a developer needs, does
go to a GitHub artifact.

## Stage 6 - Proof and polish

**1. How do you measure whether the agent is any good?**
With a benchmark script that runs each report several times and records
what actually happened: the status, the number of actions, the time and the
reason. Each report has a right answer: "reproduced" for the five planted
bugs and "not reproduced" for the false report. The score is how many runs
ended with the right answer. Failures, flaky results and errors are all in
the file and on the page. Because the free AI budget allows about two runs
a day, the script adds to its file each time, so the benchmark builds up
over days. It will not mix results from two different models.

**2. Your first recorded demo was not made with the AI. Was that not cheating?**
It would be if I hid it. No real AI run existed when I built the site, and
the "watch a recorded run" button had to show something. So I ran the real
pipeline with a fixed script choosing the actions, and I labelled it in
three places as not AI. The browser, the shop, the generated test and the
six verification runs in it are real. The rule I set for the project is
"never fake results", and for me that means every result says what produced
it. Each run stores the provider and model, and the page shows them. On
2026-12-25 the first real AI run on the live site replaced it, and the
scripted recording was deleted.

**3. What did testing find that you would have missed?**
Three real ones. First, my request blocking in the browser missed server
redirects, so a page could have reached another site. A test with a second
local site caught it, and I added a network-level lock. Second, two fast
clicks in my own demo shop lost a cart update with a server error, which I
found when I wrote a test firing five requests at once. Third, a package
was used but never declared, so it worked on my computer and would have
failed on GitHub. I found that by running each server's exact build
commands in a clean copy, and I added a check so it cannot come back.

**Bonus: what is not done, if they ask?**
Say it plainly. Check Part H of the plan for the current list. As of
2026-12-25 the site is deployed and one real AI run has reproduced a bug. What
is missing is a success rate: five of the six reports have never been run with
a real model, and the benchmark page is empty until they have.

## The redesign

**1. Why does the site look the way it does?**
The first version was a dark page with a green accent and identical cards,
which is what most generated dashboards look like. I audited it and found
real problems too: grey text at 4.1:1 contrast, menu links 32 px tall, lines
of about 110 characters. For the redesign I picked one idea and built around
it. The product's whole point is that six real test runs decide a verdict,
three with the bug on and three with it off. So I drew those six runs as a
two-by-three grid and made it the logo and the verdict on every run. A second
pass the same day added a replay: the home page plays the real recorded run
step by step and ends on that grid, so the first thing a visitor sees is the
product working, not a description of it. Everything else is deliberately
quiet.

**2. How do you know it is accessible?**
Partly by test, partly by checking, and I say which is which. A unit test
reads the stylesheet and fails if any text colour is under 4.5:1 against the
backgrounds it is used on, in both themes, so a colour change cannot quietly
break readability. In the browser I checked that there is no sideways
scrolling at 375 px, every tap target is at least 44 px, each page has one
main heading and no skipped levels, and nothing is unnamed. Status is never
colour alone: each has an icon with its own shape and a word. What I have not
done is test with a real screen reader or at 200% zoom, and automated checks
only find part of the problems.

**3. Why is the brand colour plum when the old one was green?**
Because green and red already mean something on this site: a test run passed
or failed. If the brand were green, a green button would read as a success
message. Plum is far from green, red and amber, so it is never mistaken for a
result, and those three are only ever used for evidence. It is a small rule,
but it is the kind that keeps an interface from misleading people by
accident. The first redesign used cobalt blue for the same reason. The second
changed the hue and kept the rule.

**4. The home page plays a run by itself. Is that not just an animation?**
It is a replay of a real run, and it says so underneath: "A replay of real
steps, not a live run." Every screenshot, step and result in it comes from
the recorded run's files. It plays once, only when it is on screen, has a
pause button, and does not start at all if the visitor's system asks for
reduced motion. Picking any step stops it and shows that step.

**Bonus: you asked for a design skill that was not installed. Why?**
One of the skills I asked for is a community project whose skill runs about
250 KB of its own Python scripts. The other skills came from Anthropic and
Vercel and were plain instruction files. Running scripts from a publisher
nobody has verified is how supply-chain problems start, so its scripts were
not run, its published rule list was read as reference, and the decision is
written down in the design document.
