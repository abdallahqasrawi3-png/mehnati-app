import React from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Me, Task } from './api/types';
import { useApi } from './hooks';
import { go } from './nav';
import { colors, money, radius, space } from './theme';
import { Badge, Card, FORWARD_ICON, Notice, Row, SectionTitle, T } from './ui';

const ACTION_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  accept: 'checkmark-circle-outline', prepare: 'construct-outline', ready: 'cube-outline', ship: 'car-outline', deliver: 'hand-right-outline',
  receive: 'bag-check-outline', pay: 'cash-outline', confirm_payment: 'cash-outline', review: 'star-outline',
};

/** «مطلوب منك الآن»: accept, prepare, ship, deliver for the seller; pay, receive, review for the buyer. */
export function TasksList({ max = 5 }: { max?: number }) {
  const { data } = useApi<{ count: number; tasks: Task[] }>('/my/tasks/');
  if (!data?.count) return null;
  return (
    <View style={{ gap: space.sm }}>
      <SectionTitle title="مطلوب منك الآن" action={<Badge text={String(data.count)} tone="warning" />} />
      {data.tasks.slice(0, max).map((t) => (
        <Pressable key={`${t.kind}${t.id}${t.role}`} accessibilityRole="button" onPress={() => go('Order', { kind: t.kind, id: t.id })}
          style={({ pressed }) => ({ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.gold, borderRadius: radius.md, padding: space.md, opacity: pressed ? 0.8 : 1 })}>
          <Row>
            <Ionicons name={ACTION_ICONS[t.action] ?? 'alert-circle-outline'} size={24} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <T weight="bold">{t.label}</T>
              <T size={12} color={colors.muted} numberOfLines={1}>طلب #{t.id} · {t.other} · {money(t.total)}</T>
            </View>
            <Ionicons name={FORWARD_ICON} size={18} color={colors.primary} />
          </Row>
        </Pressable>
      ))}
    </View>
  );
}

type Shortcut = { icon: keyof typeof Ionicons.glyphMap; title: string; to: [string, object?] };

const SHORTCUTS: Record<'business' | 'supplier', Shortcut[]> = {
  business: [
    { icon: 'file-tray-full-outline', title: 'طلبات الزبائن', to: ['Orders', { kind: 'sales', role: 'business' }] },
    { icon: 'add-circle-outline', title: 'أضف منتجًا', to: ['OfferEdit', {}] },
    { icon: 'git-network-outline', title: 'اطلب توريدًا', to: ['Sourcing', { role: 'business' }] },
    { icon: 'stats-chart-outline', title: 'التقرير والنقاشات', to: ['BusinessReports'] },
  ],
  supplier: [
    { icon: 'file-tray-full-outline', title: 'الطلبات الواردة', to: ['Orders', { kind: 'purchase', role: 'supplier' }] },
    { icon: 'git-network-outline', title: 'طلبات التوريد', to: ['Sourcing', { role: 'supplier' }] },
    { icon: 'layers-outline', title: 'موادي', to: ['MyMaterials'] },
    { icon: 'stats-chart-outline', title: 'التقرير والنقاشات', to: ['SupplierReports'] },
  ],
};

/** Says where a join request stands. Profiles that existed before approvals are simply active. */
export function ApprovalNotice({ status, note, supplier }: { status?: string | null; note?: string; supplier?: boolean }) {
  const what = supplier ? 'كمورّد' : 'كصاحب عمل';
  if (status === 'pending') return <Notice tone="warning" text={`طلبك ${what} بانتظار موافقة مدير النظام. يصلك إشعار عند القرار، وبعدها تظهر للزبائن وتبدأ العمل.`} />;
  if (status === 'rejected') return <Notice tone="danger" text={`لم تتم الموافقة على طلبك ${what}${note ? `: ${note}` : '.'} عدّل بياناتك واحفظها ليُعاد إرسال الطلب.`} />;
  if (status === 'suspended') return <Notice tone="danger" text={`حسابك ${what} موقوف من إدارة المنصة ولا يظهر للزبائن حاليًا.`} />;
  return null;
}

/** First thing a business owner or a supplier sees on the home page. */
export function Workspace({ me }: { me: Me }) {
  const role = me.active_role;
  const working = role === 'business' || role === 'supplier';
  const profile = role === 'supplier' ? me.supplier_profile_id : me.business_profile_id;
  const status = role === 'supplier' ? me.supplier_status : me.business_status;
  const active = !!profile && (status ?? 'active') === 'active';
  return (
    <>
      {me.is_staff ? (
        <Card onPress={() => go('Admin')}>
          <Row><Ionicons name="shield-checkmark-outline" size={24} color={colors.primary} /><T weight="bold" style={{ flex: 1 }}>لوحة مدير المنصة</T><Ionicons name={FORWARD_ICON} size={18} color={colors.primary} /></Row>
        </Card>
      ) : null}
      {working && !profile ? (
        <Card onPress={() => go(role === 'supplier' ? 'SupplierEdit' : 'BusinessEdit')}>
          <T weight="bold">{role === 'supplier' ? 'أكمل ملفك كمورّد' : 'أكمل ملف عملك'}</T>
          <T size={13} color={colors.muted}>عبّئ بياناتك وأرسلها لمدير النظام ليوافق عليها.</T>
        </Card>
      ) : null}
      {working && profile ? <ApprovalNotice status={status} supplier={role === 'supplier'} /> : null}
      {working && active ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {SHORTCUTS[role].map((s) => (
            <Pressable key={s.title} accessibilityRole="button" onPress={() => go(...s.to)}
              style={({ pressed }) => ({
                flexGrow: 1, flexBasis: 140, alignItems: 'center', gap: 4, padding: space.md, borderRadius: radius.md, borderWidth: 1,
                borderColor: colors.border, backgroundColor: colors.card, opacity: pressed ? 0.8 : 1,
              })}>
              <Ionicons name={s.icon} size={26} color={colors.primary} />
              <T size={13} weight="semibold" center>{s.title}</T>
            </Pressable>
          ))}
        </View>
      ) : null}
      <TasksList />
    </>
  );
}
