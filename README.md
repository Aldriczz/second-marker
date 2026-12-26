# Second Marker

When many teaching assistants mark the same assignment, the same work can get different marks. Second Marker imports the submissions, plans two markers for each, keeps the two from seeing each other's marks, and shows a coordinator where they disagree before the results go out. A small statistics service looks for markers who are stricter, more lenient or less consistent than the others, and says so only when the data supports it.

![Two marks for one submission, printed on each other. Black is what both markers gave, and the 17 points that only one gave stay red](docs/comparison.png)

All people, marks and student answers in the demo are invented. Nobody uses it for real marking.

## What it does

- A coordinator creates an assignment with a rubric and a tolerance, and imports submissions from a CSV file of up to 20,000 rows. The import runs in the background, shows its progress, and lists every rejected row with a reason.
- A submission can have a file: a PDF or a picture of up to 10 MB. The browser sends it straight to S3, and the server checks what really arrived.
- A plan gives each submission two different markers, keeps the work even, and varies the pairs. The coordinator sees it before it is stored.
- A marker gives points and comments for each rubric line. The draft saves itself, can be undone, and survives a lost connection or a closed page. A submitted mark cannot be changed.
- When both marks are in, they are compared. Up to the tolerance, the final mark is the average. Above it, or when one rubric line is far apart although the totals are close, a review opens.
- The coordinator settles a review with a final mark and a reason, which both markers can read. A final mark can be corrected later, and the old one stays visible with the reason.
- Every change of points is kept in a history that cannot be edited.
- A dashboard shows progress and open reviews. Final marks can be downloaded as CSV.
- Marker analysis shows who may be strict, lenient or inconsistent, with the uncertainty. It calls this a signal to check, and says "not enough data" when that is the case.
- Pages update by themselves when something changes.
- A coordinator invites people by mail. Everybody can change a password, and ask for a link when it is forgotten.

## Run it

