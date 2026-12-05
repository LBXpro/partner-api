# LBX Partner API

Programmatic access to LBX private-market data, the public opportunity
catalog, order placement for a partner's own investor account, and a daily
deal-flow feed of secondary-market orders.

- **Base URL**: one per environment. Your LBX account manager tells you which
  one your integration uses (see [Environments](#environments))
  - Production: `https://api.lbxpro.tech`
  - Staging: `https://api-staging.lbxpro.tech`
- **Interactive docs**: https://api.lbxpro.tech/v1/partner/docs (production) ·
  https://api-staging.lbxpro.tech/v1/partner/docs (staging)
- **Machine-readable spec**: [`openapi/partner-openapi.json`](openapi/partner-openapi.json)
  (OpenAPI 3.1) · TypeScript types: [`openapi/partner-api.types.ts`](openapi/partner-api.types.ts)
- **Worked examples**: [`examples/curl.md`](examples/curl.md)
- **CLI**: [`cli/`](cli/README.md) — `lbx companies list`, `lbx orders create`, `lbx deal-flow`, …

## Environments

The partner API runs on two LBX environments. Some partners integrate
against production, others against staging. **Your LBX account manager tells
you which environment is yours** and issues your key for it. If you haven't
been told, ask them before you start.

| Environment | Base URL | Key prefix | Orders settle in |
| --- | --- | --- | --- |
| Production | `https://api.lbxpro.tech` | `lbx_prd_` | Custody **live**: real money moves |
| Staging | `https://api-staging.lbxpro.tech` | `lbx_stg_` | Custody **test**: nothing moves real money |

A key works only on the environment it was issued for. On the other one,
every call answers `401 UNAUTHORIZED`. The two environments are separate end
to end: keys, orders, portfolio and custody. An offer can be orderable on one
and not on the other (see `custodyAssetId` under [Opportunities](#opportunities)).
The examples in this guide use the staging URL; swap in production's if that
is your environment.

## Authentication

Every request carries your partner key as a bearer token:

```
Authorization: Bearer lbx_prd_…   (production) / lbx_stg_…   (staging)
```

Keys are issued by LBX per partner and scoped to your partner account. Keep
the key server-side — never in a browser or mobile app. Rotation is
handled by issuing a second key while the first stays valid; tell us when
you have switched and the old key is revoked.

Each key holds one or both **permission sets**:

| Set | Covers |
| --- | --- |
| `core` | Market data, opportunities, orders and portfolio — everything below except deal flow |
| `deal-flow` | `GET /v1/partner/deal-flow` ([Deal flow](#deal-flow)) |

`GET /v1/partner/whoami` answers any valid key. Keys issued before deal flow
hold `core`, unchanged.

| Response | Meaning |
| --- | --- |
| `401 UNAUTHORIZED` | Key missing or invalid |
| `403 FORBIDDEN` — *This partner key does not include …* | The key is valid but its permission sets don't cover this route |
| `404 NOT_FOUND` on every partner route | Your access isn't provisioned (yet) on this environment |

Make `GET /v1/partner/whoami` the first call of an integration. It answers
with the partner your key belongs to, the LBX environment you reached, and
whether orders placed here settle in the custody **test** environment or the
**live** one:

```json
{ "partner": "acme", "environment": "staging", "custodyEnvironment": "test" }
```

On staging nothing you order moves real money. On production `whoami`
answers `"environment": "production"`, `"custodyEnvironment": "live"`, and
orders settle for real.

## What you can do

### Market data

| Method · path | Returns |
| --- | --- |
| `GET /v1/partner/companies` | Paginated company catalog — filter by `search`, `industry`, `cohort`, `inLBX25`, valuation/premium/activity ranges; sort with `sortBy`/`sortOrder`; page with `limit` (≤200) / `offset`. Response carries `total`. |
| `GET /v1/partner/companies/{slug}` | Company detail with 12-month pricing history and activity history (one point per month) |
| `GET /v1/partner/companies/{slug}/charts` | 24-month pricing series (price, implied valuation, secondary premium) + funding rounds |
| `GET /v1/partner/companies/{slug}/funding` | All funding rounds, each with `investors` (names as recorded by LBX; the lead is not marked; `[]` = no investor data) |
| `GET /v1/partner/companies/{slug}/daily-prices` | Daily price series (`institutionalPrice`, `retailPrice`, `spreadPercent`, `calculationType`; one point per day, ascending). `from`/`to` are inclusive UTC days (`YYYY-MM-DD`); `limit` keeps the most recent N days (default 365, max 2000) |
| `GET /v1/partner/companies/by-id/{platformId}` and `/charts`, `/funding`, `/daily-prices` under it | The same four by the company's permanent id, with the same bodies. Use them for a company you have stored. An id no listed company has answers 404 with `code: "COMPANY_NOT_FOUND"` |
| `GET /v1/partner/daily-prices?date=` | Every priced company on one day — the bulk pull, same price fields per item. `date` defaults to the latest day that has prices, skipping a day still being loaded; the response echoes the `date` served |
| `GET /v1/partner/indexes` | LBX indexes with current level and performance metrics |
| `GET /v1/partner/indexes/{id}/history?months=` | Index level history (`lbx25`, or the index id) |

**How a company is identified.** Every company response carries two
identifiers:

- `platformId`: the company's permanent id, a positive integer. It never
  changes. Store this one, and ask by it with the `by-id` routes.
- `slug`: a URL-safe name (e.g. `anthropic`). It follows the company's name,
  so it changes when the company is renamed. The former slug still resolves
  after a rename, and the response carries the current `slug`, but only until
  another company takes that name.

`platformId` is on the company detail, on each item of the catalog and of the
bulk daily prices, and on the charts, funding and daily-price responses.

Every numeric field is `null` when LBX has no value: treat `null` as
"unknown", not zero.

Daily prices are published per business day for a subset of the catalog and
the set grows over time; a company without daily prices returns an empty
`points` array, not an error. For a daily sync, call `GET /v1/partner/daily-prices`
once rather than one series call per company.

`spreadPercent` is the retail premium over `institutionalPrice`, as a percent
(not a ratio, and not a bid/ask spread): `25.4753` means retail is 25.4753%
above institutional, `(retailPrice − institutionalPrice) / institutionalPrice × 100`.
`calculationType` is `observed` or `modeled`. Either field is `null` when
unavailable.

### Opportunities

| Method · path | Returns |
| --- | --- |
| `GET /v1/partner/opportunities` | Active, publicly visible offers with terms, economics and status |
| `GET /v1/partner/opportunities/{slug}` | One offer in full |

Only offers of `listingType: "tokenized"` are orderable through the API.
`minInvestment` is the per-investor floor in USD, applied to the **position
value** the order ends up with. Orders buy whole units (`amount` is floored to
`numberOfUnits × subscriptionPrice`), so the smallest accepted amount is the
smallest whole-unit value at or above `minInvestment` — e.g. a $15,000 minimum
at $930/unit means 17 units = $15,810. A smaller amount is refused with
`VALIDATION_ERROR` and a message quoting that effective minimum
(`Minimum investment is $15,810 (17 units at $930)`). Whatever you send, the
order tells you what happened to it: `numberOfUnits`, `positionValueAtAccepted`
(what the contract shows), `uninvestedRemainder` (dollars the floor left out)
and `totalAmount` (position plus fees, what is actually wired). To avoid a
remainder altogether, place by `units`. `investorDeadline` is the
public commit deadline — orders after it are refused (`SUBSCRIPTION_CLOSED`).

`custodyAssetId` is the offer's identity on the custody platform **for the
environment you are calling**. Staging and production are separate custody
environments, so an offer can be live on one and not yet set up on the other:
it is then listed with `custodyAssetId: null`, and an order on it is refused
with `VALIDATION_ERROR` — *This offer is not configured on this environment
and cannot be ordered here.* — before anything is sent to custody. Treat a
`null` as "not orderable here", not as an error.

### Orders

Orders are placed for **your partner investor account** (one account per
partner). The lifecycle mirrors the LBX investor app exactly:

```
POST /v1/partner/orders                       →  awaiting_signature  (+ signingUrl)
        your signatory signs the prospectus on the e-signature page
POST /v1/partner/orders/{id}/confirm-signing  →  awaiting_payment
        LBX sends payment details; funds settle on the custody platform
GET  /v1/partner/orders/{id}                  →  payment_received → accepted → completed
```

| Method · path | Notes |
| --- | --- |
| `POST /v1/partner/orders` | Body: `{ "opportunitySlug", "amount" or "units", "returnUrl"? }`. `amount` is the pre-fee investment in USD, **floored to whole units** — the leftover comes back as `uninvestedRemainder`; `units` places an exact whole-unit count instead (remainder 0). Exactly one of the two. Returns the order with `signingUrl`. **Send an `Idempotency-Key` header** (see below). |
| `GET /v1/partner/orders` | All orders on your account, newest first |
| `GET /v1/partner/orders/{id}` | Status, economics (units, fees, total), status history — **poll this** |
| `POST /v1/partner/orders/{id}/confirm-signing` | Call once the signatory has completed the envelope. Idempotent. `400 "Documents not signed yet"` means call again after signing. |
| `POST /v1/partner/orders/{id}/resume-signing` | Signing URLs expire in 5–20 minutes; this issues a fresh one (optional `returnUrl`) |
| `POST /v1/partner/orders/{id}/cancel` | Unpaid orders only (`awaiting_signature`, `awaiting_payment`, `payment_details_sent`) |
| `GET /v1/partner/orders/{id}/opportunity-documents` | The offer's legal documents (references) |
| `GET /v1/partner/orders/{id}/opportunity-document?key=` | Short-lived download URL for one legal document |
| `GET /v1/partner/orders/{id}/documents/{docUid}` | Signed prospectus / receipts, once issued (`docUid` from the order's `settlementDocuments`) |

**Order statuses**

| Status | Meaning |
| --- | --- |
| `awaiting_signature` | Created; the prospectus needs signing (`signingUrl`) |
| `documents_signed` / `awaiting_payment` | Signed; LBX prepares payment instructions |
| `payment_details_sent` | Instructions delivered to your account |
| `payment_received` | Funds confirmed |
| `accepted` / `completed` | Allocation confirmed / tokens issued |
| `cancelled` / `rejected` / `failed` / `lost` | Terminal — `failureReason` says why |

**Order state diagram**

Who moves an order is fixed per transition: **you** place, confirm signing and
may cancel while unpaid; **LBX ops** move the payment steps; the **custody
platform** settles. Nothing after `awaiting_payment` is triggered by you —
poll `GET /v1/partner/orders/{id}`.

```mermaid
stateDiagram-v2
    direction TB

    [*] --> created: you — POST /orders
    created --> awaiting_signature: LBX — prospectus issued (signingUrl)
    created --> failed: LBX — prospectus refused (window closed, oversubscribed)

    awaiting_signature --> awaiting_signature: you — POST /resume-signing (fresh signingUrl)
    awaiting_signature --> documents_signed: you — POST /confirm-signing (envelope completed)
    documents_signed --> awaiting_payment: LBX — custody order created (transient)

    awaiting_payment --> payment_details_sent: LBX ops — payment instructions emailed
    payment_details_sent --> payment_received: LBX ops — funds confirmed
    payment_received --> accepted: custody platform — allocation confirmed
    accepted --> completed: custody platform — tokens issued

    state "unpaid" as unpaid {
        created
        awaiting_signature
        documents_signed
        awaiting_payment
        payment_details_sent
    }
    unpaid --> cancelled: you — POST /cancel, or LBX ops
    unpaid --> lost: LBX ops — abandoned
    documents_signed --> rejected: LBX ops — compliance
    awaiting_payment --> rejected: LBX ops — compliance
    payment_details_sent --> rejected: LBX ops — compliance
    payment_received --> rejected: LBX ops — compliance

    unpaid --> failed: custody platform — declined
    payment_received --> failed: custody platform — declined
    accepted --> failed: custody platform — failure

    completed --> [*]
    cancelled --> [*]
    rejected --> [*]
    failed --> [*]
    lost --> [*]
```

- Terminal: `completed`, `cancelled`, `rejected`, `failed`, `lost`.
- Cancel only while unpaid; once funds are confirmed the way out is a refund.
- The payment steps are strictly linear: `awaiting_payment → payment_details_sent → payment_received`.
- `documents_signed` is transient — confirm-signing lands on `awaiting_payment` in the same call.

`returnUrl` is where the e-signature page sends the signatory afterwards.
Pass a page of your own; it defaults to the LBX web app.

Custody-platform references on an order: `custodyOrderId` (set once the
prospectus is confirmed), `settlementDocuments[]` (`uid`, `fileName`, `size`,
`kind`), and `opportunitySnapshot.custodyAssetId`. Opportunities and positions
carry the same `custodyAssetId`.

### Portfolio

Once orders settle, your holdings and their value — the same figures the LBX
investor app shows, scoped to your partner account.

| Method · path | Returns |
| --- | --- |
| `GET /v1/partner/portfolio` | `positions` (one per settled order lot), `holdings` (grouped per offer), and a `summary` (`investedTotal`, `valueTotal`, `gain`, `gainPct`, `activePositions`). Values use LBX's current indicative prices. |
| `GET /v1/partner/portfolio/history` | Portfolio value over time (`points[{date, value}]`) |
| `GET /v1/partner/positions/{id}/history` | One position's value over time (`id` from `positions[].id`) |

### Deal flow

Needs the `deal-flow` permission set. Your key decides which feed you read.

| Method · path | Returns |
| --- | --- |
| `GET /v1/partner/deal-flow` | `{ asOf, items }` — every secondary-market order seen in the last 28 days, one row per order in its latest state, the whole feed in one response (a few hundred rows) |

```json
{
  "asOf": "2026-10-21T07:00:12.657Z",
  "items": [
    {
      "id": "-7301948827364519203",
      "companyName": "Example Robotics",
      "created": "2026-10-19",
      "dealType": "BID",
      "pps": 32.5,
      "structure": "DIRECT",
      "shareClass": "COMMON",
      "managementFee": null,
      "carry": null,
      "verification": false,
      "maxNumberOfShares": 1000,
      "maxSize": 32500,
      "minNumberOfShares": null,
      "minSize": null,
      "directToClient": false,
      "domain": "example.com",
      "valuation": 4213977610.25,
      "currency": "USD"
    }
  ]
}
```

- The feed is rebuilt **once a day**, shortly after 08:00 UTC (07:00 UTC from
  late March to late October); `asOf` is when the feed you received was
  built. One pull a day is enough: a pull after 08:15 UTC gets the day's
  build all year round.
- Rows are ordered newest first: `created` descending, then `id` ascending as
  an integer.
- **`id` is a string.** It is a signed 64-bit integer: it can be negative and
  can exceed what a JSON number holds exactly, so store it as a string (or a
  64-bit integer type), never as a float. It is stable for the life of the
  order.
- `created` is the UTC day the order was **last seen**, not the day it was
  first listed.
- `dealType`: `ASK` is a sell order, `BID` a buy order.
- `pps` (price per share) and `valuation` (company valuation implied by the
  price) are in `currency`. `maxSize` (order size, capped at 25,000,000) and
  `minSize` (when stated) are in USD.
- `managementFee` and `carry` are percent (`20.0` = 20%).
- `structure` is one of `DIRECT`, `SPV`, `SPV-2`, `FORWARD`, `ANY`, `UNKNOWN`;
  `shareClass` is a single value: `COMMON`, `PREFERRED`, `OPTION`, `ANY` or
  `UNKNOWN`.
- `null` means unknown, as everywhere in this API.
- `503 UPSTREAM_ERROR` means the feed is temporarily unavailable; retry later.

### Idempotency

Network failures happen mid-`POST`. Send `Idempotency-Key: <any string unique
per order attempt>` on `POST /v1/partner/orders`; a repeated request with the
same key returns the original order instead of creating a second one. Keys
are scoped to your account and never expire.

## Errors

Every error is the same envelope:

```json
{ "error": "Human-readable message", "code": "MACHINE_CODE", "details": { } }
```

| Code | HTTP | When |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 | Bad input, or a rule refused the request (minimum, fees, status) — `details` carries field errors where applicable |
| `SUBSCRIPTION_CLOSED` | 400 | Past the offer's investor deadline |
| `OFFER_NOT_ORDERABLE` | 400 | The offer isn't accepting orders right now |
| `UNAUTHORIZED` | 401 | Key missing/invalid |
| `FORBIDDEN` | 403 | Your account can't perform this (suspended, not accredited, …), or your key's permission sets don't cover the route |
| `INVESTOR_SETUP_INCOMPLETE` | 403 | Your partner account's custody registration isn't complete — contact LBX |
| `NOT_FOUND` | 404 | Unknown slug/id, or the resource isn't yours |
| `COMPANY_NOT_FOUND` | 404 | No listed company has this `platformId` (the `by-id` routes): the id is unknown, or the company is archived |
| `UPSTREAM_ERROR` | 502 | A dependency failed; safe to retry with the same `Idempotency-Key` |
| `UPSTREAM_ERROR` | 503 | Temporarily unavailable (the deal-flow feed); retry later |

Messages are written for people and are stable enough to show to yours. A
custody-platform rejection is translated into one of the sentences above; you
never receive raw provider wording, so an unfamiliar message is worth reporting
to us with the `x-request-id` response header — every request echoes one, and
it is how we find the full story of a call on our side.

## Conventions

- JSON in and out; timestamps are ISO-8601 UTC; money is USD as numbers.
- **Additive-only changes** under `/v1/partner`: new fields and endpoints may
  appear; nothing existing is renamed or removed. Breaking changes would ship
  as `/v2/partner` with notice.
- No rate limit is enforced today; please keep polling to a sensible cadence
  (an order rarely changes status more than a few times a day; the deal-flow
  feed changes once a day).

## Support

support@lbx.pro — include the `X-Request-Id` response header of any call
you're asking about; every request is traceable by it.
