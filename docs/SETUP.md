# Deployment setup

Click-by-click steps to put ReproLab on the internet for free. Do them in this
order, because later steps need addresses from earlier ones.

Steps 1 to 8 were followed for real on 2026-12-25 and corrected to match what
each screen showed that day. Step 9 (Groq) was only checked against the
official docs on 2026-12-24. Dashboards change, so a label may differ
slightly. If a step does not match what you see, stop and ask.

**If any service asks for a credit card or payment, stop.** Everything here
should be free. Tell Claude what it asked for.

You will collect six values. Keep them in a private note until the end, then
delete the note. Never paste them into chat, a commit or a screenshot.

| Value | Comes from | Secret? |
|---|---|---|
| Callback secret | Step 1 | Yes |
| GitHub token | Step 2 | Yes |
| MongoDB connection string | Step 3 | Yes |
| API address (`https://...onrender.com`) | Step 4 | No |
| Web address (`https://...vercel.app`) | Step 6 | No |
| Groq API key | Step 9 | Yes |

## Before you start

The Stage 1 code must be on the `main` branch on GitHub. GitHub only lets the
API start a workflow whose file is on the default branch, and Render and
Vercel both deploy from `main`.

## Step 1 - Make the callback secret

In PowerShell:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

It prints 64 characters. That is the callback secret. Save it in your note.

## Step 2 - Create the GitHub token

This token lets the API start the workflow, and nothing else.

