import { toast } from 'sonner';

type PendingJoin = { code: string; name: string; team: number };
const pendingJoinKey = 'playturf.scoreroom.pending-join';

export function rememberInviteJoin(join: PendingJoin) {
  try {
    sessionStorage.setItem(pendingJoinKey, JSON.stringify(join));
  } catch {
    // The player can confirm their team on the join page after signing in.
  }
}

export function takeInviteJoin(code: string): PendingJoin | null {
  try {
    const stored = sessionStorage.getItem(pendingJoinKey);
    sessionStorage.removeItem(pendingJoinKey);
    const join = stored ? JSON.parse(stored) : null;
    return join?.code === code && typeof join.name === 'string' && [0, 1, 2].includes(join.team) ? join : null;
  } catch {
    return null;
  }
}

export async function copyInvite(value: string, confirmation: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(confirmation);
  } catch {
    toast.error('Clipboard unavailable. Share the room code instead.');
  }
}
