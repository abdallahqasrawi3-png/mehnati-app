import React, { createContext, ReactNode, useContext, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { imageUrl } from './api/client';
import { useToast } from './feedback';
import { go } from './nav';
import { colors, radius, space } from './theme';
import { Button, ROW, T, Thumb } from './ui';

export const COMPARE_MAX = 3;
export type CompareKind = 'offers' | 'materials';
type Item = { id: number; title: string; images: { image: string }[] };
type Picked = { id: number; title: string; image?: string };

type State = {
  picked: Record<CompareKind, Picked[]>;
  toggle: (kind: CompareKind, item: Item) => void;
  remove: (kind: CompareKind, id: number) => void;
  /** New comparison between a product and one of its competitors. */
  start: (a: Item, b: Item) => void;
  clear: (kind: CompareKind) => void;
};
const Ctx = createContext<State>(null as any);
export const useCompare = () => useContext(Ctx);

const slot = (x: Item): Picked => ({ id: x.id, title: x.title, image: x.images[0]?.image });

/** The comparison basket: up to three products, kept while moving between categories and pages. */
export function CompareProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [picked, setPicked] = useState<State['picked']>({ offers: [], materials: [] });
  const set = (kind: CompareKind, list: Picked[]) => setPicked({ ...picked, [kind]: list });
  const remove: State['remove'] = (kind, id) => set(kind, picked[kind].filter((x) => x.id !== id));
  const toggle: State['toggle'] = (kind, item) => {
    const list = picked[kind];
    if (list.some((x) => x.id === item.id)) remove(kind, item.id);
    else if (list.length >= COMPARE_MAX) toast('المقارنة بين 3 فقط. أزل واحدًا لتضيف غيره.', 'info');
    else set(kind, [...list, slot(item)]);
  };
  return (
    <Ctx.Provider value={{ picked, toggle, remove, start: (a, b) => set('offers', [slot(a), slot(b)]), clear: (kind) => set(kind, []) }}>
      {children}
    </Ctx.Provider>
  );
}

/** Floating bar with the three slots. */
export function CompareBar({ kind }: { kind: CompareKind }) {
  const { picked, remove, clear } = useCompare();
  const list = picked[kind];
  if (!list.length) return null;
  const hint = list.length < 2 ? 'اختر 3 للمقارنة بينهم' : list.length < COMPARE_MAX ? 'أضف الثالث أو قارن الآن' : 'جاهز للمقارنة';
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', bottom: 12, left: 12, right: 12, alignItems: 'center' }}>
      <View style={{ backgroundColor: colors.primaryDark, borderRadius: radius.lg, padding: space.sm, flexDirection: ROW, gap: space.sm, alignItems: 'center', maxWidth: 560, width: '100%' }}>
        {Array.from({ length: COMPARE_MAX }, (_, i) => list[i]).map((x, i) => (x ? (
          <Pressable key={x.id} onPress={() => remove(kind, x.id)} accessibilityRole="button" accessibilityLabel={`إزالة ${x.title} من المقارنة`}>
            <Thumb uri={imageUrl(x.image)} size={42} />
            <View style={{ position: 'absolute', top: -5, left: -5, backgroundColor: '#fff', borderRadius: 9 }}>
              <Ionicons name="close-circle" size={18} color={colors.danger} />
            </View>
          </Pressable>
        ) : (
          <View key={`empty${i}`} style={{ width: 42, height: 42, borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.goldSoft, alignItems: 'center', justifyContent: 'center' }}>
            <T size={14} color={colors.goldSoft} center>{i + 1}</T>
          </View>
        )))}
        <T color="#fff" size={12} style={{ flex: 1 }} numberOfLines={2}>{hint}</T>
        <Button small variant="gold" title="قارن" disabled={list.length < 2} onPress={() => go('Compare', { kind, ids: list.map((x) => x.id).join(',') })} />
        <Pressable onPress={() => clear(kind)} hitSlop={8} accessibilityRole="button" accessibilityLabel="مسح المقارنة">
          <Ionicons name="trash-outline" size={20} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
}
