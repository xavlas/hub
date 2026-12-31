// The shared components with logic: the three states of a read, the read and write hooks, the controls that hold
// a choice, the link words of a row.
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { KanopaiError } from "../../src/mcp/client.ts";
import { type Loaded, useAction, useLoad } from "../../src/tower/api/hooks.ts";
import { Await } from "../../src/tower/ui/Await.tsx";
import { FilterChip, LinkMeta, Segmented, Tag } from "../../src/tower/ui/controls.tsx";
import { StatTile } from "../../src/tower/ui/panels.tsx";

const state = <T,>(s: Partial<Loaded<T>>): Loaded<T> => ({
  data: undefined,
  error: undefined,
  loading: false,
  reload: () => {},
  ...s,
});

describe("Await", () => {
  it("draws the loading line, then the data", () => {
    const { rerender } = render(<Await state={state<string[]>({ loading: true })}>{(d) => d.join(",")}</Await>);
    expect(screen.getByRole("status")).toHaveTextContent("Lecture du hub…");
    rerender(<Await state={state({ data: ["a", "b"] })}>{(d) => d.join(",")}</Await>);
    expect(screen.getByText("a,b")).toBeInTheDocument();
  });

  it("keeps the data shown while it is read again", () => {
    render(<Await state={state({ data: ["a"], loading: true })}>{(d) => d.join(",")}</Await>);
    expect(screen.getByText("a")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says the error in French with the hub's message, and retries", async () => {
    const reload = vi.fn();
    const error = new KanopaiError("FORBIDDEN", "only the referent creates keys", "", 403);
    render(<Await state={state<string>({ error, reload })}>{(d) => d}</Await>);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Cette clé n'y a pas droit.");
    expect(alert).toHaveTextContent("FORBIDDEN · only the referent creates keys");
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it("draws the screen's sentence for an empty read", () => {
    render(
      <Await state={state({ data: [] as string[] })} isEmpty={(d) => d.length === 0} empty="Aucune vue écrite.">
        {(d) => d.join(",")}
      </Await>,
    );
    expect(screen.getByText("Aucune vue écrite.")).toBeInTheDocument();
  });
});

describe("useLoad and useAction", () => {
  it("reads when the key is known, again on reload, and aborts a read that is no longer wanted", async () => {
    const signals: AbortSignal[] = [];
    let n = 0;
    const load = (signal: AbortSignal) => {
      signals.push(signal);
      return Promise.resolve(++n);
    };
    const { result, rerender } = renderHook(({ k }: { k: string | null }) => useLoad(load, k), {
      initialProps: { k: null as string | null },
    });
    expect(result.current).toMatchObject({ loading: false, data: undefined });
    rerender({ k: "a" });
    await waitFor(() => expect(result.current.data).toBe(1));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.data).toBe(2));
    rerender({ k: "b" });
    await waitFor(() => expect(result.current.data).toBe(3));
    expect(signals.slice(0, 2).every((s) => s.aborted)).toBe(true);
  });

  it("keeps a read's failure as a KanopaiError", async () => {
    const { result } = renderHook(() => useLoad(() => Promise.reject(new Error("boom")), "k"));
    await waitFor(() => expect(result.current.error?.code).toBe("INTERNAL"));
    expect(result.current.error?.message).toBe("boom");
  });

  it("is busy while a write runs and keeps its error until the next run", async () => {
    let fail = true;
    const { result } = renderHook(() =>
      useAction(async (name: string) => {
        if (fail) throw new KanopaiError("CONFLICT", `${name} taken`, "", 409);
        return name;
      }),
    );
    let out: string | undefined;
    await act(async () => {
      out = await result.current.run("reader");
    });
    expect(out).toBeUndefined();
    expect(result.current.error?.code).toBe("CONFLICT");
    fail = false;
    await act(async () => {
      out = await result.current.run("reader");
    });
    expect(out).toBe("reader");
    expect(result.current.error).toBeUndefined();
    expect(result.current.busy).toBe(false);
  });
});

describe("controls", () => {
  function Depth({ disabled = false }: { disabled?: boolean }) {
    const [v, setV] = useState<1 | 2 | 3>(1);
    return (
      <Segmented
        label="Profondeur"
        value={v}
        onChange={setV}
        disabled={disabled}
        options={[
          { value: 1, label: "1" },
          { value: 2, label: "2" },
          { value: 3, label: "3" },
        ]}
      />
    );
  }

  it("presses one segment at a time", async () => {
    render(<Depth />);
    const group = screen.getByRole("group", { name: "Profondeur" });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "2" }));
    expect(screen.getByRole("button", { name: "2" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "1" })).toHaveAttribute("aria-pressed", "false");
  });

  it("does nothing when disabled", async () => {
    render(<Depth disabled />);
    await userEvent.click(screen.getByRole("button", { name: "3" }));
    expect(screen.getByRole("button", { name: "1" })).toHaveAttribute("aria-pressed", "true");
  });

  it("strikes a filter that is off", async () => {
    const onToggle = vi.fn();
    const { rerender } = render(<FilterChip label="route" count={38} on onToggle={onToggle} />);
    const chip = screen.getByRole("button", { name: /^route\s*38$/ });
    expect(chip).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(chip);
    expect(onToggle).toHaveBeenCalledOnce();
    rerender(<FilterChip label="route" count={38} on={false} onToggle={onToggle} />);
    expect(chip).toHaveAttribute("aria-pressed", "false");
    expect(chip).toHaveStyle({ textDecoration: "line-through" });
  });

  it("says the link words once each, and the level only when it is a hypothesis", () => {
    const { container, rerender } = render(
      <LinkMeta links={["calls_remote", "calls_ajax", "queue"]} level="asserted" />,
    );
    expect(container).toHaveTextContent(/^appel · file$/);
    rerender(<LinkMeta links={["calls_remote"]} level="hypothesis" />);
    expect(container).toHaveTextContent(/^appel · hypothèse$/);
    expect(screen.getByText("hypothèse")).toHaveStyle({ color: "#be4d00" });
  });

  it("draws partiel dashed, and an alert count in red only above zero", () => {
    render(
      <>
        <Tag partial>partiel</Tag>
        <StatTile value={4} label="lues en partie" alert />
        <StatTile value={0} label="boucle" alert />
      </>,
    );
    expect(screen.getByText("partiel")).toHaveStyle({ border: "1px dashed #b9c3da" });
    expect(screen.getByText("4")).toHaveStyle({ color: "#e9041e" });
    expect(screen.getByText("0")).toHaveStyle({ color: "#121a38" });
  });
});
