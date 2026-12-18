import { useWindowDimensions } from 'react-native';

export const SIDEBAR_WIDTH = 230;
const SIDEBAR_FROM = 1000;

/** Wide windows show the categories sidebar permanently; `width` is what is left for the page. */
export function useLayout() {
  const { width } = useWindowDimensions();
  const sidebar = width >= SIDEBAR_FROM;
  return { sidebar, width: sidebar ? width - SIDEBAR_WIDTH : width };
}
