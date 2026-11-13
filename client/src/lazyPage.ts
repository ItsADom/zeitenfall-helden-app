import { lazy } from 'react';
import type { ComponentType } from 'react';

// Route-level code splitting. After a redeploy the hashed chunk a stale tab asks
// for no longer exists (the server answers with index.html), so the import
// fails. One reload fetches the new index.html and the new chunk names. The
// sessionStorage flag stops a reload loop when the failure is something else
// (offline, server down): the second failure is rethrown.
const FLAG = 'helden-chunk-reload';

export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      const mod = await load();
      try {
        sessionStorage.removeItem(FLAG);
      } catch {
        /* storage unavailable: no loop guard, no harm */
      }
      return mod;
    } catch (err) {
      let schonVersucht = true;
      try {
        schonVersucht = sessionStorage.getItem(FLAG) === '1';
        if (!schonVersucht) sessionStorage.setItem(FLAG, '1');
      } catch {
        /* without storage never reload: a loop would be worse than an error */
      }
      if (!schonVersucht) {
        window.location.reload();
        // Keep React suspended while the page reloads.
        return new Promise<never>(() => {});
      }
      throw err;
    }
  });
}
