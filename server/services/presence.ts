interface ActiveSession {
  userId: number;
  username: string;
  namaLengkap: string;
  lastSeen: number;
}

const SESSION_TTL_MS = 90_000; // 90 seconds active window
const sessions = new Map<number, ActiveSession>();

function pruneStale(): void {
  const now = Date.now();
  for (const [key, val] of sessions.entries()) {
    if (now - val.lastSeen > SESSION_TTL_MS) {
      sessions.delete(key);
    }
  }
}

export function recordPresence(userId: number, username: string, namaLengkap: string): number {
  pruneStale();
  sessions.set(userId, {
    userId,
    username,
    namaLengkap,
    lastSeen: Date.now(),
  });
  return sessions.size;
}

export function removePresence(userId: number): void {
  sessions.delete(userId);
}

export function getOnlineUsers(): { count: number; users: Array<{ userId: number; username: string; namaLengkap: string }> } {
  pruneStale();
  const list = Array.from(sessions.values()).map((s) => ({
    userId: s.userId,
    username: s.username,
    namaLengkap: s.namaLengkap,
  }));
  return { count: list.length, users: list };
}
