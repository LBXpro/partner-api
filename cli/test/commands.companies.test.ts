import { describe, expect, test } from "bun:test";
import { expectOk, runCli } from "./helpers.ts";

const listBody = {
  total: 967,
  items: [
    {
      slug: "anthropic",
      name: "Anthropic",
      industry: "Artificial Intelligence",
      cohort: "liquid",
      inLBX25: true,
      launchbayPrice: 871.21,
      impliedValuation: 1_427_340_197_959,
      secondaryPremium: 47.91,
      activityScore: 90,
      lastRound: "Later Stage VC",
      lastRoundDate: "2026-05-27T00:00:00.000Z",
    },
    {
      slug: "quiet-co",
      name: "Quiet Co",
      industry: null,
      cohort: null,
      inLBX25: false,
      launchbayPrice: null,
      impliedValuation: null,
      secondaryPremium: null,
      activityScore: null,
      lastRound: null,
      lastRoundDate: null,
    },
  ],
};

describe("companies list", () => {
  test("calls the catalog with no filters by default", async () => {
    const run = await runCli(["companies", "list"], { body: listBody });
    expectOk(run);
    const request = run.stub.only();
    expect(request.path).toBe("/v1/partner/companies");
    expect(request.query).toEqual({});
  });

  test("maps every filter flag onto its API parameter", async () => {
    const run = await runCli(
      [
        "companies", "list",
        "--search", "ai",
        "--industry", "SaaS",
        "--industry", "FinTech",
        "--cohort", "liquid",
        "--in-lbx25",
        "--min-valuation", "1000",
        "--max-valuation", "2000",
        "--min-premium", "-10",
        "--max-premium", "50",
        "--min-activity", "1",
        "--max-activity", "99",
        "--date-from", "2025-01-01",
        "--date-to", "2026-01-01",
        "--sort-by", "impliedValuation",
        "--sort-order", "desc",
        "--limit", "50",
        "--offset", "100",
      ],
      { body: listBody },
    );
    expectOk(run);

    expect(run.stub.only().query).toEqual({
      search: ["ai"],
      industry: ["SaaS", "FinTech"],
      cohort: ["liquid"],
      inLBX25: ["true"],
      minValuation: ["1000"],
      maxValuation: ["2000"],
      minSecondaryPremium: ["-10"],
      maxSecondaryPremium: ["50"],
      minActivityScore: ["1"],
      maxActivityScore: ["99"],
      dateFrom: ["2025-01-01"],
      dateTo: ["2026-01-01"],
      sortBy: ["impliedValuation"],
      sortOrder: ["desc"],
      limit: ["50"],
      offset: ["100"],
    });
  });

  test("--no-in-lbx25 asks for the complement", async () => {
    const run = await runCli(["companies", "list", "--no-in-lbx25"], { body: listBody });
    expectOk(run);
    expect(run.stub.only().query.inLBX25).toEqual(["false"]);
  });

  test("renders a table with compact valuations and a total footer", async () => {
    const stdout = expectOk(await runCli(["companies", "list"], { body: listBody }));
    expect(stdout).toContain("anthropic");
    expect(stdout).toContain("$1.43T");
    expect(stdout).toContain("47.91%");
    expect(stdout).toContain("2 of 967");
  });

  test("renders unknown values as an em dash, not zero", async () => {
    const stdout = expectOk(await runCli(["companies", "list"], { body: listBody }));
    const quietRow = stdout.split("\n").find((line) => line.startsWith("quiet-co"))!;
    expect(quietRow).toContain("—");
    expect(quietRow).not.toContain("$0");
  });

  test("falls back to a count when the API omits total", async () => {
    const stdout = expectOk(
      await runCli(["companies", "list"], { body: { ...listBody, total: null } }),
    );
    expect(stdout).toContain("2 shown");
  });

  test("--json prints the payload untouched", async () => {
    const stdout = expectOk(await runCli(["companies", "list", "--json"], { body: listBody }));
    expect(JSON.parse(stdout)).toEqual(listBody);
  });

  test("--csv emits raw numbers for spreadsheets", async () => {
    const stdout = expectOk(await runCli(["companies", "list", "--csv"], { body: listBody }));
    const lines = stdout.split("\n");
    expect(lines[0]).toBe("SLUG,NAME,INDUSTRY,LBX25,PRICE,VALUATION,PREMIUM,LAST ROUND");
    expect(lines[1]).toBe(
      "anthropic,Anthropic,Artificial Intelligence,yes,871.21,1427340197959,47.91,2026-05-27",
    );
  });

  test("rejects a limit outside the documented 1–200 range before calling the API", async () => {
    const run = await runCli(["companies", "list", "--limit", "201"], { body: listBody });
    expect(run.exitCode).toBe(64);
    expect(run.stderr).toContain("--limit must be between 1 and 200");
    expect(run.requests).toHaveLength(0);
  });

  test("rejects a non-numeric limit", async () => {
    const run = await runCli(["companies", "list", "--limit", "many"]);
    expect(run.exitCode).toBe(64);
    expect(run.stderr).toContain("--limit must be a number");
  });

  test("rejects an unknown sort order", async () => {
    const run = await runCli(["companies", "list", "--sort-order", "sideways"]);
    expect(run.exitCode).toBe(64);
    expect(run.stderr).toContain('--sort-order must be "asc" or "desc"');
    expect(run.requests).toHaveLength(0);
  });

  test("surfaces an API validation error with its code", async () => {
    const run = await runCli(["companies", "list", "--sort-by", "bogus"], {
      status: 400,
      body: { error: "Request validation failed", code: "VALIDATION_ERROR" },
      headers: { "x-request-id": "req-9" },
    });
    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("VALIDATION_ERROR (HTTP 400)");
    expect(run.stderr).toContain("x-request-id: req-9");
  });
});

