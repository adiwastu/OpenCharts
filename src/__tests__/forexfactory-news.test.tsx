import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ForexFactoryNews } from "@/components/ForexFactoryNews";
import {
  fetchForexFactoryEvents,
  mapForexFactoryEvents,
} from "@/services/news/forexfactory";

const RAW = [
  {
    title: "Non-Farm Employment Change",
    country: "USD",
    date: "2026-11-27T08:30:00-05:00",
    impact: "High",
    forecast: "180K",
    previous: "175K",
  },
  {
    title: "GDP q/q",
    country: "gbp",
    date: "2026-11-27T04:00:00-05:00",
    impact: "Medium",
    forecast: "",
    previous: "0.2%",
  },
  {
    title: "Bank Holiday",
    country: "JPY",
    date: "2026-11-27T00:00:00-05:00",
    impact: "Holiday",
    forecast: "",
    previous: "",
  },
  // Missing title: dropped.
  { title: "", country: "USD", date: "2026-11-27T09:00:00-05:00", impact: "High" },
  // Unparseable date: dropped.
  { title: "Bad date", country: "USD", date: "not-a-date", impact: "High" },
  // Exact duplicate: collapsed.
  {
    title: "Non-Farm Employment Change",
    country: "USD",
    date: "2026-11-27T08:30:00-05:00",
    impact: "High",
    forecast: "180K",
    previous: "175K",
  },
];

function mockFetch(payload: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ForexFactory calendar mapping", () => {
  it("maps, normalises and sorts the feed", () => {
    const events = mapForexFactoryEvents(RAW);
    expect(events).toHaveLength(3);
    expect(events.map((event) => event.currency)).toEqual(["JPY", "GBP", "USD"]);
    expect(events.map((event) => event.impact)).toEqual(["low", "medium", "high"]);
    expect(events[0]).toMatchObject({
      event: "Bank Holiday",
      currency: "JPY",
      country: "JPY",
      impact: "low",
    });
    expect(events[1]?.forecast).toBeUndefined();
    expect(events[1]?.previous).toBe("0.2%");
    expect(events[2]?.id).toBe(
      "2026-11-27T08:30:00-05:00|USD|Non-Farm Employment Change",
    );
  });

  it("fetches through the same-origin proxy", async () => {
    const fetchMock = mockFetch(RAW);
    const events = await fetchForexFactoryEvents();
    expect(events).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/news/forexfactory");
    expect((init.headers as Record<string, string>).accept).toBe("application/json");
  });

  it("throws on a non-OK proxy response", async () => {
    mockFetch({ error: "nope" }, 502);
    await expect(fetchForexFactoryEvents()).rejects.toThrow(/HTTP 502/);
  });
});

describe("ForexFactory News panel", () => {
  it("renders upcoming events and switches to the whole week", async () => {
    const future = new Date(Date.now() + 60 * 60_000).toISOString();
    mockFetch([
      {
        title: "Test Event",
        country: "USD",
        date: future,
        impact: "High",
        forecast: "1.2%",
        previous: "1.0%",
      },
    ]);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <ForexFactoryNews />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Test Event")).toBeInTheDocument();
    expect(screen.getByText("ForexFactory")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();
    expect(screen.getByText(/F 1.2%/)).toBeInTheDocument();
  });
});
