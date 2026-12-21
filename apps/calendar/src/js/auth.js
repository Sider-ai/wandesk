/**
 * Thin wrapper over `wandesk.auth`. All calls are defensive so a missing or
 * partially-loaded WanDesk SDK degrades gracefully instead of throwing.
 */
function api() {
  return typeof wandesk !== 'undefined' && wandesk.auth ? wandesk.auth : null;
}

export async function getUser() {
  try {
    return await api().getUser();
  } catch {
    return null;
  }
}

export async function requestUserEmail() {
  return (await getUser())?.email || null;
}

/** Best-effort display initial for the avatar. */
export function userInitial(user) {
  const name = (user && (user.username || user.email)) || '?';
  return name.trim().charAt(0).toUpperCase() || '?';
}