describe("companies get", () => {
  const detail = {
    company: {
      slug: "anthropic",
      name: "Anthropic",
      industry: "Artificial Intelligence",
      cohort: "liquid",
      inLBX25: true,
      launchbayPrice: 871.21,
      impliedValuation: 1_427_340_197_959,
      secondaryPremium: 47.91,
      lastRound: "Later Stage VC",
      lastRoundDate: "2026-05-27T00:00:00.000Z",
    },
  };

  test("requests the slug path", async () => {
    const run = await runCli(["companies", "get", "anthropic"], { body: detail });
    expectOk(run);
    expect(run.stub.only().path).toBe("/v1/partner/companies/anthropic");
  });

  test("URL-encodes an awkward slug", async () => {
    const run = await runCli(["companies", "get", "a b/c"], { body: detail });
    expectOk(run);
    expect(run.stub.only().url).toContain("/v1/partner/companies/a%20b%2Fc");
  });

  test("summarises the company for humans", async () => {
    const stdout = expectOk(await runCli(["companies", "get", "anthropic"], { body: detail }));
    expect(stdout).toContain("Anthropic  (anthropic)");
    expect(stdout).toContain("in LBX25     yes");
    expect(stdout).toContain("valuation    $1.43T");
    expect(stdout).toContain("last round   Later Stage VC 2026-05-27");
  });

  test("reads a flat payload too, in case the envelope changes", async () => {
    const stdout = expectOk(
      await runCli(["companies", "get", "anthropic"], { body: detail.company }),
    );
    expect(stdout).toContain("Anthropic  (anthropic)");
  });

  test("without a slug it prints usage and never calls the API", async () => {
    const run = await runCli(["companies", "get"]);
    expect(run.exitCode).toBe(64);
    expect(run.stderr).toContain("Missing <slug>");
    expect(run.stderr).toContain("usage: lbx companies get <slug>");
    expect(run.requests).toHaveLength(0);
  });

  test("passes a 404 through with its message", async () => {
    const run = await runCli(["companies", "get", "nope"], {
      status: 404,
      body: { error: 'Company with identifier "nope" not found', code: "NOT_FOUND" },
    });
    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("NOT_FOUND (HTTP 404)");
  });
});

