import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Graph, { EDGE_COLORS, nodeColor, nodeRelations, relationshipLegend } from "../components/Graph";

test("the legend counts visible relationships relative to the selected character", () => {
  const nodes = [{ id: "Thor" }, { id: "Loki" }, { id: "Avengers", kind: "team" }];
  const edges = [{ a: "Thor", b: "Loki", kind: "family" }, { a: "Thor", b: "Loki", kind: "enemy" },
    { a: "Thor", b: "Avengers", kind: "team" }, { a: "Thor", b: "Missing", kind: "enemy" }];
  expect(relationshipLegend(nodes, edges, "Thor")).toEqual({ enemy: 1, team: 1, family: 1 });
  expect(relationshipLegend(nodes, edges, "Loki")).toEqual({ enemy: 1, family: 1 });
  expect(nodeRelations(nodes[1], edges, "Thor")).toEqual(["enemy", "family"]);
  expect(nodeColor(nodes[2], [], "Loki")).toBe("#94a3b8");
});

test("node colors describe their relationship to focus rather than entity type", () => {
  const node = { id: "Loki", kind: "character" };
  expect(nodeColor(node, [{ a: "Thor", b: "Loki", kind: "family" }], "Thor")).toBe(EDGE_COLORS.family);
  expect(nodeColor(node, [], "Loki")).toBe("#f2f2f4");
  expect(nodeColor(node, [], "Thor")).toBe("#94a3b8");
});

test("a stale neighbourhood response cannot replace the newly selected identity", async () => {
  window.matchMedia = () => ({ matches: true });
  const pending = {};
  global.fetch = jest.fn((url) => new Promise((resolve) => { pending[new URL(url, "http://x").searchParams.get("node")] = resolve; }));
  const view = render(<Graph center="Old" />);
  view.rerender(<Graph center="New" />);
  pending.New({ ok: true, json: async () => ({ nodes: [{ id: "New", label: "New", kind: "character" }], edges: [] }) });
  await screen.findByRole("button", { name: /New, character/ });
  await act(async () => pending.Old({ ok: true, json: async () => ({ nodes: [{ id: "Old", label: "Old", kind: "character" }], edges: [] }) }));
  await waitFor(() => expect(screen.queryByRole("button", { name: /Old, character/ })).not.toBeInTheDocument());
});

const doom = (n) => ({ id: `Victor von Doom (Earth-${n})`, kind: "character", label: "Doctor Doom", reality: `Earth-${n}`, appearances: 100 - n });

test("search lists every match across realities and pages in the rest", async () => {
  window.matchMedia = () => ({ matches: true });
  const searches = [];
  global.fetch = jest.fn(async (url) => {
    if (url.includes("/graph/neighbourhood")) return { ok: true, json: async () => ({ center: "Thanos (Earth-616)", nodes: [], edges: [] }) };
    const qs = new URL(url, "http://x").searchParams;
    searches.push(Object.fromEntries(qs));
    const offset = Number(qs.get("offset") || 0);
    const items = offset ? [doom(41), doom(42)] : Array.from({ length: 40 }, (_, i) => doom(i + 1));
    return { ok: true, json: async () => ({ items, total: 42, offset }) };
  });
  render(<Graph center="Thanos (Earth-616)" />);
  await userEvent.type(screen.getByPlaceholderText("Find a character..."), "doom");
  expect(await screen.findByText("42 matches across all realities")).toBeInTheDocument();
  expect(searches[0]).toMatchObject({ q: "doom", kinds: "character,team,organization,event", limit: "40" });
  const matches = () => within(screen.getByRole("group", { name: "Matches across all realities" })).getAllByRole("button", { name: /Doctor Doom/ });
  expect(matches()).toHaveLength(40);
  await userEvent.click(screen.getByRole("button", { name: "Show more (2 left)" }));
  await waitFor(() => expect(matches()).toHaveLength(42));
  expect(searches.at(-1)).toMatchObject({ offset: "40" });
});