1. Go to <https://github.com/settings/personal-access-tokens>.
2. Click **Generate new token**.
3. **Token name**: `reprolab-api-dispatch`.
4. **Expiration**: 90 days. (When it expires, runs fail with "Could not start
   the runner". Make a new token and update it in Render.)
5. **Repository access**: choose **Only select repositories**, then pick
   `JainRishi23/reprolab`.
6. Under **Permissions**, click **Add permissions** and tick **Actions**. It
   is added as "Read-only". Click that **Access** box next to Actions and
   choose **Read and write**. Leave everything else as it is. (**Metadata:
   Read-only** is added by GitHub on its own. That is normal.)
7. Click **Generate token**. Copy the token (it starts with `github_pat_`)
   into your note. GitHub shows it only once.

## Step 3 - Create the database (MongoDB Atlas)

1. Go to <https://www.mongodb.com/cloud/atlas/register> and sign up.
2. Click **Create** to make a cluster. **Atlas pre-selects a paid cluster
   (M10).** Click the **Free** card and check the price box says `$0/hour`.
   - Name: `reprolab`.
   - Untick **Preload sample dataset** (it would use most of the free space)
     and **Automate security setup**.
   - Provider: **AWS**. Region: **Oregon (us-west-2)**, the same region as the
     API, so they talk to each other quickly.
   - Click **Create Deployment**.
3. A "Connect to reprolab" box opens. Under "Add a connection IP address",
   click **Add a Different IP Address**, type `0.0.0.0/0` and click **Add IP
   Address**. This is temporary. Step 5 replaces it with Render's addresses.
4. In the same box, create the database user:
   - Username: `reprolab-api`.
   - Password: make one in PowerShell with
     `node -e "console.log(require('crypto').randomBytes(18).toString('hex'))"`.
     Letters and digits only, because symbols such as `@` or `/` break a
     connection string. Copy it to your note, paste it into the box.
   - Click **Create Database User**.
5. Click **Choose a connection method** -> **Drivers** and copy the connection
   string. It looks like
   `mongodb+srv://reprolab-api:<db_password>@reprolab.xxxxx.mongodb.net/`.
6. Edit it in your note:
   - replace `<db_password>` with the real password
   - add `reprolab` after the last slash, so it ends
     `...mongodb.net/reprolab?...` (this names the database)

## Step 4 - Deploy the API (Render)

1. Go to <https://dashboard.render.com/register> and sign up with GitHub.
2. Skip the welcome questions. Click **New** -> **Blueprint**.
3. Under **GitHub**, click **Connect account** and approve it on GitHub. When
   GitHub asks which repositories, choose **Only select repositories** and
   pick `JainRishi23/reprolab`. Back on Render, click **Connect** next to
   `reprolab`. Give the Blueprint the name `reprolab`. Render reads
   `render.yaml` and shows one service, `reprolab-api`.
4. Render asks for four values:
   - `MONGODB_URI`: the connection string from Step 3
   - `RUNNER_CALLBACK_SECRET`: the secret from Step 1
   - `GITHUB_TOKEN`: the token from Step 2
   - `WEB_ORIGIN`: type `https://example.com` for now. Step 7 fixes it.
5. Click **Apply** (or **Deploy Blueprint**). The first build takes a few
   minutes.
6. Open the `reprolab-api` service. Copy its address from the top of the page
   (`https://reprolab-api.onrender.com` or similar) into your note.
7. Check it: open `<API address>/api/health` in a browser. It should show
   `{"ok":true}`. If it shows `{"ok":false}`, the database is not reachable:
   recheck the connection string in **Environment**.

## Step 5 - Let only Render reach the database

1. In Render, open the service, click **Connect** (top right) and open the
   **Outbound** tab. It lists a few IP ranges.
2. In Atlas, open **Network Access** (under Security).
3. Click **Add IP Address** and add each range from Render.
4. Delete the `0.0.0.0/0` entry.
5. Wait a minute, then open `<API address>/api/health` again. It should still
   show `{"ok":true}`.

## Step 6 - Deploy the web app (Vercel)

1. Go to <https://vercel.com/signup> and sign up with GitHub. Choose the
   **Hobby** plan.
2. Click **Add New** -> **Project**, choose **GitHub**, and click **Install**
   to give Vercel access to `JainRishi23/reprolab` only. Then click **Import**
   next to `reprolab`.
3. Vercel sees three apps and offers to deploy them together as "Services".
   Do not do that. In the list, find **web** and click **Import single
   project**. **Root Directory** must now show `apps/web` and the preset
   **Vite**. Leave the build settings alone: they come from
   `apps/web/vercel.json`.
4. Open **Environment Variables** and add one:
   - Name: `VITE_API_BASE_URL`
   - Value: the API address from Step 4, with no slash at the end
5. Click **Deploy**.
6. When it finishes, copy the production address (`https://....vercel.app`)
   into your note.

## Step 7 - Tell the API where the web app lives

1. In Render, open the service -> **Environment** and click **Edit**.
2. Click in the `WEB_ORIGIN` value box. The old value appears. Select all of
   it and type the web address from Step 6, with no slash at the end.
3. Click **Save, rebuild, and deploy**.

## Step 8 - Give the runner its settings (GitHub)

1. Go to <https://github.com/JainRishi23/reprolab/settings/secrets/actions>.
2. On the **Secrets** tab, click **New repository secret**:
   - Name: `RUNNER_CALLBACK_SECRET`
   - Secret: the secret from Step 1
3. Switch to the **Variables** tab and click **New repository variable**:
   - Name: `API_BASE_URL`
   - Value: the API address from Step 4, with no slash at the end

## Step 9 - Give the runner an AI model (Groq)

The deployment check works without this. Bug-report runs need it.

1. Go to <https://console.groq.com> and sign up. It should not ask for a card.
2. Open **API Keys** and click **Create API Key**. Name it `reprolab`. Copy
   the key (it starts with `gsk_`) into your note. It is shown only once.
3. Open **Settings** -> **Limits** (or the Limits page in the docs menu) and
   note the Free plan numbers for `openai/gpt-oss-120b`: requests per minute,
   requests per day, tokens per minute, tokens per day. Tell Claude what they
   are. The plan assumes 10, 100, 8,000 and 200,000.
4. Go to <https://github.com/JainRishi23/reprolab/settings/secrets/actions>.
5. On the **Secrets** tab, click **New repository secret**:
   - Name: `GROQ_API_KEY`
   - Secret: the Groq key
6. On the **Variables** tab, add two variables:
   - `LLM_PROVIDER` with the value `groq`
   - `LLM_MODEL` with the value `openai/gpt-oss-120b`

To try the agent on your own computer first, see "Run the agent on one
report" in the README.

## Step 10 - Try it

1. Open the web address.
2. Wait for "Server is ready". After 15 quiet minutes the first visit takes
   about a minute, because the free server sleeps.
3. Click **Run deployment check**. In about a minute a screenshot should
   appear, with a link to the GitHub Actions log.
4. Then click **Reproduce** on a bug report. A run takes several minutes. You
   should see the plan, then steps with screenshots, then the verdict, the
   generated test, a video and the logs.

Then delete your private note.

## If something goes wrong

| What you see | Likely cause |
|---|---|
| "Could not start the runner" | The GitHub token is wrong, expired, or lacks Actions "Read and write". Or the code is not on `main`. |
| Stuck on "Queued", then "The runner did not report back in time" | Open the repo's **Actions** tab and read the failed job. Usually `API_BASE_URL` or `RUNNER_CALLBACK_SECRET` is missing in GitHub. |
| The GitHub job says the API answered 401 | The secret in GitHub and the secret in Render are not the same value. |
| The page says the server cannot be reached | `VITE_API_BASE_URL` in Vercel is wrong, or `WEB_ORIGIN` in Render does not match the web address exactly. |
| `/api/health` shows `{"ok":false}` | The database connection string is wrong, or Atlas Network Access does not include Render's addresses. |
| A bug-report run ends with "The AI model is not set up on the runner" | `GROQ_API_KEY`, `LLM_PROVIDER` or `LLM_MODEL` is missing in GitHub (Step 9). |
| A bug-report run ends with "The AI model is rate limited" | The free daily budget is used up. Try again tomorrow. |
| "The site has used its free runs for today" | The daily limit in Render (`DAILY_RUN_LIMIT`, 2 by default) was reached. |
