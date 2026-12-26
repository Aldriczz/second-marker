# Design

This was written before the code, and corrected where the work showed something else. The README describes the result. This file is about how data moves, what can go wrong, and what was left out on purpose.

## The parts

```
Browser ── Next.js ── API (one or more) ──┬── PostgreSQL ──── worker (one or more)
                                          │   data, job queue,
                                          │   notifications
                                          └── analysis service (Python, ids and marks only)
```

There is one kind of process for slow work (the worker) and one for statistics (the analysis service). Files go to S3 (part 8), and Redis keeps what can be lost (part 9).

## 1. Import

1. The browser sends the file to S3 (part 8) and says when it is there. The API reads it once as a stream. It stops at 20,000 rows (empty ones count, because reading them costs time too), checks that the text is UTF-8 and that the columns `reference` and `work` exist, and counts the rows. A file has at most 20 MB.
2. When the file is right, one transaction stores the import **and** adds the job to the queue. The queue is in the same database, so there is no moment where one of the two exists without the other.
3. A worker takes the job and reads the file as a stream. For every 500 rows, one transaction adds the good rows, stores the rejected ones with a reason, and moves `processed_rows` forward.
4. The last transaction marks the import as finished and the file as unused. The worker deletes it later.

| What goes wrong | What happens |
|---|---|
| The browser goes away during the upload | There is no import yet, only a row in `stored_file`. The worker removes it and the object after 15 minutes |
| The worker dies in the middle of a batch | PostgreSQL rolls the batch back. The heartbeat of the job stops, the queue gives the job to a worker again, and it continues after `processed_rows` |
| Two workers have the same job | Both lock the import row before each batch. The second one finds that `processed_rows` has moved, and stops |
| A text with a comma has no quotes, so its row has too many values | The row is rejected with that reason. In the first version, the text was cut at the comma without a message |
| The file mixes the line endings of Windows and Unix | Both end a row. In the first version, the parser learned one ending from the first line, and other rows disappeared |
| The same file is uploaded twice | The unique rule on assignment and reference refuses every row. They are listed as "already in this assignment" |
| The job is lost, or used up its retries | Every 30 seconds the worker sends a job for each unfinished import. The queue allows one job for each import, so this never adds a second one |
| The file itself stops the worker each time | After five starts without progress the import is marked as failed |

## 2. Allocation

For each submission, take a marker with the least work, and give them the partner with the least work. When several have the same amount, take the one they have met least often, and then let chance decide. The plan is made 20 times, and between two tries the server answers other requests. The one with the most even pairs is kept, and one that leaves a group of markers cut off from the others is used only when nothing else exists.

The first rule alone keeps the workload within one submission: the number of submissions for each marker is always either `n` or `n + 1` after each step. Before anything is stored, the coordinator sees the plan. The plan depends only on the markers, the present state and a seed, so it can be made again when the coordinator confirms. The browser sends back a hash of the plan that was shown. If the new plan has another hash, because somebody added or assigned a submission since then, nothing is stored.

## 3. Live updates

PostgreSQL sends a notification when a transaction commits. Every API instance listens, and passes it to the browsers that may have it, through server-sent events.

An event never carries data. It says "assignment X has changed", and the browser then asks the normal route, which checks access as always. So there is one place that decides who may see a mark, and it is not the event.

Silence can also be information. A marker is told nothing when the other marker saves or submits first, because "something changed on this submission" would mean that the other mark is in. Markers get an event in two cases only: new work for them, or both marks are in.

| What goes wrong | What happens |
|---|---|
| The browser loses the connection | It connects again by itself. The first message is always "refresh", so nothing has to be remembered on the server |
| The API loses its database connection | It ends every stream, and refuses new ones until it hears the database again. The pages say "Not live", connect again, and start with a refresh |
| The connection to the database goes silent and stays open | Every 10 seconds the API asks the listening connection a question. No answer in 5 seconds counts as lost |
| Somebody signs out, or the session ends | The stream checks the session every 15 seconds and closes |

## 4. Marker analysis

Two markers read the same work, so the difference between their marks does not depend on how good the work is. That difference is all the analysis uses.