describe("companies charts", () => {
  const charts = {
    pricingHistory: [
      { date: "2026-08-01T00:00:00.000Z", price: 800, valuation: 1_000_000_000, premium: 12.5 },
      { date: "2026-09-01T00:00:00.000Z", price: null, valuation: null, premium: null },
    ],
    fundingRounds: [
      { date: "2025-03-01T00:00:00.000Z", round: "Series E", size: 3_500_000_000, valuation: 61_500_000_000, pps: 56.09 },
    ],
  };

  test("requests the charts path", async () => {
    const run = await runCli(["companies", "charts", "anthropic"], { body: charts });
    expectOk(run);
    expect(run.stub.only().path).toBe("/v1/partner/companies/anthropic/charts");
  });

  test("tabulates the pricing series", async () => {
    const stdout = expectOk(await runCli(["companies", "charts", "anthropic"], { body: charts }));
    expect(stdout).toContain("2026-08-01");
    expect(stdout).toContain("$800");
    expect(stdout).toContain("$1.00B");
    expect(stdout).toContain("12.50%");
  });

  test("renders the funding rounds under the pricing series", async () => {
    const stdout = expectOk(await runCli(["companies", "charts", "anthropic"], { body: charts }));
    expect(stdout.indexOf("pricing\nDATE")).toBeGreaterThanOrEqual(0);
    expect(stdout.indexOf("funding rounds\nDATE")).toBeGreaterThan(stdout.indexOf("pricing\nDATE"));
    const round = stdout.split("\n").find((line) => line.includes("Series E"))!;
    expect(round).toContain("2025-03-01");
    expect(round).toContain("$3.50B");
    expect(round).toContain("$61.50B");
    expect(round).toContain("$56.09");
  });

  test("--csv exports the pricing series only", async () => {
    const stdout = expectOk(await runCli(["companies", "charts", "anthropic", "--csv"], { body: charts }));
    expect(stdout.split("\n")).toEqual([
      "DATE,PRICE,VALUATION,PREMIUM",
      "2026-08-01,800,1000000000,12.5",
      "2026-09-01,,,",
    ]);
  });

  test("copes with an empty series and no rounds", async () => {
    const stdout = expectOk(
      await runCli(["companies", "charts", "anthropic"], { body: { pricingHistory: [] } }),
    );
    expect(stdout).toContain("(no rows)");
    expect(stdout).toContain("funding rounds");
  });

  test("requires a slug", async () => {
    const run = await runCli(["companies", "charts"]);
    expect(run.exitCode).toBe(64);
    expect(run.stderr).toContain("Missing <slug>");
  });
});

describe("companies funding", () => {
  const funding = {
    rounds: [
      {
        round: "Series A",
        date: "2021-05-28T00:00:00.000Z",
        roundSize: 124_000_000,
        valuation: 674_000_000,
        pricePerShare: 2.57,
      },
    ],
  };

  test("requests the funding path and tabulates rounds", async () => {
    const run = await runCli(["companies", "funding", "anthropic"], { body: funding });
    const stdout = expectOk(run);
    expect(run.stub.only().path).toBe("/v1/partner/companies/anthropic/funding");
    expect(stdout).toContain("Series A");
    expect(stdout).toContain("$124.00M");
    expect(stdout).toContain("$2.57");
  });

  test("requires a slug", async () => {
    const run = await runCli(["companies", "funding"]);
    expect(run.exitCode).toBe(64);
    expect(run.requests).toHaveLength(0);
  });
});

describe("companies prices", () => {
  const series = {
    company: "Anthropic",
    slug: "anthropic",
    points: [
      {
        date: "2026-09-04",
        institutionalPrice: 263,
        retailPrice: 330,
        spreadPercent: 25.4753,
        calculationType: "observed",
      },
      {
        date: "2026-09-08",
        institutionalPrice: 270.5,
        retailPrice: null,
        spreadPercent: null,
        calculationType: "modeled",
      },
    ],
  };

  test("requests the daily-prices path with no query by default", async () => {
    const run = await runCli(["companies", "prices", "anthropic"], { body: series });
    expectOk(run);
    const request = run.stub.only();
    expect(request.path).toBe("/v1/partner/companies/anthropic/daily-prices");
    expect(request.query).toEqual({});
  });

  test("maps --from/--to/--limit onto the query", async () => {
    const run = await runCli(
      ["companies", "prices", "anthropic", "--from", "2026-09-01", "--to", "2026-09-30", "--limit", "5"],
      { body: series },
    );
    expectOk(run);
    expect(run.stub.only().query).toEqual({ from: ["2026-09-01"], to: ["2026-09-30"], limit: ["5"] });
  });

  test("tabulates both tiers, oldest first, null as a dash", async () => {
    const stdout = expectOk(await runCli(["companies", "prices", "anthropic"], { body: series }));
    const lines = stdout.split("\n");
    expect(lines.find((l) => l.startsWith("DATE"))).toMatch(/INSTITUTIONAL\s+RETAIL\s+SPREAD\s+TYPE/);
    const first = lines.find((l) => l.startsWith("2026-09-04"))!;
    const last = lines.find((l) => l.startsWith("2026-09-08"))!;
    expect(first).toContain("$263");
    expect(first).toContain("$330");
    expect(first).toContain("25.48%");
    expect(first).toContain("observed");
    expect(last).toContain("$270.5");
    expect(last).toContain("—");
    expect(last).toContain("modeled");
    expect(lines.indexOf(first)).toBeLessThan(lines.indexOf(last));
    expect(stdout).toContain("2 days");
  });

  test("an empty series is not an error", async () => {
    const stdout = expectOk(
      await runCli(["companies", "prices", "quiet-co"], { body: { company: "Quiet Co", slug: "quiet-co", points: [] } }),
    );
    expect(stdout).toContain("no daily prices published");
  });

  test("rejects a malformed day and an out-of-range limit before any request", async () => {
    const bad = await runCli(["companies", "prices", "anthropic", "--from", "yesterday"], { body: series });
    expect(bad.exitCode).toBe(64);
    expect(bad.stderr).toContain("--from must be a day as YYYY-MM-DD");
    expect(bad.requests).toHaveLength(0);
    const big = await runCli(["companies", "prices", "anthropic", "--limit", "5000"], { body: series });
    expect(big.exitCode).toBe(64);
    expect(big.requests).toHaveLength(0);
  });

  test("needs a slug", async () => {
    const run = await runCli(["companies", "prices"], { body: series });
    expect(run.exitCode).toBe(64);
    expect(run.stderr).toContain("Missing <slug>");
  });

  test("--csv emits raw numbers", async () => {
    const stdout = expectOk(await runCli(["companies", "prices", "anthropic", "--csv"], { body: series }));
    expect(stdout).toContain("2026-09-04,263,330");
  });
});

