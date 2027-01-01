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

/** Cream pill row with a gold icon badge. Selected row turns deep green. */
function Item({ icon, label, active, onPress }: { icon: string; label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      style={({ pressed }) => ({
        borderRadius: radius.pill,
        paddingHorizontal: space.sm,
        paddingVertical: 6,
        marginVertical: 3,
        borderWidth: 1,
        borderColor: active ? colors.gold : colors.border,
        backgroundColor: active ? colors.primary : pressed ? colors.goldSoft : colors.card,
        opacity: pressed ? 0.85 : 1,
        ...shadow,
      })}>
      <Row gap={space.md}>
        <View
          style={{
            width: 30,
            height: 30,
            borderRadius: 15,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: active ? colors.primaryDark : colors.goldSoft,
          }}>
          <Ionicons name={icon as any} size={16} color={active ? colors.gold : colors.primary} />
        </View>
        <T size={14} weight={active ? 'bold' : 'semibold'} color={active ? colors.white : colors.text} numberOfLines={1} style={{ flex: 1 }}>
          {label}
        </T>
      </Row>
    </Pressable>
  );
}

/** Dark green header pill, like the "المنتجات والخدمات" button in the design. */
function Heading({ text, icon = 'grid-outline' }: { text: string; icon?: string }) {
  return (
    <View
      style={{
        flexDirection: ROW,
        alignItems: 'center',
        gap: space.sm,
        borderRadius: radius.pill,
        paddingHorizontal: space.md,
        paddingVertical: 9,
        marginTop: space.md,
        marginBottom: space.xs,
        backgroundColor: colors.primaryDark,
        borderWidth: 1,
        borderColor: colors.gold,
      }}>
      <Ionicons name={icon as any} size={17} color={colors.gold} />
      <T size={14} weight="bold" color={colors.white} style={{ flex: 1 }}>
        {text}
      </T>
    </View>
  );
}

function Categories({ onPick }: { onPick?: () => void }) {
  const { offerCategories, materialCategories, error } = useRefData();
  const route = useCurrentRoute();
  const open = (name: string, params?: object) => () => {
    onPick?.();
    go(name, params);
  };
  const at = (screen: string, id: number | null) =>
    route?.name === screen && Number(route?.params?.category ?? 0) === (id ?? 0);
  const search = (category: number | null) => open('Main', { screen: 'Search', params: { category, q: '' } });
  const materials = (category: number | null) => open('Main', { screen: 'Materials', params: { category } });

  return (
    <ScrollView
      style={{ backgroundColor: colors.goldSoft }}
      contentContainerStyle={{ padding: space.sm, paddingBottom: space.xl }}>
      <Heading text="المنتجات والخدمات" icon="apps-outline" />
      <Item icon="home-outline" label="كل الأصناف" active={at('Search', null)} onPress={search(null)} />
      {offerCategories.map((c) => (
        <Item
          key={c.id}
          icon={CATEGORY_ICONS[c.name] ?? 'pricetag-outline'}
          label={c.name}
          active={at('Search', c.id)}
          onPress={search(c.id)}
        />
      ))}

      <Heading text="المواد الخام" icon="leaf-outline" />
      <Item icon="layers-outline" label="كل المواد" active={at('Materials', null)} onPress={materials(null)} />
      {materialCategories.map((c) => (
        <Item
          key={c.id}
          icon={CATEGORY_ICONS[c.name] ?? 'cube-outline'}
          label={c.name}
          active={at('Materials', c.id)}
          onPress={materials(c.id)}
        />
      ))}

      <Heading text="على أرض الواقع" icon="storefront-outline" />
      <Item icon="storefront-outline" label="نقاط البيع والبازارات" active={route?.name === 'SalePoints'} onPress={open('SalePoints')} />

      {error ? (
        <T size={12} color={colors.danger} style={{ padding: space.sm }}>
          {error}
        </T>
      ) : null}
    </ScrollView>
  );
}

/** Opens the categories menu on phones. Wide windows already show it. */
export function MenuButton({ color = '#fff' }: { color?: string }) {
  const { open } = useContext(Ctx);
  const { sidebar } = useLayout();
  if (sidebar) return null;
  return (
    <Pressable
      onPress={open}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel="قائمة الأصناف"
      style={{ paddingHorizontal: space.sm }}>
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
          <View
            style={{
              width: SIDEBAR_WIDTH,
              backgroundColor: colors.goldSoft,
              borderColor: colors.gold,
              borderEndWidth: 1,
            }}>
            <Categories />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>{children}</View>
      </View>

      <Modal visible={shown && !sidebar} transparent animationType="fade" onRequestClose={() => setShown(false)}>
        <View style={{ flex: 1, flexDirection: ROW }}>
          <View style={{ width: 270, maxWidth: '80%', backgroundColor: colors.goldSoft, paddingTop: insets.top }}>
            <Row style={{ justifyContent: 'space-between', padding: space.md, borderBottomWidth: 1, borderColor: colors.gold }}>
              <T weight="bold" size={17} color={colors.primaryDark}>
                الأصناف
              </T>
              <Pressable onPress={() => setShown(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="إغلاق القائمة">
                <Ionicons name="close" size={24} color={colors.primaryDark} />
              </Pressable>
            </Row>
            <Categories onPick={() => setShown(false)} />
          </View>
          <Pressable
            style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }}
            onPress={() => setShown(false)}
            accessibilityLabel="إغلاق القائمة"
          />
        </View>
      </Modal>
    </Ctx.Provider>
  );
}
