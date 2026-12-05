import { useEffect, useSyncExternalStore } from "react";
import { getUser, isLoading, refreshUser, subscribe } from "@/lib/auth";
import type { User } from "@/data/seed";

let started = false;

export function useAuth() {
  const user = useSyncExternalStore(subscribe, getUser);
  const loading = useSyncExternalStore(subscribe, isLoading);

  useEffect(() => {
    if (started) return;
    started = true;
    void refreshUser();
  }, []);

  return { user: user as User | null, loading };
}
