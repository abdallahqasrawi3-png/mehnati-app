import React, { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { SIDEBAR_WIDTH, useLayout } from './layout';
import { go, navRef } from './nav';
import { CATEGORY_ICONS, useRefData } from './refdata';
import { colors, radius, shadow, space } from './theme';
import { Row, ROW, T } from './ui';

const Ctx = createContext<{ open: () => void }>({ open: () => {} });

/** Pages with their own full-width design. */
const WITHOUT_SIDEBAR = ['Login', 'Register', 'ForgotPassword', 'ResetPassword'];

function useCurrentRoute() {
  const [route, setRoute] = useState<any>(null);
  useEffect(() => {
    const update = () => setRoute(navRef.isReady() ? navRef.getCurrentRoute() ?? null : null);
    const offs = [navRef.addListener('state', update), navRef.addListener('ready' as any, update)];
    update();
    return () => offs.forEach((off) => off());
  }, []);
  return route;
}

function Item({ icon, label, active, onPress }: { icon: string; label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!active }}
      style={({ pressed }) => ({ borderRadius: radius.pill, paddingHorizontal: 6, paddingVertical: 5, opacity: pressed ? 0.7 : 1, borderWidth: 1, borderColor: active ? colors.gold : 'transparent', backgroundColor: active ? colors.goldSoft : 'transparent' })}>
      <Row gap={space.md}>
        <View style={{ width: 34, height: 34, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? colors.primary : colors.primarySoft }}>
          <Ionicons name={icon as any} size={17} color={active ? colors.white : colors.primary} />
        </View>
        <T size={14} weight={active ? 'bold' : 'semibold'} color={active ? colors.primaryDark : colors.text} numberOfLines={1} style={{ flex: 1 }}>{label}</T>
      </Row>
    </Pressable>
  );
}

function Heading({ text }: { text: string }) {
  return (
    <Row style={{ paddingHorizontal: 6, marginTop: space.lg, marginBottom: 6 }}>
      <View style={{ width: 4, height: 16, borderRadius: radius.pill, backgroundColor: colors.gold }} />
      <T size={13} weight="bold" color={colors.primaryDark}>{text}</T>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
    </Row>
  );
}

function Categories({ onPick }: { onPick?: () => void }) {
  const { offerCategories, materialCategories, error } = useRefData();
  const route = useCurrentRoute();
  const open = (name: string, params?: object) => () => {
    onPick?.();
    go(name, params);
  };
  const at = (screen: string, id: number | null) => route?.name === screen && Number(route?.params?.category ?? 0) === (id ?? 0);
  const search = (category: number | null) => open('Main', { screen: 'Search', params: { category, q: '' } });
  const materials = (category: number | null) => open('Main', { screen: 'Materials', params: { category } });
  return (
    <ScrollView contentContainerStyle={{ padding: space.md, paddingTop: 0, paddingBottom: space.xl, gap: 4 }}>
      <Heading text="المنتجات والخدمات" />
      <Item icon="apps-outline" label="كل الأصناف" active={at('Search', null)} onPress={search(null)} />
      {offerCategories.map((c) => (
        <Item key={c.id} icon={CATEGORY_ICONS[c.name] ?? 'pricetag-outline'} label={c.name} active={at('Search', c.id)} onPress={search(c.id)} />
      ))}
      <Heading text="المواد الخام" />
      <Item icon="layers-outline" label="كل المواد" active={at('Materials', null)} onPress={materials(null)} />
      {materialCategories.map((c) => (
        <Item key={c.id} icon={CATEGORY_ICONS[c.name] ?? 'cube-outline'} label={c.name} active={at('Materials', c.id)} onPress={materials(c.id)} />
      ))}
      <Heading text="على أرض الواقع" />
      <Item icon="storefront-outline" label="نقاط البيع والبازارات" active={route?.name === 'SalePoints'} onPress={open('SalePoints')} />
      {error ? <T size={12} color={colors.danger} style={{ padding: space.sm }}>{error}</T> : null}
    </ScrollView>
  );
}

/** Opens the categories menu on phones. Wide windows already show it. */
export function MenuButton({ color = '#fff' }: { color?: string }) {
  const { open } = useContext(Ctx);
  const { sidebar } = useLayout();
  if (sidebar) return null;
  return (
    <Pressable onPress={open} hitSlop={10} accessibilityRole="button" accessibilityLabel="قائمة الأصناف" style={{ paddingHorizontal: space.sm }}>
      <Ionicons name="menu" size={26} color={color} />
    </Pressable>
  );
}

export function SidebarLayout({ children }: { children: ReactNode }) {
  const { sidebar } = useLayout();
  const insets = useSafeAreaInsets();
  const [shown, setShown] = useState(false);
  const route = useCurrentRoute();
  const value = useMemo(() => ({ open: () => setShown(true) }), []);
  const permanent = sidebar && !WITHOUT_SIDEBAR.includes(route?.name ?? '');
  return (
    <Ctx.Provider value={value}>
      <View style={{ flex: 1, flexDirection: ROW }}>
        {permanent ? (
          <View style={{ width: SIDEBAR_WIDTH, backgroundColor: colors.bg, padding: 10 }}>
            <View style={{ flex: 1, backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, ...shadow }}>
              <Categories />
            </View>
          </View>
        ) : null}
        <View style={{ flex: 1 }}>{children}</View>
      </View>
      <Modal visible={shown && !sidebar} transparent animationType="fade" onRequestClose={() => setShown(false)}>
        <View style={{ flex: 1, flexDirection: ROW }}>
          <View style={{ width: 270, maxWidth: '80%', backgroundColor: colors.white, paddingTop: insets.top }}>
            <Row style={{ justifyContent: 'space-between', padding: space.md, borderBottomWidth: 1, borderColor: colors.border }}>
              <T weight="bold" size={17}>الأصناف</T>
              <Pressable onPress={() => setShown(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="إغلاق القائمة">
                <Ionicons name="close" size={24} color={colors.text} />
              </Pressable>
            </Row>
            <Categories onPick={() => setShown(false)} />
          </View>
          <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={() => setShown(false)} accessibilityLabel="إغلاق القائمة" />
        </View>
      </Modal>
    </Ctx.Provider>
  );
}
