import { useSyncExternalStore } from 'react';
import { getUpdateState, subscribeUpdate } from './update-store';

export function useUpdateState() {
  return useSyncExternalStore(subscribeUpdate, getUpdateState);
}
