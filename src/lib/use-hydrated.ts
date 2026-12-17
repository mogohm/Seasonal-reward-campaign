'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
/**
 * false during server render and until React has hydrated the page. Forms keep their submit button disabled
 * until then, so a tap before hydration can never trigger a native form submission (which would put the
 * field values in the URL).
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