- **Strict or lenient:** least squares on the differences. It is the intra-block analysis of an incomplete block design with two units in each block (Yates). The threshold depends on how many submissions a result really rests on, not on how many there are.
- **Who can be compared:** two groups of markers need at least five submissions between them. With fewer, the comparison hangs on those few marks, so only the larger group is analysed.
- **Inconsistent:** what is left after the leaning is removed. The spread of the leftovers of each marker is compared with what chance gives when the leftovers are shuffled.
- **Agreement:** the intraclass correlation ICC(1) of Shrout and Fleiss.

The service answers with numbers and "check" or "no signal" or "not enough data". It never gets a name. Marks that are still hidden are not sent to it.

The page refreshes itself, so a coordinator sees many results before the last one. Each look is another chance of a false signal. The page therefore calls the result preliminary until every submission has both marks, and asks to decide on the last one. Hiding the result until then was the other choice. It would also hide a strict marker while there is still time to talk.

The service takes 20,000 submissions. Several imports can add up to more, and the page then says that this is the reason.

## 5. Performance

Measure first, with 5,000 submissions. The numbers and the changes are in the README.

## Decided against

**Redis with BullMQ for the jobs.** This was the first plan. On Windows, without Docker, there were three ways to get a server. Garnet from Microsoft is open source and was tried: BullMQ stops with `Unknown Redis command called from script`, because Garnet 2.2 has no streams (`XADD`). Memurai would probably work, but its licence for developers allows data collection and automatic updates and forbids publishing benchmarks, and everyone who runs the demo would have to accept it. The Redis builds for Windows on GitHub do not come from Redis. The queue is therefore [pg-boss](https://github.com/timgit/pg-boss) in PostgreSQL. It also solves a problem that Redis would have added: a row in one database and a job in another cannot be saved together. The price is that the queue uses the capacity of the database, which would matter at thousands of jobs per second. This application has a few per day.

**Uploaded files in PostgreSQL.** The first version of the import did this, because an import was the only file, it lived for seconds, and it needed no other service. A file that belongs to a submission stays, and then every backup of the database carries it and every download goes through the API. So the files moved to S3, the imports with them, and there is one way for a file and not two. The demo runs an imitation of S3 for it.

**WebSocket.** The browser only listens. Server-sent events are plain HTTP and connect again by themselves.

**Sending the marks in the event.** It would save one request and create a second place that must know the visibility rule.

**The final mark as the measure of a marker.** The old dashboard showed how far each marker is from the final marks. When two marks are averaged, both are equally far from the average, so a strict marker makes the partner look lenient by the same amount. That chart is gone.

**A Rasch model (many-facet).** It is the usual tool for judging markers in language tests, and models the steps of a rating scale. Marks out of 100 are close to continuous, and one difference per submission can be explained without it.

**A cache for every page.** After the work on speed, each page except the analysis answers in about 40 ms or less. Part 9 is about that one.

# Later parts

Written before the code of each part, and corrected afterwards.

## 6. Accounts

**The database user.** The migrations run as the owner of the tables. The API and the worker sign in as `second_marker_app`, which owns nothing. Each migration says what this user may do with its tables, column by column where that matters: it may change the status of a submission and not its text, and it may add to the history and not change it. A trigger already refuses such a change, but the owner of a table can switch a trigger off, and this user cannot.

**Invitation and reset** use the same kind of link. A coordinator invites a person, or somebody asks for a new password. In both cases the API only stores a job. The worker makes a random token, stores its hash, and sends a mail with the link.

| What can go wrong | What happens |
|---|---|
| Somebody tries addresses to learn who has an account | The answer is the same for every address, and it takes the same time, because the API does not look the address up. The worker does, and sends nothing to an unknown one |
| A link is used twice, also at the same moment | Using it deletes the row of the token. Only one request can delete a row |
| An old mail is found later | A reset link works for one hour, an invitation for seven days. A new mail makes the older link useless |
| The link ends up in the log of a server | The token is behind the `#`, and a browser does not send that part |
| The mail names an address that the attacker chose in the `Host` header | The address in a mail comes from the settings and never from the request |
| Somebody fills a mailbox with reset mails | One mail for each address in five minutes, and a limit for each network address |
| A stolen session survives the new password | A new password ends all sessions of the account. A change by the signed-in person keeps only the present one |
| A sign-in or a password change has checked the old password, and a reset is stored before it ends | Both name the hash that they checked and lock the row of the person. The sign-in gets no session, and the change is refused, so the newest password stays |
| Somebody who has not accepted the invitation asks for a new password | They get the invitation again, with its seven days, and not a link of one hour that would replace it |
| Somebody at an open computer changes the password | The present password is needed, and wrong ones count like a failed sign-in |
| The database is copied | It has hashes of the tokens and no token |
| The mail cannot be sent | The job is tried again, five times. A retry makes a new token, because the old one was never stored in plain text. After the last try, one line goes to the log, with the kind of the error and without the address |

**Content Security Policy.** Every page gets its own random number (nonce), and the browser runs only scripts that carry it. The app shows text written by students and markers. React escapes it, and the policy is the second wall. It allows `style` attributes, because the pictures are drawn with them.

## 7. The marking workspace

The marker works on a copy in the browser. The page never waits for the server while somebody types.

```
typing ──> entries ──(1.5 s without a key)──> save the changed lines ──> saved
              │                                      │
              ├──> undo and redo                     ├── no connection: try again, and when the browser is online
              └──> copy in this browser              └── 409, somebody saved before: read, merge, save again
```

The mark has a version. A save names the version it started from, and the server refuses it when that is not the present one. The browser then compares three states of each line: the last one that both knew, its own, and the one of the server. If only one side changed a line, that side wins. If both did, the marker is asked, and nothing is saved on that line until then.

| What can go wrong | What happens |
|---|---|
| Two tabs with the same submission | They tell each other about a save, and take it over. If a message is missed, the version finds it |
| The connection is lost | The work stays on the page and as a copy in this browser. It is sent when the connection is back |
| The page is closed or crashes before that | The copy is there when the same person opens the submission again, and goes through the same merge |
| The person signs out on a shared computer | The copy is deleted, also in the other tabs. When something was not sent yet, the page asks first |
| The session ends by itself, and another person signs in | Copies of other people are deleted at the sign-in, and all copies are deleted after 12 hours |
| The save arrives, and the answer does not | The next save gets a 409. The state of the server is equal to what was sent, so the merge finds nothing to ask |
| An answer comes late, after more typing | It changes only what is known as saved, and never what is on the page |
| Another tab changes a line while the marker confirms the submit | The submit waits for its turn and then compares the page with what was confirmed. When a line is different, empty or in question, nothing is sent and the marker is asked to read it again |
| A submitted mark is changed from an old tab | The server refuses it as before, and the tab shows the submitted state |
| The other marker learns something | The version belongs to one mark, only its marker reads it, and an event about a draft still goes to the coordinator only |

A line with points that are not possible is not sent. The other lines are.

Two limits are left. When a session ends by itself and nobody signs in again, the copy stays in that browser until somebody does, or until the page is opened again after 12 hours. And two people who use one browser at the same time are separated only by the id in the name of the copy. A shared computer needs its own accounts for that.

## 8. Files in S3

The browser sends a file straight to the storage, with an address that the API signed for one key, one type, one exact size and ten minutes. The web app no longer carries the bytes, and the API only reads a CSV file once to check it.

A signed address proves that we allowed an upload. It does not prove what came. Everything is therefore checked again when the browser says that it is done: that the object exists, its size, and its content (the rows of a CSV file, or the first bytes of a PDF or a picture). Only then does the application use it.

```
ask for an address ──> row in stored_file: uploading
PUT to S3          ──> object uploads/<id>
"it is there"      ──> size, content ──> copy to files/<id> ──> row: used
replaced, imported ──> row: unused ──> the worker deletes object and row
```

| What can go wrong | What happens |
|---|---|
| The browser never says that it is done | The worker deletes uploads older than 15 minutes, first the object and then the row. A lifecycle rule of the bucket deletes what is left after a day |
| The content is replaced after the check, while the address still works | A signed address writes only to `uploads/`. The checked file is copied to `files/`, and nobody outside gets an address to write there |
| The content is replaced between the check and the copy | The copy names the ETag that was checked. S3 refuses it when the object has another one |
| Two requests finish the same upload | One changes the state of the row from `uploading` to `used`. The other finds nothing to change |
| The file has the name of a PDF and is a web page | The first bytes decide. When it is read, the type comes from our check and not from the uploader |
| Somebody guesses the address of a file | Keys are random, the bucket is private, and reading needs an address that is signed for one minute after the usual check of access |
| The name of a file gives the student away | A marker gets the reference as the name. The file itself can still say who wrote it, in its text or in its properties. Nothing here removes that |
| The storage is away | The upload fails with a message. Marking goes on |

A file can be added until markers are assigned. Later the two markers would have judged different work.

## 9. Redis

Redis holds nothing that cannot be lost. The application starts without it, and works when it goes away.

**The analysis** is the only slow read that is left (0.2 seconds with 5,000 submissions). The API first checks in the database that the assignment belongs to the person, as always, and counts the submissions with both marks. A submitted mark never changes and a submission is never removed, so this count and the assignment identify the data. They are the key. A new pair of marks gives a new key, so there is nothing to delete and no moment with an old answer. Old keys end after a day. The value has ids and numbers and no names.

**The login limits** move to Redis when it is there, so that somebody who tries passwords does not write into the database with each try.

| What can go wrong | What happens |
|---|---|
| Redis is not there at the start, or stops | The analysis is calculated each time, and the limits are counted in PostgreSQL. The log says it once |
| Redis hangs and does not answer | Each command has a time limit of 250 ms, and then counts as failed |
| Somebody uses the change from Redis to PostgreSQL to get more tries | They can get one more set of five. Both counts are kept short |
| Two requests miss at the same moment | Both calculate and store the same answer |
| Redis is emptied | The analysis is calculated again. The login limits start from zero, once |
| The calculation changes in a new version | The key has the version of the calculation in it |

## 10. Traces, metrics and logs

A trace answers "where did the time of this request go". A metric answers "how often, and how slow in general". A log says what happened once. All three leave the application and are read by people who may not read marks.

```
Next.js page ──traceparent──> API ──> query, storage, analysis service (same header)
                               └──> job {importId, trace} ──> worker: "job import"
```

| What can go wrong | What happens |
|---|---|
| A name, a mark or a comment ends up in a trace | Spans get their attributes one by one: the pattern of the route, the status, the text of a query with `$1` in it, the kind of an error. Nothing is copied from a request |
| The address of a page has a search text in it | The web app removes everything after the `?` before a span is sent |
| PostgreSQL quotes a row in an error, such as a mail address that exists already | The logger drops the fields `detail` and `where` |
| Every value of a label makes a new series in Prometheus | The route is a pattern, and a request without one is counted together with the others. No label has an id |
| `/metrics` can be reached from outside | It has its own port, on this computer only. The web app passes on only `/api` |
| The collector is away | Spans are thrown away after a few tries. No request waits for it |
| Somebody sends a `traceparent` of their own | Their request appears in a trace with that id. It gives no access to anything |
| The process ends | The last spans are sent first |

## 11. Reviews for one line, and corrections

A line is far apart when the two marks differ by more than the line tolerance, in percent of the maximum of the line. A review opens when the total is above the tolerance, or when at least one line is far apart. The comparison multiplies instead of dividing (`difference * 100 > percent * maximum`), so 7% of 50 is exactly 3.5 points and not a little more.

A correction goes from `final` to `final`. It locks the row of the submission like every other step.

| What can go wrong | What happens |
|---|---|
| Two coordinators' windows correct the same mark | Each names the mark that it replaces. The second one gets a 409 and the present mark |
| The mark changes and the history does not | A trigger looks for an entry of the same transaction with the same old and new points, and refuses the change without one |
| A marker does not notice the change | Both markers get an event, and the correction with its reason is on the page of the comparison |
| An old assignment suddenly opens reviews | Its line tolerance is empty, which means that only the total counts |

## 12. How it looks, and why

**Design read.** The app is a tool for two kinds of people. A coordinator comes with one question: which marks are too far apart, and by how much? A marker comes to read and to give points, sheet after sheet. The interface answers the question before anything else, at a size that can be read from the other side of a room, and then becomes quiet for the work.

In numbers from 1 (calm) to 3 (bold): energy 3 at the top of a page and 1 in the work below it, rhythm 3, because each page has the shape of its own task, and movement 2.

**Two inks**

| Choice | Reason |
|---|---|
| A mark is a bar of ink, and the second bar is printed over the first | Two inks on each other become black. So black is what both people gave, and a colour that is left is what only one of them gave. The gap is not a line between two points. It is the only thing with a colour |
| The left edge of the window is 0 and the right edge is the full mark | The gap gets all the room that a screen has, and a width always means points |
| The same drawing in a list, for each rubric line, on the sign-in page and while a page loads | Somebody who has understood it once can read it everywhere. Two totals of 58 show a full black bar, and the lines below show where one ink sticks out |
| The words "Both gave 69.5" and "Only one gave 17" stand on the drawing | Nobody has to look for a key |
| The first ink is red and lies higher, the second is blue, lies lower and has diagonal lines | People who do not see the difference between red and blue still have the place and the lines. Black, red and blue also stay apart with every common kind of colour blindness, which red and green would not |
| A cut where the tolerance ends | The part after it is what makes a review. When the final mark is set, a white line shows it, and the cut is gone. The line follows the number while the coordinator types |

**Colour and form**

| Choice | Reason |
|---|---|
| A whole field of yellow at the top when something waits for the reader | An open decision, sheets that are left, a signal to check, a page that failed. When nothing waits, the same field is a calm grey, so the state is clear before the first word is read. Below the field, yellow marks one thing: a line or a status that needs a look |
| Black areas for the bar at the top and for the place where a mark is finished | The total of a marker and the final mark of a coordinator are the two steps that cannot be taken back without a trace |
| Square corners, heavy lines, no shadows and no boxes around groups | A line and white space are enough to hold a group together. A box is only used for something that can be pressed or filled in |

**Each page has its own shape**

| Page | Shape, and the reason |
|---|---|
| Open decisions | The gap as a large number, then the drawing. The furthest apart comes first, all on the same scale |
| Comparison | The gap in the largest size, then the drawing from edge to edge. For each rubric line the first marker writes above the ink and the second below it. The decision stays at the bottom of the window |
| Marking | The work on one side and the points on the other. The line in use is yellow. The points are written large, because the number is the work |
| Queue of a marker | Sheets side by side, a pile to work through. One box for each rubric line shows what is done |
| Import | The file as one black tape. A rejected row is a hole, so a block of bad rows looks different from a few scattered ones |
| Allocation | One bar for each person, with the work that the plan adds, and a table of who would share work with whom |
| Marker analysis | One drawing for all markers. The zero and the grey band run from the first to the last, in alphabetical order, because it is not a ranking |

**Type and space**

| Choice | Reason |
|---|---|
| Atkinson Hyperlegible Next, one family | It was drawn to keep similar characters apart, such as 1 and l, or 0 and O. Its heaviest weight carries the large sentences, and its figures of equal width stand below each other in a column |
| Text of 16 pixels, and 18 with more space between the lines for the work of a student | The first size is for fields and lists, the second for reading |
| One sentence in the largest size on each page | It is what the reader came for: how many need a decision, how many sheets are left, how far two marks are apart |
| On a phone, a row of a table becomes a small slip with its own labels | The final mark must not hide behind a scroll to the side |

**Movement and states**

| Choice | Reason |
|---|---|
| When a comparison opens, one ink runs to its mark, then the other | It shows how the drawing is made, and leaves the gap. It does not run again when the page updates itself |
| The tape of a running import, the bars of a new plan, and two inks that look for each other while a page loads | They show that something is happening or has changed. The last one stops after a few seconds |
| Nothing moves when the system asks for less movement | The same things are in the text |
| Every state has words | An empty page says what will appear there and how. An error says what is safe and what to do. No state is shown by colour alone |

What can be pressed is at least 44 pixels high, except links inside a sentence. Text has a contrast of at least 4.5 to 1 (3 to 1 for the large marks), and the borders of fields at least 3 to 1.
