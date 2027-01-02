import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { MultiplayerLobby } from "@/pages/ScoreRoomFlow";

const { loadRoom, watchRoom, watchRoomPresence } = vi.hoisted(() => ({
  loadRoom: vi.fn(), watchRoom: vi.fn(), watchRoomPresence: vi.fn(),
}));
vi.mock("@/scoreroom/api", () => ({
  loadRoom,
  watchRoom,
  watchRoomPresence,
  listRooms: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { user_id: "member" }, loading: false }) }));
vi.mock("@/luxury/LuxuryThemeProvider", () => ({ useLuxuryTheme: () => ({ isDark: false, setTheme: vi.fn() }) }));
vi.mock("@/hooks/use-seo", () => ({ useSeo: vi.fn() }));
vi.mock("@/scoreroom/passport-api", () => ({
  usePassportRoster: () => ({ data: undefined }),
  usePassport: () => ({ isPending: false }),
}));

it("coalesces live changes, refreshes on reconnect and aborts work on exit", async () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const removeChannel = vi.fn();
  const removePresence = vi.fn();
  let finish!: () => void;
  loadRoom.mockImplementation(() => new Promise(resolve => {
    finish = () => resolve({
      room: {
        id: "match",
        name: "Tuesday Match",
        status: "lobby",
        code: "ABC123",
        team_size: 2,
        is_public: true,
        max_overs: 6,
        team_a: "Boundary Breakers",
        team_b: "Cricket Commanders",
      },
      players: [{ id: "p", user_id: "member", display_name: "Member", team: 1, ready: false, is_captain: false }],
      deliveries: [],
    });
  }));
  watchRoom.mockResolvedValue(removeChannel);
  watchRoomPresence.mockResolvedValue(removePresence);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    await act(async () => root.render(
      <MemoryRouter initialEntries={["/score-room/match"]}>
        <Routes><Route path="/score-room/:id" element={<MultiplayerLobby />} /></Routes>
      </MemoryRouter>,
    ));
    expect(watchRoom).not.toHaveBeenCalled();
    expect(loadRoom.mock.calls[0][0]).toBe("match");
    await act(async () => finish());
    expect(watchRoom).toHaveBeenCalledTimes(1);
    const [id, change, status] = watchRoom.mock.calls[0];
    expect(id).toBe("match");
    expect(watchRoomPresence).toHaveBeenCalledTimes(1);
    await act(async () => {
      status("SUBSCRIBED");
      change(); change(); change();
    });
    expect(loadRoom).toHaveBeenCalledTimes(2);
    await act(async () => finish());
    expect(loadRoom).toHaveBeenCalledTimes(3);
    await act(async () => finish());
    expect(container.textContent).toContain("Tuesday Match");
    expect(container.textContent).toContain("Live sync");
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(loadRoom).toHaveBeenCalledTimes(3);
    await act(async () => {
      status("CHANNEL_ERROR");
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(loadRoom).toHaveBeenCalledTimes(4);
    expect(container.textContent).toContain("Reconnecting");
    await act(async () => {
      online.mockReturnValue(false);
      window.dispatchEvent(new Event("offline"));
    });
    expect(container.textContent).toContain("Disconnected");
    expect(container.textContent).toContain("Tuesday Match");
    await act(async () => {
      online.mockReturnValue(true);
      window.dispatchEvent(new Event("online"));
    });
    expect(container.textContent).toContain("Reconnecting");
    await act(async () => finish());
    expect(loadRoom).toHaveBeenCalledTimes(5);
    await act(async () => status("SUBSCRIBED"));
    expect(container.textContent).toContain("Live sync");
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
  expect(removeChannel).toHaveBeenCalledTimes(1);
  expect(signalFrom(watchRoom.mock.calls[0], 3).aborted).toBe(true);
  expect(removePresence).toHaveBeenCalledTimes(2);
  expect(watchRoomPresence.mock.calls.every((call) => signalFrom(call, 5).aborted)).toBe(true);
});

function signalFrom(call: unknown[], index: number) {
  return call[index] as AbortSignal;
}