describe("a company by its permanent id (--id)", () => {
  const detail = { company: { slug: "anthropic", platformId: 4242, name: "Anthropic" } };

  test("get asks the by-id path and shows the id", async () => {
    const run = await runCli(["companies", "get", "--id", "4242"], { body: detail });
    const stdout = expectOk(run);
    expect(run.stub.only().path).toBe("/v1/partner/companies/by-id/4242");
    expect(stdout).toContain("Anthropic  (anthropic)");
    expect(stdout).toContain("id           4242");
  });

  test("charts, funding and prices ask under the by-id path", async () => {
    const charts = await runCli(["companies", "charts", "--id", "4242"], {
      body: { pricingHistory: [], fundingRounds: [] },
    });
    expectOk(charts);
    expect(charts.stub.only().path).toBe("/v1/partner/companies/by-id/4242/charts");

    const funding = await runCli(["companies", "funding", "--id", "4242"], { body: { rounds: [] } });
    expectOk(funding);
    expect(funding.stub.only().path).toBe("/v1/partner/companies/by-id/4242/funding");

    const prices = await runCli(
      ["companies", "prices", "--id", "4242", "--from", "2026-09-01", "--limit", "5"],
      { body: { company: "Anthropic", slug: "anthropic", points: [] } },
    );
    const stdout = expectOk(prices);
    const request = prices.stub.only();
    expect(request.path).toBe("/v1/partner/companies/by-id/4242/daily-prices");
    expect(request.query).toEqual({ from: ["2026-09-01"], limit: ["5"] });
    expect(stdout).toContain("Anthropic — daily prices");
  });

  test("a slug and --id together is a usage error, and nothing is called", async () => {
    const run = await runCli(["companies", "get", "anthropic", "--id", "4242"]);
    expect(run.exitCode).toBe(64);
    expect(run.stderr).toContain("Give a <slug> or --id, not both");
    expect(run.requests).toHaveLength(0);
  });

  test("--id must be a positive whole number", async () => {
    for (const bad of ["0", "-3", "1.5", "abc"]) {
      const run = await runCli(["companies", "funding", "--id", bad]);
      expect(run.exitCode).toBe(64);
      expect(run.requests).toHaveLength(0);
    }
  });

  test("an id no listed company has passes the API's own code through", async () => {
    const run = await runCli(["companies", "get", "--id", "999999"], {
      status: 404,
      body: { error: "Company with platformId 999999 not found", code: "COMPANY_NOT_FOUND" },
    });
    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("COMPANY_NOT_FOUND (HTTP 404)");
  });

  test("help lists the option on each single-company command", async () => {
    for (const command of ["get", "charts", "funding", "prices"]) {
      const run = await runCli(["companies", command, "--help"]);
      expect(run.stdout + run.stderr).toContain("--id <platformId>");
    }
  });
});

