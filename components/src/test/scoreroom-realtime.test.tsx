import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { MultiplayerLobby } from "@/pages/ScoreRoomFlow";

const { loadRoom, watchRoom } = vi.hoisted(() => ({ loadRoom: vi.fn(), watchRoom: vi.fn() }));
vi.mock("@/scoreroom/api", () => ({ loadRoom, watchRoom, listRooms: vi.fn(), rpc: vi.fn() }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { user_id: "member" }, loading: false }) }));
vi.mock("@/luxury/LuxuryThemeProvider", () => ({ useLuxuryTheme: () => ({ isDark: false }) }));
vi.mock("@/hooks/use-seo", () => ({ useSeo: vi.fn() }));

it("coalesces live changes, refreshes on reconnect and aborts work on exit", async () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const removeChannel = vi.fn();
  let finish!: () => void;
  loadRoom.mockImplementation(() => new Promise(resolve => {
    finish = () => resolve({ room: { id: "match", name: "Tuesday Match", status: "lobby", code: "ABC123", team_size: 2 }, players: [], deliveries: [] });
  }));
  watchRoom.mockResolvedValue(removeChannel);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    await act(async () => root.render(
      <MemoryRouter initialEntries={["/score-room/match"]}>
        <Routes><Route path="/score-room/:id" element={<MultiplayerLobby />} /></Routes>
      </MemoryRouter>,
    ));
    expect(watchRoom).toHaveBeenCalledTimes(1);
    const [id, change, status, signal] = watchRoom.mock.calls[0];
    expect(id).toBe("match");
    expect(loadRoom).toHaveBeenCalledWith(id, signal);
    await act(async () => {
      status("SUBSCRIBED");
      change(); change(); change();
    });
    expect(loadRoom).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(loadRoom).toHaveBeenCalledTimes(2);
    await act(async () => finish());
    expect(container.textContent).toContain("Tuesday Match");
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(loadRoom).toHaveBeenCalledTimes(2);
    await act(async () => {
      status("CHANNEL_ERROR");
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(loadRoom).toHaveBeenCalledTimes(3);
    await act(async () => window.dispatchEvent(new Event("online")));
    await act(async () => finish());
    expect(loadRoom).toHaveBeenCalledTimes(4);
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
  expect(removeChannel).toHaveBeenCalledTimes(1);
  expect(watchRoom.mock.calls[0][3].aborted).toBe(true);
});
