import React from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError } from './api/client';
import { Me } from './api/types';
import { useAuth } from './auth';
import { useToast } from './feedback';
import { go } from './nav';
import { colors, radius, space } from './theme';
import { FORWARD_ICON, Row, T } from './ui';

export type Role = 'customer' | 'business' | 'supplier';

export const ROLES: { value: Role; label: string; text: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: 'customer', label: 'زبون', text: 'أبحث عن منتجات وخدمات وأطلبها وأقيّمها.', icon: 'bag-handle-outline' },
  { value: 'business', label: 'عامل / صاحب عمل', text: 'عندي مشروع أو خدمة، أستقبل الطلبات وأتابع مبيعاتي.', icon: 'storefront-outline' },
  { value: 'supplier', label: 'مورّد', text: 'أوفر المواد، أو أربط بين المورّد الأصلي وأصحاب الأعمال.', icon: 'business-outline' },
];

/** The question appears once, after the first sign-in. Administrators have their own dashboard. */
export const needsRole = (me: Me | null) => !!me && me.active_role === '' && !me.is_staff;

/** Saves the answer and opens the matching interface. It changes what is shown first, never the permissions. */
export function useChooseRole() {
  const { me, refreshMe } = useAuth();
  const toast = useToast();
  return async (role: Role) => {
    try {
      await api('/auth/me/', { method: 'PATCH', body: { active_role: role } });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر الحفظ', 'error');
      return;
    }
    await refreshMe();
    if (role === 'business' && !me?.business_profile_id) go('BusinessEdit');
    else if (role === 'supplier' && !me?.supplier_profile_id) go('SupplierEdit');
    else go('Main', { screen: 'Home' });
  };
}

export function RoleOptions({ value, onChoose }: { value?: string; onChoose: (r: Role) => void }) {
  return (
    <View style={{ gap: space.sm }}>
      {ROLES.map((r) => {
        const active = r.value === value;
        return (
          <Pressable key={r.value} onPress={() => onChoose(r.value)} accessibilityRole="button" accessibilityState={{ selected: active }}
            style={({ pressed }) => ({
              borderWidth: 1.5, borderRadius: radius.md, padding: space.md, opacity: pressed ? 0.8 : 1,
              borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primarySoft : colors.white,
            })}>
            <Row gap={space.md}>
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={r.icon} size={22} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <T weight="bold">{r.label}</T>
                <T size={13} color={colors.muted}>{r.text}</T>
              </View>
              <Ionicons name={active ? 'checkmark-circle' : FORWARD_ICON} size={20} color={colors.primary} />
            </Row>
          </Pressable>
        );
      })}
    </View>
  );
}

/** «شو دورك؟» after signing in. */
export function RoleGate() {
  const { me } = useAuth();
  const choose = useChooseRole();
  if (!needsRole(me)) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
      <View style={{ flex: 1, backgroundColor: 'rgba(20,63,43,0.75)', justifyContent: 'center', alignItems: 'center', padding: space.lg }}>
        <ScrollView style={{ flexGrow: 0, width: '100%', maxWidth: 480, backgroundColor: colors.bg, borderRadius: radius.lg }} contentContainerStyle={{ padding: space.lg, gap: space.md }}>
          <T weight="bold" size={20} center>أهلًا {me!.full_name.split(' ')[0]}، شو دورك في مهنتي؟</T>
          <T size={13} color={colors.muted} center>نفتح لك الواجهة المناسبة. تقدر تغيّرها لاحقًا من «حسابي».</T>
          <RoleOptions onChoose={choose} />
        </ScrollView>
      </View>
    </Modal>
  );
}
