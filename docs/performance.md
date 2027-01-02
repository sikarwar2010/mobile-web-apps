# Performance

Measured on 1 January 2027 with synthetic data. **The targets below are not yet proven on the production server.** Nothing was sent to production, Google or Clerk.

## Targets for ordinary requests

| P5      | P50      | P95      | P99        | Unexpected server errors | 429 in normal use |
| ------- | -------- | -------- | ---------- | ------------------------ | ----------------- |
| ≤ 50 ms | ≤ 150 ms | ≤ 500 ms | ≤ 1,000 ms | < 0.1%                   | none              |

Photo uploads, reports, imports and sign-in through Google are measured apart.

## How it was measured

- One API process, PostgreSQL 17, Redis and k6 all on one Windows laptop (20 logical processors, 32 GB), connected through loopback. Times are end to end as k6 sees them, without a real network.
- 100,000 surveys, 650 users. Of 10 users, 7 are surveyors, 2 administrators and 1 a QC reviewer, with the pauses a person makes.
- Redis was a compatible test server and object storage a stand-in that discards files, so upload times show the API and not MinIO.
- Session tokens were signed and verified for real. Clerk's endpoints were answered locally.

## Results

### Run 1: mains power, everyone opens the app in the same instant

45 seconds a stage, in milliseconds. "After" has the first set of fixes, without the faster search and the unread-count limit.

| Users | Version | Requests/s | P5  | P50   | P95   | P99   | Average | Failed |
| ----- | ------- | ---------- | --- | ----- | ----- | ----- | ------- | ------ |
| 50    | before  | 42.6       | 5.1 | 18.1  | 1,947 | 2,162 | 205     | 0      |
| 50    | after   | 44.9       | 5.0 | 13.8  | 305   | 488   | 55      | 0      |
| 100   | before  | 79.0       | 6.6 | 40.4  | 4,231 | 4,631 | 451     | 0      |
| 100   | after   | 88.5       | 4.9 | 14.8  | 593   | 984   | 98      | 0      |
| 250   | before  | 147.4      | 0.0 | 816.6 | 6,405 | 7,148 | 1,637   | 871    |
| 250   | after   | 195.1      | 6.3 | 125.7 | 2,291 | 2,872 | 429     | 0      |

50 users meet every target. 100 users miss P95 by 93 ms in this worst case. 250 users do not meet P95 and P99. The P5 of 0 at 250 users comes from refused connections. No request was refused by the rate limit.

### Run 2: on battery, users arrive over 10 seconds

The laptop had switched to battery power and slowed down a lot, so **only compare the two versions with each other**, not with the targets or run 1. Both versions ran alternately. "After" has all fixes.

| Users | Version | Requests/s | P50    | P95    | P99    | Failed |
| ----- | ------- | ---------- | ------ | ------ | ------ | ------ |
| 50    | before  | 19.8       | 1,784  | 6,259  | 6,904  | 6      |
| 50    | after   | 37.7       | 198    | 890    | 1,281  | 0      |
| 100   | before  | 19.6       | 8,813  | 19,752 | 23,634 | 0      |
| 100   | after   | 37.0       | 2,108  | 3,991  | 4,779  | 0      |
| 250   | before  | 37.8       | 11,958 | 18,047 | 20,956 | 608    |
| 250   | after   | 56.2       | 6,035  | 10,390 | 14,243 | 0      |

A long soak test was not run, because 250 users did not meet the targets. 500 users were measured only for sign-in and the first screen: see the [Google sign-in report](google-auth-report.md#performance) and `scripts/load/auth-bootstrap.mjs`.

## What was slow

Dashboard and field-progress queries read the whole survey table, several times for each page. They held all 10 database connections, so every other request waited, however cheap it was.

| Query (100,000 surveys)          | Before | After  | Change                                                 |
| -------------------------------- | ------ | ------ | ------------------------------------------------------ |
| Totals by area and status        | 89 ms  | 42 ms  | Index; one query replaces seven                        |
| Registry and QC tab counts       | 55 ms  | 24 ms  | Index; one query replaces six (registry) and five (QC) |
| Top surveyors                    | 59 ms  | 17 ms  | Index                                                  |
| Submitted today                  | 53 ms  | 0.6 ms | Index on `submittedAt`                                 |
| Approved in 30 days              | 72 ms  | 4 ms   | Index on `approvedAt`                                  |
| Rejected in 30 days              | 47 ms  | 2 ms   | Index on `rejectedAt`                                  |
| Surveys per month                | 91 ms  | 48 ms  | Index; the database counts instead of the API          |
| Search by name, property or plot | 94 ms  | 18 ms  | Co-owner ids first, and an index on `localId`          |

Also changed:

- Loading roles and permissions takes one statement for each request instead of five. It is still read every time, so a removed role stops working at once.
- Form catalogs are cached in Redis for 5 minutes and cleared by every change made through the API. Rows changed directly in the database show after at most 5 minutes.
- Dashboard trends and head counts may be up to 20 seconds old. The key is the exact area a person may see. Totals are never cached.
- The unread count stops at 100; badges show "99+".
- The monthly and daily trends counted only the first 10,000 or 20,000 surveys. They now count all of them.

## Limits and retries

120 requests a minute for each user and route. Photo uploads went from 10 to 60 a minute, because a phone that returns to coverage sends its whole queue. When no database connection is free within 5 seconds, the API answers 503 with `Retry-After: 5` instead of 500. The website repeats a 429 once, after the time the server asked for plus a random part, and never waits longer than about a minute.

## What limits it now

The single API process. At the highest loads it uses one full processor core, and no function stands out in the profile. More capacity needs a second API replica, and that needs the rate-limit counters in Redis first ([Deployment](deployment.md#rate-limits-and-scaling)).

## Running it again

`scripts/load/run-check.sh` starts the API against an isolated database, sends the load of 10 users and fails when a target is missed. CI runs it on every push. The scripts refuse a database that is not local or whose name does not end in `_perf`, and refuse the production hosts.

Before a go-live decision, run 50 and 100 users against a staging copy on a server like the production VPS: `VUS=100 STEADY=300s scripts/load/run-check.sh`.
