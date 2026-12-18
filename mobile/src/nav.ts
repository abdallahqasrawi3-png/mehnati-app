import { createNavigationContainerRef } from '@react-navigation/native';

/** Lets parts outside the screens (sidebar, order and rating sheets) open pages. */
export const navRef = createNavigationContainerRef<any>();

export function go(name: string, params?: object) {
  if (navRef.isReady()) (navRef as any).navigate(name, params);
}