You need Node.js 24.2 or later, and [uv](https://docs.astral.sh/uv) for the marker analysis and for the imitation of S3. The demo and `npm test` do not start without it. uv gets Python by itself. You do not need Docker or PostgreSQL.

```bash
npm install
npm run demo
```

This builds the apps, starts a temporary PostgreSQL server, adds the invented data, and starts the web app on http://localhost:3100, the API on port 3101, the worker, the analysis service on port 3102, and an imitation of S3 ([moto](https://github.com/getmoto/moto)) on port 3103. Only this computer can reach them. Set `WEB_PORT`, `API_PORT`, `ANALYSIS_PORT`, `STORAGE_PORT`, `API_METRICS_PORT` and `WORKER_METRICS_PORT` to use other ports. Ctrl+C stops everything and deletes the database.

The sign-in page lists the demo accounts. They all use the password `demo-password`.

| Account | Role |
|---|---|
| ratna@example.com | Coordinator |
| nadia, bram, citra, dimas, yusuf, hana, joko, maya @example.com | Markers |

The midterm has 288 rows in two files. In its invented marks, Joko is made 7 points too strict and Maya scatters more than the others. The analysis page should find both, and nobody else.

The demo works without Redis, and says so. To see it with Redis, start one and name it:

```bash
docker run --rm -p 127.0.0.1:6379:6379 redis:8-alpine
REDIS_URL=redis://127.0.0.1:6379 npm run demo
```

With Docker:

```bash
cp .env.example .env            # then choose a password
docker compose up --build
docker compose run --rm migrate node dist/create-user.js coordinator you@example.com "Your Name"
```

For the invented data, run `docker compose run --rm migrate node dist/seed.js` on an empty database instead, and set `DEMO=true`.

## Architecture

```
                              ┌── PostgreSQL ────────────── worker
Browser ── Next.js ── NestJS ─┤   data, history,            reads the job queue,
   │       (3100)     (3101)  │   job queue, notifications  imports the files
   │                          ├── analysis service, Python (3102)    │
   │                          │   ids and marks only                 │
   │                          └── Redis: cache, login limits         │
   └───── files, with a signed address ──── S3 ──────────────────────┘
```

| Folder | Content |
|---|---|
| `apps/api/src/rules.ts` | The marking rules as plain functions |
| `apps/api/src/marking` | Saving, submitting, comparing and settling a mark |
| `apps/api/src/import`, `worker.ts`, `queue.ts` | Reading the file, and the job that imports it |
| `apps/api/src/files` | Signed addresses, and the check of what was uploaded |
| `apps/api/src/allocation/plan.ts` | Who marks what, without a database |
| `apps/api/src/contract.ts`, `openapi.ts` | The shapes of the answers, and the document made from them |
| `apps/web/lib/api.ts`, `send.ts` | The typed client, for pages on the server and for forms in the browser |
| `apps/api/src/redis.ts` | The connection to Redis, which every caller can do without |
| `apps/api/src/telemetry`, `apps/web/lib/tracing.ts`, `apps/analysis/tracing.py` | Traces, metrics and logs, in three processes |
| `apps/api/src/live` | Telling browsers that something changed |
| `apps/api/src/assignments`, `analysis` | Assignments, dashboard, CSV, and the request to the analysis service |
| `apps/api/src/auth` | Passwords, sessions, the login limit, the guard that runs before every route |
| `apps/api/src/accounts`, `mailer.ts` | Invitations and new passwords, and the mails for them |
| `apps/web/lib/marking`, `components/marking` | The marking workspace: the Redux store, merging two versions, the copy in the browser |
| `apps/web/proxy.ts` | Passes `/api` on, and gives every page its content security policy |
| `apps/api/migrations` | The SQL schema |
| `apps/analysis` | The statistics (`method.py`), the service around it, and the evaluation |
| `apps/web` | Next.js pages and forms |
| `e2e` | Playwright tests |
| `infra` | Terraform for AWS |

The shape of every request and answer is one zod schema in the API. The schema gives the TypeScript type, checks the request, removes every field from an answer that it does not name, and becomes part of [openapi.json](openapi.json). The web app gets its client from that document (`npm run client`), so a wrong path, a missing field or an answer that changed fails the type check. A test fails when the document is old, and `npm run lint` when the client is. In the demo, http://localhost:3101/api/docs shows the document as a page.

[DESIGN.md](DESIGN.md) describes the import, the live updates and what can go wrong in each step.

## Decisions and their price

**1. One row is locked when a mark is submitted.** Two markers can submit at the same moment. Without a lock, each transaction sees only its own mark, and nobody compares them. Both transactions therefore lock the row of the submission first, so the second waits and then sees the first. The price: two people who work on the same submission wait for each other for a few milliseconds.

**2. The API decides who sees what, with one rule.** Both marks can be read only when the submission has the status `review` or `final`, and it gets there only inside the transaction above. Hiding marks in the interface would not stop a direct request. The coordinator is held to the same rule and sees who has submitted, but no points. The price: a coordinator cannot look at one early mark, even with a good reason.

**3. Plain SQL with the `pg` driver, and SQL migrations.** Locks, constraints and the append-only trigger are the core of this project, and here they can be read as they run. The price: the types of query results are written by hand, so a wrong type is found by a test and not by the compiler. An ORM such as Prisma or a query builder such as Kysely would check more.

**4. Sessions in the database instead of a JWT.** Signing out ends the session on the server at once. The cookie is httpOnly, and the database stores only a hash of it. The browser sends `/api` requests to the Next.js address, which passes them on, so there is no CORS and no second cookie domain. A request that changes something is refused when the browser says that another site sent it. The price: one extra query for each request.

**5. The login limit is shared by all API servers.** Five failed attempts block an email address for 15 minutes, counted from the first one. The counts are in Redis, and in PostgreSQL when Redis does not answer. The two do not know each other, so somebody who guesses can get a second set of five tries when Redis fails. Each attempt is counted before the password is checked, so many guesses sent together do not slip through. The price: someone who knows an address can block it on purpose. A second limit, 50 failures from one network address, works only behind the load balancer. Without one, as in the demo and in `docker-compose.yml`, the caller can write any address into the header `X-Forwarded-For`, and only the limit for each email address is left.

**6. The job queue is in PostgreSQL ([pg-boss](https://github.com/timgit/pg-boss)), not in Redis.** The import and its job are saved in one transaction, so an import that was saved and never queued cannot exist. Each batch of rows and the position in the file are also saved together. A worker that dies continues where the last batch ended, and a job that runs twice stops when it sees that the position has moved. The price: the queue shares the capacity of the database. That would matter at thousands of jobs per second, and this application has a few per day. Redis holds only what can be lost, and a job cannot.

**7. An event says that something changed, and never what.** PostgreSQL sends a notification when a transaction commits, every API instance hears it, and passes it on through server-sent events. The browser then asks the normal route, which checks access as always. A marker hears nothing when the other marker submits first, because the event alone would tell them that the other mark is in. The price: one more request for each change.

**8. The statistics are a separate Python service.** SciPy has tested functions for the distributions, and the service gets ids and marks and never a name or an address of the database. The price: a second language, one more process, and a page that must work when the service is away.

**9. A signal must survive correction for asking many questions.** With 20 markers and two questions each, 5% of chance per question would raise an alarm in most analyses. The analysis therefore finds less with little data, and the page says so. The price: a mildly strict marker with 20 submissions usually stays unnoticed. The table below shows how often.

**10. One schema for the type, the check and the document.** The other way is to write the OpenAPI document by hand, or to describe each class again with decorators, and then two or three descriptions of the same thing drift apart. The answer is checked as well: when a query returns a password hash by mistake, the field is removed, and when a field is missing, the request fails with 500 and not with a wrong page. The price: each answer is walked through once more before it is sent, and the generated files (`openapi.json`, `apps/web/lib/api-schema.ts`) are in the repository and must be renewed after a change.

**11. The apps use a database user that owns nothing.** The history has a trigger that refuses changes, and the owner of a table can switch a trigger off. The migrations run as the owner. The API and the worker sign in as `second_marker_app`, whose rights are written next to each table: it may change the status of a submission and not its text, and it may add to the history and never change it. This has a limit: the time when a mark was submitted and the points of its lines stay unchanged because the code checks it, and not because the database refuses. The price: a new table or column also needs a line with its rights, and a forgotten one is found by a test and not by the compiler.

**12. Links for passwords are made by the worker.** Somebody who asks for a new password always gets the same answer at the same speed, because the API only puts a job into the queue. The worker looks the address up, makes the link, stores a hash of it, and sends the mail. A link works once and for one hour (an invitation for seven days), and a new password ends the other sessions. A sign-in or a change that has already checked the old password stops when the new one arrives first. The price: a person who mistypes the address is not told that no mail will come. In the demo, mails are text files in the folder `outbox`.

**13. The marking screen works on a copy, and merges.** Nobody waits for the server while typing. A save names the version it started from. When another window was faster, the browser compares each line in three states: the last one that both knew, the one here, and the one on the server. It asks only when both sides changed the same line. Work that was not sent stays in the browser under the id of the person, goes away with the next save, at sign-out, or after 12 hours. Redux Toolkit holds this state, because the autosave, the retry, undo and the other tabs all act on it, and because typing in one line then draws one line and not the whole rubric. The price: about 6 states that a simple form with a button does not have, and work without a connection that the owner of the computer could read until it is sent.

**14. Submitting is not shown as done before it is.** The fields close at once and open again when the request fails. But "Your mark is in" and the link to the next sheet wait for the answer, because a submitted mark is final, and nobody should leave the page with a wrong belief about it.

**15. A signed upload is a permission and not a check.** The browser sends a file straight to S3, with an address that the API signed for one key, one type, one exact size and ten minutes, so the API and the web app do not carry the bytes. The address proves that we allowed something, and nothing about what came. When the browser says that it is done, the server therefore looks at the object itself: its size, and its rows or its first bytes. Then it copies exactly the version that it checked to a place that no signed address can write to. The worker deletes what nobody finished. The price: three requests for one file, a copy, and a second storage that can be away while the database is not. The name of a file is not shown to a marker, but the file itself can still name its author, in the text or in the properties of a PDF.

**16. A cached analysis has no moment where it is wrong.** The analysis is the only slow read that is left, so it is the only cached one. The API first checks in the database whose assignment it is, and counts the submissions with both marks. A submitted mark never changes, so this count is part of the key: after a new pair of marks the key is another one, and nothing has to be deleted. Redis gets ids and numbers, and the names are added afterwards. Without Redis, or when it takes longer than 250 ms, the analysis is calculated each time, and the log says so once. The price: a second server that has to be watched, for a page that took 0.2 seconds before. With a few coordinators it would not be needed.

**17. Traces and logs name routes and ids, and no person.** One trace follows a request from the web app through the API, the database and the Python service, and a job continues the trace of the request that made it. The price of such data is that it goes to more people and more systems than the marks do. So a span has the pattern of a route and not its address, the text of a query and not its values, and the kind of an error and not its message. A log drops the part of a PostgreSQL error that quotes the row. The API makes its spans in one small file, instead of the automatic instrumentation, which records more than this by default. The price: a call that nobody wrapped is missing in the trace.

**18. One rubric line can open a review, and a final mark can change only with its history.** Two marks of 60 can disagree about every line. An assignment therefore has a second tolerance, a share of the maximum of a line, and half of it is the default for a new one. Assignments that existed before look at the total only, because their markers worked under that rule. A correction needs a reason and names the mark that it replaces, so a coordinator with an old page does not overwrite a newer one. The database refuses new points for a final mark in a transaction that did not write the history first. Its reason and its date are not guarded in this way. The price: more reviews. In the invented report of the demo the rule adds one that the total alone would have missed. Nobody has measured how many it adds with real marks.

## How good is the marker analysis?

![Marker analysis with one strict and one inconsistent marker, both invented](docs/analysis.png)

Two markers read the same work, so the difference between their marks does not depend on how good the work is. The analysis uses only that difference.

- **Who is compared:** a group of markers in which every part shares at least five submissions with the rest. With several groups, only the largest one is analysed.
- **Strict or lenient:** least squares on the differences, which is the intra-block analysis of an incomplete block design (Yates, 1940), with HC3 standard errors (MacKinnon and White, 1985), a t distribution with the degrees of freedom of Satterthwaite (1946), and the correction of Holm (1979). A leaning below 2% of the maximum is never a signal.
- **Inconsistent:** the squared leftovers are divided over the two markers, as Grubbs (1948) did for measuring instruments, and compared with 1,999 random shuffles, where the largest value of each shuffle counts (Westfall and Young, 1993).
- **Agreement:** the intraclass correlation ICC(1) of Shrout and Fleiss (1979).

`evaluate.py` invents assignments where the truth is known, 1,000 for each row, with 8 markers, marks out of 100, and a usual scatter of 4 points. "Found" means that the planted marker gets the right signal. The last column counts analyses where somebody else gets one.

| Submissions for each marker | False alarm, nobody is different | Strict by 3 found | Strict by 5 found | Strict by 8 found | Scatter 8 instead of 4 found | Scatter 12 instead of 4 found |
|---|---|---|---|---|---|---|
| 6 | not enough data | not enough data | not enough data | not enough data | not enough data | not enough data |
| 10 | 0.9% | 1.7% | 12.2% | 49.7% | not enough data | not enough data |
| 15 | 1.6% | 7.1% | 34.4% | 87.5% | not enough data | not enough data |
| 20 | 3.8% | 12.0% | 56.9% | 98.1% | 32.3% | 85.2% |
| 30 | 3.6% | 29.7% | 89.2% | 100% | 54.4% | 97.3% |
| 50 | 3.5% | 64.9% | 99.5% | 100% | 85.4% | 100% |
| 100 | 1.1% | 94.1% | 100% | 100% | 98.2% | 100% |

- With one strict or inconsistent marker, an innocent one was blamed in at most 3.8% of the analyses.
- When half of the markers get work that is 4.2 points better on average, comparing plain averages blames somebody in 69.6% of the assignments with 100 submissions for each marker. This analysis does so in 1.4%.

The table above is for 8 markers in one well-mixed group and one look at the end. The aim is at most 5% false alarms. The other cases with nobody different, again 1,000 assignments for each number, so 5% can come out between about 3.6% and 6.4% by chance:

| Case | Analyses with a false alarm |
|---|---|
| 3 markers, with 10 / 20 / 30 submissions each | 1.0% / 2.4% / 2.1% |
| 20 markers | 0.7% / 4.9% / 4.4% |
| 40 markers | 0.7% / 5.6% / 4.2% |
| 60 markers | 1.0% / 4.6% / 4.3% |
| Two groups of 4 markers with 1 / 2 / 3 / 4 / 5 / 10 submissions between them | 4.1% / 3.4% / 4.3% / 3.6% / 3.4% / 3.0% |
| Four pairs in a ring with 1 / 2 / 3 / 4 / 5 / 10 submissions from one pair to the next | 0% / 0% (the pairs are not compared) / 3.4% / 4.0% / 4.0% / 4.7% |
| 8 markers, 50 submissions each, **looked at after every 10 finished submissions** | **18.2%** at some moment, 3.5% at the end |

- **Look once, when marking is finished.** The page updates itself, so it is easy to look often, and with many looks almost one assignment in five shows a false signal at some moment. The page says "Preliminary" until every submission has both marks.
- The interval beside each leaning is made to hold the true value in 95% of the cases. It did so in 96% to 97% with 8 markers, and only in 91.2% with 5 markers who lean by -6, -3, 0, 3 and 6 points, because it treats the middle marker as known.
- An earlier version was tested with 8 markers only. A review found false alarms in 9.6% of the analyses with 60 markers and 10 submissions each, and in up to 16.7% when groups of markers shared one or two submissions. The present thresholds fix this, and they find less with little data: a marker who is 5 points too strict, with 10 submissions, is now found in 12.2% of the cases instead of 21.9%.
- The invented marks follow the assumptions of the method: every marker leans by the same amount on every submission, and the errors have a normal distribution. Real markers may not. These numbers are therefore the best case, and nobody has compared the signals with a human judgement of real marking.

Run it again with `uv run --directory apps/analysis python evaluate.py`. It takes about 30 minutes.

## Speed with 5,000 submissions

One assignment with 5,000 invented submissions, 20 markers and about 2 KB of text each. Median of 30 requests, one after the other, after 5 that do not count (5 runs for an allocation or an import), on the same computer as the server: AMD Ryzen 7 6800H, 16 GB, Windows 11, Node.js 26. Each version was measured twice, and the table shows both runs. "First" and "second" are the versions before and after the work on speed. "Now" is the present one, without Redis.

| Request | First | Second | Now |
|---|---|---|---|
| Dashboard, whole page | 518 / 505 ms, 10.4 MB | 21 / 21 ms, 171 KB | 28 / 26 ms, 179 KB |
| Dashboard, API only | 79 / 85 ms, 2 MB | 9 / 9 ms, 19 KB | 15 / 13 ms, 20 KB |
| Final marks as CSV | 67 / 74 ms | 17 / 17 ms | 19 / 20 ms |
| One marking sheet | 14 / 15 ms | 2 / 2 ms | 4 / 4 ms |
| Queue of a marker, whole page | 36 / 36 ms | 34 / 34 ms | 41 / 38 ms |
| Plan an allocation of 5,000 submissions to 20 markers | new | 73 / 76 ms | 84 / 71 ms |
| Store it | new | 435 / 443 ms | 493 / 462 ms |
| Marker analysis, whole page | new | 211 / 211 ms | 251 / 228 ms |
| The same page with Redis | | | **18 / 14 ms** |
| Import of 5,000 rows, 10 MB, from the first byte until it is finished | new | 0.98 / 1.01 s | 0.98 / 1.02 s |

And at the limits of the application:

| Request | Two runs |
|---|---|
| Plan 20,000 submissions for 60 markers, median of 5 | 0.64 / 0.58 s |
| Store it | 2.5 / 2.4 s |
| The longest that any other request waited meanwhile | 82 / 106 ms |
| Analyse 19,980 submissions of 60 markers, service only | 1.5 to 1.7 s, 253 MB of memory at the peak |

- **The dashboard** sent every submission to the browser. Now the database counts, and the page gets 50 rows.
- **Totals** were added up from the rubric lines for each request. A submitted mark cannot change, so its total is now stored when it is submitted.
- **The marking sheet** loaded the whole queue of the marker to find the next submission. It has its own query now.
- **Batches of 500 rows** came from a measurement. The work of the worker alone takes 5.6 s with one row in each transaction, 0.62 s with 50, 0.47 s with 500, and 0.60 s with 2,500.
- **The plan** once blocked the API for 16 seconds at the limits, because each step compared every pair of markers. An earlier version of this table also said 37 ms, and that was for about 300 submissions. Now each step reads the list of markers twice, and between two tries the API answers other requests.
- **The analysis** once kept all 1,999 shuffles in memory together, 872 MB in the largest case. Now it makes one after the other.
- **The present version is a little slower,** by 2 to 7 ms for most requests. Since the second version, every answer is checked against its schema, and every request is measured and gets a content security policy. The computer was also busy with other programs during this measurement, so not all of the difference has to come from the code. How much each of these adds was not measured.
- **Only the analysis has a cache.** It was the one page that took 0.2 seconds. With Redis its data comes in 4 to 6 ms. The first request after a new pair of marks still takes the full time.

This is one user on one computer. Many users at once were not measured, and a few small corrections came after the last measurement. `npm run measure` runs it again.

## Watching it

Everything here is off until a setting turns it on.

- **Traces.** Set `OTEL_EXPORTER_OTLP_ENDPOINT` for all four processes to the address of a collector that accepts OTLP over HTTP. The services are called `second-marker-web`, `-api`, `-worker` and `-analysis`.
- **Metrics.** Set `METRICS_PORT` for the API and for the worker, and Prometheus can read `/metrics` there: the time of each request by route and status, the time and the outcome of each job, where an analysis came from (Redis, or calculated), and the usual numbers of Node.js. The port is a separate one and listens on this computer only, so the web app can never pass it on. In the demo they are http://localhost:3104/metrics and http://localhost:3105/metrics.
- **Logs.** `LOG_FORMAT=json` writes one object in each line, with the id of its trace. The images set it.

The end-to-end tests collect the traces and look inside. They were never looked at in Jaeger, Grafana or another real tool.

## Tests

```bash
npm test               # rules, and the API against a real PostgreSQL server
npm run test:analysis  # the statistics, on invented data over 100 seeds
npm run test:e2e       # everything in Chromium, after "npx playwright install chromium" once
npm run lint && npm run typecheck
```

On 25 December 2026, all of these passed on Windows 11, with Redis and with none skipped: 220 tests of the API, 31 of the web app, 31 of the statistics, 18 in the browser, and 12 of the Terraform code.

- The rules are tested alone: tolerance, average, final mark, visibility and every status change.
- The API tests start real PostgreSQL binaries through [embedded-postgres](https://github.com/leinelissen/embedded-postgres). They cover every route without a session and with the wrong role, access to other people's assignments and submissions, and a direct request for the other mark while it is still hidden.
- Two marks are submitted at the same moment 25 times. A second test holds the row until both requests are waiting, then lets them go.
- A worker process is killed in the middle of a batch, and another one finishes the import. The same job runs three times at once. In both cases every row is there exactly once.
- The allocation is checked on 768 generated cases: two different markers, at most one submission of difference in workload, pairs as even as possible, and no group of markers that is cut off from the others.
- The live tests start two API servers on one database. They check that a change on one reaches a browser on the other, that a database connection that is dropped, goes silent, or is cut while it starts recovers with one listener, and that the second marker hears nothing while the first one saves and submits.
- The OpenAPI document in the repository is compared with the one that the code makes now, every route must describe its answer, and a field that the document does not name must not leave the API.
- A migration test puts marks into the first version of the schema, and checks that the second one gives them the right totals. Another one brings accounts, marks, a final mark and unfinished imports through the later migrations.
- The API tests run as the database user of the API. One of them tries 16 things that this user must not do, such as changing the history or switching the trigger off.
- A link for a password is used three times at the same moment, after its time, and after a newer mail. The answer to an unknown address is compared with the answer to a known one.
- The file tests run against moto, an imitation of S3. They cover a web page that calls itself a PDF, another size, an upload that never came, bytes that are replaced during and after the check, two requests with one upload, the uploads of other people, and the cleaning up. moto does not check signatures, expiry, the signed size, or the condition of a copy, so **S3 itself refusing one of these was never tested**. The tests check only that the request contains them.
- The tests with Redis use a real server and two API servers: one limit for both, twelve tries at once, a server that hangs, nonsense in the cache, a new mark right after a cached answer, and another coordinator who asks for the same analysis. They need `TEST_REDIS_URL`. Without it they are listed as skipped, with a line that says so. Two more tests, with a Redis that is not there or never answers, always run.
- The telemetry tests send known names, comments and addresses through the API, and then search the traces, the metrics and the logs for them. In the browser tests, one trace has the web app, the API and the Python service in it, and another one goes on in the worker.
- A password is reset in the middle of a sign-in and of a password change, and both must stop.
- Every route in the OpenAPI document must be in the list of routes that are tried without a session and with the wrong role.
- A final mark is corrected twice at the same moment, from an old page, by another coordinator, and directly in the database without an entry in the history.
- A request that names another site is refused, for every kind of change and for signing in.
- The marking workspace has component tests with Testing Library against a small server that follows the same rule about versions: autosave, undo over several fields, a lost connection, a closed page, two tabs that change the same line and different lines, a line that another tab empties while the submit is confirmed, a submit that never arrives, and what is left in the browser after signing out.
- Playwright imports a file, plans and assigns, and watches the queue of a marker change on a page that nobody touches. It also follows one submission from a new assignment to the CSV file, marks with the keyboard only, adds a picture to a submission and opens it as the marker, and checks the main screens at 390 and 1366 px for sideways scrolling, with the axe accessibility rules, and for anything that the content security policy refused. Another test puts a script into a page and sees it blocked.

Each important protection was taken out once to see whether a test notices: 37 in the API, such as the lock between two workers, the position of an import, the hidden marks in the request to the analysis, and the moment when a marker gets an event, and 23 in the statistics. Five tests were too weak at first and were made stronger, and that is how a real error with thousands of submissions was found. Now all 60 are noticed. The lock between two markers and the visibility rule of the first version were tested in the same way. For the files, Redis, the traces, the reviews for one line and the corrections, 22 more were taken out, such as the count in the key of the cache or the trigger that guards a final mark. Three tests were too weak and were made stronger, and now these 22 are noticed as well.

## AWS

`infra/` describes a small setup: a load balancer with HTTPS, one ECS Fargate task with the four containers, a private RDS database, a private S3 bucket for the files, one small ElastiCache node (Valkey, which speaks the protocol of Redis), and four alarms that send a mail.

- Only the web app has a port on the network. The database and the cache accept connections from the app only.
- The API and the worker get the password of the database user that owns nothing. Only a separate task for the migrations gets the owner's.
- The code in the containers may read, write and delete files in this one bucket, and nothing else in AWS. A browser may send files only from the address of the app.
- The passwords go to Secrets Manager and RDS without being written to the Terraform state.
- An alarm goes off when the API or the worker logs an error, such as a mail or an import that was given up, when no task is healthy, when the disk of the database is almost full, and when its processor is busy for 15 minutes.
- Traces and metrics are not collected there. The settings exist, but no collector is described.

To check it without an account:

```bash
cd infra
terraform fmt -check -recursive
terraform init -backend=false
terraform validate
terraform test      # mocked providers, nothing is created
```

`terraform test` passes with Terraform 1.17.3. With 1.11.3 it stops with "Provider produced invalid plan", because the mocks of that version return a value for write-only arguments.

`bash infra/emulator.sh` goes one step further and applies a copy of the code to moto, an imitation of AWS that runs on this computer. It needs uv, and no account: the credentials are invented. It applies, and then asks for a second plan. The run created all 60 resources. This shows that the resources fit together and that the provider accepts them. It does not show that AWS does: moto checks few limits and no permissions, starts no container, no database and no cache, and forgets some settings. The second plan therefore still wants to change 4 of the 60: the cache, whose node moto does not make, so the script adds one without all settings, then the task definition and the service that have its address, and the tags of the bucket.

To deploy it, you would:

1. Create an S3 bucket for the state, with versioning on. Copy `state.example.tfbackend` to `state.tfbackend`, fill it in, and run `terraform init -backend-config=state.tfbackend`. The state is locked with a file in the bucket.
2. Request an ACM certificate, then run `terraform apply` with `domain`, `alarm_email`, `certificate_arn`, `image_tag` and `desired_count=0`. This creates everything, and starts no task, because there is no image yet. A task without an image would fail until the circuit breaker stops the deployment. Open the link in the mail that confirms the alarms.
3. Store the address of a mail server, such as `smtps://user:password@mail.example.com`, in the secret `second-marker/smtp-url`. Terraform does not know it, and a task does not start without it.
4. Build the three images, and push them with that tag to the repositories in the output.
5. Create the tables. The names of the subnets and the security group are in the output `migration_network`:

   ```bash
   aws ecs run-task --cluster second-marker --task-definition second-marker-migrate --launch-type FARGATE \
     --network-configuration 'awsvpcConfiguration={subnets=[SUBNET],securityGroups=[GROUP],assignPublicIp=ENABLED}'
   ```

   Wait until the task has stopped with exit code 0.
6. Add the first coordinator: run the same task with `--overrides '{"containerOverrides":[{"name":"migrate","command":["node","dist/create-user.js","coordinator","<email>","<name>"]}]}'`. The password is in the log, so sign in with it, change it on your account page, and delete that log stream. This person can then invite the others.
7. Run `terraform apply` again with `desired_count=1`. Point the DNS name of the certificate at the load balancer. `desired_count` has no default, so a later apply cannot stop the app by accident.

For every later release, the tables come first:

1. Push the images with a new tag.
2. Run `terraform apply -target=aws_ecs_task_definition.migrate` with the new `image_tag`. This changes only the task for the migrations and what it needs. A full apply would also start the new app, before its tables exist.
3. Run that task as in step 5 above, and wait for exit code 0.
4. Run the full `terraform apply` with the same tag.

The old version keeps running until step 4 is done, with the new tables. So a migration may only take away what the old version does not use any more. To drop a table or a column, make two releases: first the code that stops using it, then the migration that drops it. Migration `0005` drops one together with the code that used it, which was possible only because nothing was deployed.

What costs money every month, also without visitors: the load balancer, the Fargate task, the RDS instance with its storage, the cache node, and the public IPv4 addresses. The files, the secrets, the alarms and the logs are small. There is no NAT gateway, because the tasks sit in public subnets behind a security group that accepts only the load balancer.

## Not run yet

- The three Docker images and `docker-compose.yml` were built and started only in the workflow on GitHub, where they pass, and never on the computer where this was written. There, `docker-compose.yml` starts, gets the invented data and answers its health check, and nobody clicks through it. The workflow publishes the images to the GitHub container registry only when someone starts it by hand on `main`, and that was never done.
- The Terraform code was applied to moto only, and never planned or applied against a real AWS account. No file was ever stored in real S3.
- No alarm, trace or metric was ever looked at in a real monitoring tool.
- The end-to-end tests pass on Windows and, in the workflow, on Linux. On Windows, Playwright ends the demo by force, so each run leaves a folder `second-marker-db-...` in the temporary folder. Ctrl+C on `npm run demo` leaves nothing.
- It was tested in Chromium only, and not with a screen reader or on a real phone.

## Missing

- Comments are saved, but only points have a history.
- Autosave writes an entry into the history each time points change, so the history of a sheet that was marked slowly is long.
- Markers cannot be changed after they are assigned. The two tolerances of an assignment cannot be changed either.
- A submission has one file at most, and nobody scans it for viruses. An import cannot be cancelled, and it takes only CSV files.
- A plan gives everyone who is chosen the same amount of work. There is no way to say that one person should get less work, or must not mark a certain student.
- The analysis looks at totals, not at single rubric lines, and at one assignment at a time.
- An invitation cannot be taken back. Its link ends after seven days.
- An account cannot be switched off or given another role, and there is no second factor. A new password is not compared with lists of leaked ones.
