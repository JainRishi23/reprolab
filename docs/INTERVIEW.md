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
