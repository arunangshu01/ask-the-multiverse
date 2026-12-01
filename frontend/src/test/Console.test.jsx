import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Console from "../components/Console";

const EVENTS = [
  { type: "step", id: "resolve", label: "Resolving names across realities", status: "running" },
  { type: "step", id: "resolve", status: "done", detail: "thanos -> Thanos (Earth-616)", entities: ["Thanos (Earth-616)", "Galan (Earth-616)"] },
  { type: "step", id: "plan", label: "Planning the query", status: "running" },
  { type: "step", id: "plan", status: "done", detail: "planner: groq", plan: { tool: "fought_both", args: { a: "Thanos", b: "Galactus" } } },
  { type: "query", sql: "WITH opp_a AS (SELECT ... FROM appearances ...)", tool: "fought_both", rows: 1 },
  { type: "graph", nodes: ["Thanos (Earth-616)", "Galan (Earth-616)"], edges: [], kind: "enemy" },
  { type: "answer", text: "Characters who opposed both:\n- **Silver Surfer (Norrin Radd, Earth-616)** - 25 stories", grounded: true },
  { type: "citations", items: [{ label: "Marvel Database: Annihilation Vol 1 1", url: "https://marvel.fandom.com/wiki/Annihilation_Vol_1_1" }] },
  { type: "done", ok: true },
];

test("asks with themed progress and source links without exposing planner diagnostics", async () => {
  window.matchMedia = () => ({ matches: true }); // reduced motion: no typing delay
  const graphs = [];
  global.fetch = jest.fn(async (url, opts) => {
    if (url.endsWith("/ask/meta")) return { ok: true, json: async () => ({ llm: true, examples: ["Who has fought both Thanos and Galactus?"] }) };
    expect(JSON.parse(opts.body)).toEqual({ question: "Who has fought both Thanos and Galactus?", context: [] });
    return { ok: true, text: async () => EVENTS.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") };
  });
  render(<Console onGraph={(g) => graphs.push(g)} />);
  await userEvent.click(await screen.findByRole("button", { name: "Who has fought both Thanos and Galactus?" }));
  expect(await screen.findByText("Silver Surfer (Norrin Radd, Earth-616)")).toBeInTheDocument();
  expect(screen.getByText("Answers with sources")).toBeInTheDocument();
  expect(screen.getByText("Searching the Multiverse")).toBeInTheDocument();
  expect(screen.getByText("Connecting across dimensions")).toBeInTheDocument();
  expect(screen.queryByText(/planner: groq|FROM appearances|Query plan|LLM planner/)).not.toBeInTheDocument();
  const sources = screen.getByLabelText("Sources");
  expect(within(sources).getByRole("link")).toHaveAttribute("href", "https://marvel.fandom.com/wiki/Annihilation_Vol_1_1");
  await waitFor(() => expect(graphs[0].kind).toBe("enemy"));
});

test("sends the previously resolved entities as context on the next question", async () => {
  window.matchMedia = () => ({ matches: true });
  const bodies = [];
  global.fetch = jest.fn(async (url, opts) => {
    if (url.endsWith("/ask/meta")) return { ok: true, json: async () => ({ llm: false, examples: [] }) };
    bodies.push(JSON.parse(opts.body));
    return { ok: true, text: async () => EVENTS.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") };
  });
  render(<Console />);
  const input = screen.getByLabelText("Ask the multiverse");
  await userEvent.type(input, "Tell me about Thanos{enter}");
  await screen.findByText(/Silver Surfer/);
  await userEvent.type(input, "who are his enemies?{enter}");
  await waitFor(() => expect(bodies[1]).toEqual({
    question: "who are his enemies?",
    context: ["Thanos (Earth-616)", "Galan (Earth-616)"],
    history: ["Tell me about Thanos"],
  }));
});

test("offers clickable suggestions when the console cannot map the question", async () => {
  window.matchMedia = () => ({ matches: true });
  const bodies = [];
  global.fetch = jest.fn(async (url, opts) => {
    if (url.endsWith("/ask/meta")) return { ok: true, json: async () => ({ llm: false, examples: [] }) };
    bodies.push(JSON.parse(opts.body));
    const evs = bodies.length === 1
      ? [
          { type: "step", id: "resolve", label: "Resolving names across realities", status: "running" },
          { type: "step", id: "resolve", status: "done", detail: "no known names", entities: [] },
          { type: "step", id: "plan", label: "Planning the query", status: "running" },
          { type: "step", id: "plan", status: "done", detail: "planner: rules" },
          { type: "answer", text: "I can't map that question onto the data I have.", grounded: false },
          { type: "suggestions", items: ["Are Thor and Loki enemies?"] },
          { type: "done", ok: false },
        ]
      : EVENTS;
    return { ok: true, text: async () => evs.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") };
  });
  render(<Console />);
  await userEvent.type(screen.getByLabelText("Ask the multiverse"), "favourite colour?{enter}");
  await userEvent.click(await screen.findByRole("button", { name: "Are Thor and Loki enemies?" }));
  await waitFor(() => expect(bodies[1]?.question).toBe("Are Thor and Loki enemies?"));
});

test("shows the rate-limit message from the API", async () => {
  global.fetch = jest.fn(async (url) => (url.endsWith("/ask/meta")
    ? { ok: true, json: async () => ({ llm: false, examples: [] }) }
    : { ok: false, status: 429, statusText: "Too Many Requests", json: async () => ({ detail: "You're asking faster than the console allows." }) }));
  render(<Console />);
  await userEvent.type(screen.getByLabelText("Ask the multiverse"), "How many realities exist?{enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("asking faster");
});
