import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { shouldPlayIntro } from "../components/Intro";

const STATS = {
  total: 3, by_medium: { Comics: 2, Film: 1 }, by_kind: { numbered: 2, dimension: 1 }, by_status: { existing: 3 },
  by_type: { diverged: 1 }, listed: 2, with_page: 3, places: 0, wikidata_linked: 1, issues: 0,
  synced_at: "2026-11-21T00:00:00+00:00",
};
const ITEMS = [
  { id: "Earth-616", name: "Earth-616", kind: "numbered", types: [], status: "existing", medium: "Comics",
    first_appearance: "Marvel Comics Vol 1 1", first_year: 1939, description: "The primary continuity." },
  { id: "Earth-199999", name: "Marvel Cinematic Universe", kind: "numbered", types: [], status: "existing",
    medium: "Film", first_appearance: "Iron Man (film)", first_year: 2008, description: "The MCU." },
];
const DETAIL = {
  ...ITEMS[1], aliases: ["MCU"], creators: ["Jon Favreau"], parents: [], destroyed_by: [], children: [],
  related: [], places: [], places_total: 0, listing_kind: "numbered", medium_format: "feature film",
  medium_source: "first appearance (Film Template)", year_source: "wiki debut category",
  description_shortened: true, description_source: "page",
  sources: [{ label: "Marvel Database: Earth-199999", url: "https://marvel.fandom.com/wiki/Earth-199999",
    permalink: "https://marvel.fandom.com/wiki/Earth-199999?oldid=5" }],
};

let calls;
beforeEach(() => {
  calls = [];
  localStorage.setItem("atm.intro.seen", "1");
  window.matchMedia = jest.fn((query) => ({ matches: query === "(prefers-reduced-motion: reduce)" }));
  window.history.pushState(null, "", "/");
  global.fetch = jest.fn(async (url) => {
    calls.push(url);
    const body = url.includes("/stats") ? STATS
      : url.includes("/ask/meta") ? { llm: false, examples: ["How many realities exist?"] }
        : url.includes("/credits") ? { sources: [] }
          : url.includes("/characters") ? { total: 0, items: [] }
            : url.includes("/realities/") ? DETAIL
              : url.includes("/realities") ? { total: 2, items: ITEMS, facets: { medium: { Comics: 1, Film: 1 } } }
                : {};
    return { ok: true, json: async () => body };
  });
});

test("the opening replays on a fresh load, not internal navigation, and supports Skip and Escape", async () => {
  window.matchMedia = jest.fn(() => ({ matches: false }));
  jest.useFakeTimers();
  try {
    const first = render(<App />);
    expect(screen.getByRole("dialog", { name: "Opening sequence" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /SKIP/ }));
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(screen.queryByRole("dialog", { name: "Opening sequence" })).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("banner")).getByRole("link", { name: "Credits" }));
    expect(window.location.pathname).toBe("/credits");
    expect(screen.queryByRole("dialog", { name: "Opening sequence" })).not.toBeInTheDocument();
    first.unmount();
    render(<App />);
    expect(screen.getByRole("dialog", { name: "Opening sequence" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(screen.queryByRole("dialog", { name: "Opening sequence" })).not.toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});

test("intro playback respects reduced motion and preview controls regardless of the legacy seen flag", () => {
  expect(shouldPlayIntro()).toBe(false);
  window.matchMedia = jest.fn(() => ({ matches: false }));
  expect(shouldPlayIntro()).toBe(true);
  window.history.replaceState(null, "", "/?static");
  expect(shouldPlayIntro()).toBe(false);
  window.history.replaceState(null, "", "/?intro");
  expect(shouldPlayIntro()).toBe(true);
  window.history.replaceState(null, "", "/?introAt=4.2");
  expect(shouldPlayIntro()).toBe(true);
});

test("renders real counts, the index and the required footer", async () => {
  render(<App />);
  expect(await screen.findByText("Earth-199999")).toBeInTheDocument();
  expect(screen.getByText("2 entries match")).toBeInTheDocument();
  expect(screen.getByText(/Not affiliated with or endorsed by Marvel or Disney/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "CC BY-SA 3.0" })).toHaveAttribute("href", "https://creativecommons.org/licenses/by-sa/3.0/");
  expect(calls.every((u) => u.startsWith("/multiverse/api/v1/"))).toBe(true);
});

test("a tab filters by medium and opening a tile shows the panel with sources", async () => {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByText("Earth-199999");
  await user.click(screen.getByRole("button", { name: "Studios" }));
  await waitFor(() => expect(calls.some((u) => u.includes("medium=Film"))).toBe(true));
  expect(screen.getByRole("status", { name: "Browsing category" })).toHaveTextContent("Browsing Studios");
  expect(screen.getByRole("button", { name: "Studios" })).toHaveAttribute("aria-pressed", "true");
  expect(within(screen.getByRole("region", { name: "Featured realities" })).getByText("Featured reality - Studios")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Earth-199999, Marvel Cinematic Universe/ }));
  const dialog = await screen.findByRole("dialog");
  expect(window.location.pathname).toBe("/reality/Earth-199999");
  expect(await within(dialog).findByText("Jon Favreau")).toBeInTheDocument();
  expect(within(dialog).getByText(/Shortened from the wiki/)).toBeInTheDocument();
  expect(within(dialog).getByRole("link", { name: /Marvel Database: Earth-199999/ }))
    .toHaveAttribute("href", "https://marvel.fandom.com/wiki/Earth-199999");
  expect(within(dialog).getByRole("link", { name: "revision used" })).toHaveAttribute("href", expect.stringContaining("oldid=5"));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(window.location.pathname).toBe("/");
});

test("a ?q= link asks the Console that question once, then cleans the URL", async () => {
  window.history.pushState(null, "", "/?q=How%20many%20realities%20exist%3F");
  const bodies = [];
  const base = global.fetch;
  global.fetch = jest.fn(async (url, opts) => {
    if (url.endsWith("/ask")) {
      bodies.push(JSON.parse(opts.body));
      return { ok: true, text: async () => 'data: {"type":"answer","text":"There are 3 realities.","grounded":true}\n\n' };
    }
    return base(url, opts);
  });
  render(<App />);
  await waitFor(() => expect(bodies[0]?.question).toBe("How many realities exist?"));
  expect(window.location.search).toBe("");
  expect(await screen.findByText("There are 3 realities.")).toBeInTheDocument();
});

test("a category with no featured match never keeps the previous category's banner", async () => {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByText("Earth-199999");
  const search = screen.getByRole("searchbox", { name: /Search realities/ });
  await user.type(search, "zombie");
  await user.click(screen.getByRole("button", { name: "Television" }));
  expect(search).toHaveValue("");
  expect(screen.getByRole("status", { name: "Browsing category" })).toHaveTextContent("Browsing Television");
  expect(await screen.findByText("No featured reality in this category. Browse the index below.")).toBeInTheDocument();
  expect(screen.queryByText("Featured reality - Studios")).not.toBeInTheDocument();
});

test("search is sent to the API", async () => {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByText("Earth-199999");
  await user.type(screen.getByRole("searchbox", { name: /Search realities/ }), "zombie");
  await waitFor(() => expect(calls.some((u) => u.includes("q=zombie"))).toBe(true));
});
