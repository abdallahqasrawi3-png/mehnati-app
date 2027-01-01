import React from 'react';
import { Image, ImageBackground, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { uploadImage } from '../../api/client';
import { Paged } from '../../api/types';
import { useAuth } from '../../auth';
import { Brand } from '../../brand';
import { confirm } from '../../feedback';
import { useApi } from '../../hooks';
import { useLayout } from '../../layout';
import { RoleOptions, ROLES, useChooseRole } from '../../role';
import { MenuButton } from '../../sidebar';
import { colors, radius, shadow, space } from '../../theme';
import { Badge, Button, Loading, Notice, Row, T } from '../../ui';
import { ApprovalNotice, TasksList } from '../../workspace';

const OPEN_SALES = 'pending,accepted,preparing,ready,in_transit,delivery_failed';
const OPEN_PURCHASE = 'pending,accepted,preparing,shipped';
const DEMO_TAG = '[تجريبي]';

type TileProps = { icon: keyof typeof Ionicons.glyphMap; title: string; onPress: () => void; badge?: number; tone?: 'primary' | 'gold' };

/** Square shortcut: icon, label and an optional count badge. */
function Tile({ icon, title, onPress, badge, tone = 'primary', width }: TileProps & { width: number }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={badge ? `${title} (${badge})` : title}
      style={({ pressed }) => [{
        width, minHeight: 104, backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
        alignItems: 'center', justifyContent: 'center', padding: space.sm, gap: 6, opacity: pressed ? 0.75 : 1, ...shadow,
      }]}
    >
      <View style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: tone === 'gold' ? colors.goldSoft : colors.primarySoft }}>
        <Ionicons name={icon} size={23} color={tone === 'gold' ? '#7A5A2B' : colors.primary} />
      </View>
      <T size={13} weight="semibold" center numberOfLines={2}>{title}</T>
      {badge ? (
        <View style={{ position: 'absolute', top: 8, left: 8, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' }}>
          <T size={11} weight="bold" color="#fff" center style={{ lineHeight: 16 }}>{badge > 99 ? '99+' : badge}</T>
        </View>
      ) : null}
    </Pressable>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <View>
        <T weight="bold" size={17}>{title}</T>
        {subtitle ? <T size={12} color={colors.muted}>{subtitle}</T> : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{children}</View>
    </View>
  );
}

function Stat({ label, value, icon, onPress, warn }: { label: string; value: number | undefined; icon: keyof typeof Ionicons.glyphMap; onPress: () => void; warn?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flex: 1, minWidth: 76, alignItems: 'center', paddingVertical: space.sm, gap: 2, opacity: pressed ? 0.7 : 1 }]}>
      <Ionicons name={icon} size={18} color={warn && value ? colors.warning : colors.primary} />
      <T weight="bold" size={20} center color={warn && value ? colors.warning : colors.text}>{value ?? '–'}</T>
      <T size={11} color={colors.muted} center>{label}</T>
    </Pressable>
  );
}

function CreateCard({ icon, title, text, action, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; text: string; action: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{
      width: '100%', borderRadius: radius.lg, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.gold,
      backgroundColor: colors.goldSoft, padding: space.lg, gap: space.sm, opacity: pressed ? 0.8 : 1,
    }]}>
      <Row>
        <Ionicons name={icon} size={26} color="#7A5A2B" />
        <T weight="bold" style={{ flex: 1 }}>{title}</T>
      </Row>
      <T size={13} color={colors.muted}>{text}</T>
      <Row gap={4}>
        <Ionicons name="add-circle" size={18} color={colors.primary} />
        <T weight="semibold" color={colors.primary}>{action}</T>
      </Row>
    </Pressable>
  );
}

export default function AccountScreen({ navigation }: any) {
  const { me, logout, ready, refreshMe } = useAuth();
  const insets = useSafeAreaInsets();
  const { width } = useLayout();
  const chooseRole = useChooseRole();
  const [changingRole, setChangingRole] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const contentW = Math.min(width, 980) - space.lg * 2;
  // 6 on wide screens fits the business section (6 tiles) in one row; 3 on phones.
  const cols = contentW >= 740 ? 6 : contentW >= 500 ? 4 : 3;
  const tileW = Math.floor((contentW - space.sm * (cols - 1)) / cols);

  const pickAvatar = async () => {
    if (uploading) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
      allowsEditing: true,
      aspect: [1, 1],
    });
    if (res.canceled || !res.assets[0]) return;
    setUploading(true);
    try {
      await uploadImage('/auth/avatar/', res.assets[0].uri);
      await refreshMe();
    } catch {
      // The old picture stays if the upload fails.
    } finally {
      setUploading(false);
    }
  };

  const hasBiz = !!me?.business_profile_id;
  const hasSup = !!me?.supplier_profile_id;
  // Older servers do not send the status: their profiles are all approved.
  const bizActive = hasBiz && (me?.business_status ?? 'active') === 'active';
  const supActive = hasSup && (me?.supplier_status ?? 'active') === 'active';
  const unread = useApi<{ count: number }>(me ? '/notifications/unread_count/' : null);
  const myOpen = useApi<Paged<unknown>>(me ? '/sales-orders/' : null, { role: 'customer', status: OPEN_SALES });
  const bizOpen = useApi<Paged<unknown>>(hasBiz ? '/sales-orders/' : null, { role: 'business', status: OPEN_SALES });
  const supOpen = useApi<Paged<unknown>>(hasSup ? '/purchase-orders/' : null, { role: 'supplier', status: OPEN_PURCHASE });
  const low = useApi<{ offers: unknown[]; materials: unknown[] }>(hasBiz || hasSup ? '/inventory/low-stock/' : null);
  const indicators = useApi<{ pending_profiles?: number; pending_licenses?: number }>(me?.is_staff ? '/reports/admin/' : null);
  const go = (name: string, params?: object) => () => navigation.navigate(name, params);
  const tile = (p: TileProps) => <Tile key={p.title} width={tileW} {...p} />;

  const hero = (children: React.ReactNode) => (
    <ImageBackground source={require('../../../assets/background.jpg')} resizeMode="cover" imageStyle={{ width: '100%', height: '100%' }}
      style={{ overflow: 'hidden', backgroundColor: colors.primaryDark }}>
      <View style={{ backgroundColor: 'rgba(20,63,43,0.72)', paddingTop: insets.top + space.lg, paddingBottom: 56, paddingHorizontal: space.lg }}>
        <View style={{ width: '100%', maxWidth: 980, alignSelf: 'center', gap: space.lg }}>{children}</View>
      </View>
    </ImageBackground>
  );

  if (!ready) return <View style={{ flex: 1, backgroundColor: colors.bg }}><Loading /></View>;

  if (!me) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        {hero(
          <>
            <Brand light size="lg" />
            <T weight="bold" size={24} color="#fff">أهلًا بك في مهنتي</T>
            <T color={colors.goldSoft}>سجّل الدخول لتتابع طلباتك، أو لتعرض منتجات مشروعك المنزلي، أو لتبيع المواد الخام كمورد.</T>
          </>,
        )}
        <View style={{ width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: space.lg, marginTop: -36, gap: space.md }}>
          <View style={{ backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, gap: space.md, borderWidth: 1, borderColor: colors.border, ...shadow }}>
            <Button title="تسجيل الدخول" icon="log-in-outline" onPress={go('Login')} />
            <Button title="إنشاء حساب جديد" variant="outline" icon="person-add-outline" onPress={go('Register')} />
            <Button title="تواصل مع الإدارة للإبلاغ" variant="ghost" icon="chatbubbles-outline" onPress={go('ContactAdmin')} />
          </View>
        </View>
      </View>
    );
  }

  const isDemo = me.full_name.includes(DEMO_TAG);
  const name = me.full_name.replace(DEMO_TAG, '').trim() || me.email;
  const initial = name.trim().charAt(0);
  const lowCount = (low.data?.offers.length ?? 0) + (low.data?.materials.length ?? 0);
  const refresh = () => [unread, myOpen, bizOpen, supOpen, low].forEach((x) => x.reload());

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ScrollArea onRefresh={refresh}>
          {hero(
            <>
              <Row style={{ justifyContent: 'space-between' }}>
                <Row gap={4}><MenuButton /><Brand light /></Row>
                <Pressable onPress={go('Notifications')} accessibilityLabel="الإشعارات" hitSlop={10}>
                  <Ionicons name="notifications-outline" size={26} color="#fff" />
                  {unread.data?.count ? (
                    <View style={{ position: 'absolute', top: -4, right: -6, backgroundColor: colors.gold, borderRadius: 9, minWidth: 18, height: 18, justifyContent: 'center' }}>
                      <T size={10} color="#fff" center weight="bold" style={{ lineHeight: 14 }}>{unread.data.count}</T>
                    </View>
                  ) : null}
                </Pressable>
              </Row>
              <Row gap={space.md}>
                <Pressable onPress={pickAvatar} accessibilityRole="button" accessibilityLabel="تغيير الصورة" style={{ width: 72, height: 72 }}>
                  <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.goldSoft, borderWidth: 3, borderColor: colors.gold, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                    {(me as any).avatar ? (
                      <Image source={{ uri: (me as any).avatar }} style={{ width: '100%', height: '100%' }} />
                    ) : (
                      <T weight="bold" size={30} color={colors.primaryDark} center style={{ lineHeight: 40 }}>{initial}</T>
                    )}
                  </View>
                  <View style={{ position: 'absolute', bottom: 0, right: 0, width: 26, height: 26, borderRadius: 13, backgroundColor: colors.primary, borderWidth: 2, borderColor: colors.gold, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name={uploading ? 'hourglass-outline' : 'camera'} size={13} color="#fff" />
                  </View>
                </Pressable>
                <View style={{ flex: 1, gap: 2 }}>
                  <T weight="bold" size={22} color="#fff" numberOfLines={1}>{name}</T>
                  <T size={13} color={colors.goldSoft} numberOfLines={1}>{me.email}</T>
                  <Row wrap gap={6} style={{ marginTop: 4 }}>
                    <Badge text="عميل" tone="gold" />
                    {hasBiz ? <Badge text={bizActive ? 'صاحب عمل' : 'صاحب عمل (بانتظار الموافقة)'} tone={bizActive ? 'gold' : 'warning'} /> : null}
                    {hasSup ? <Badge text={supActive ? 'مورّد' : 'مورّد (بانتظار الموافقة)'} tone={supActive ? 'gold' : 'warning'} /> : null}
                    {me.is_staff ? <Badge text="مدير المنصة" tone="gold" /> : null}
                    {isDemo ? <Badge text="حساب تجريبي" tone="warning" /> : null}
                  </Row>
                </View>
              </Row>
            </>,
          )}

          <View style={{ width: '100%', maxWidth: 980, alignSelf: 'center', paddingHorizontal: space.lg, gap: space.xl, marginTop: -40 }}>
            <View style={{ backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', flexWrap: 'wrap', ...shadow }}>
              <Stat label="طلباتي الجارية" icon="receipt-outline" value={myOpen.data?.count} onPress={go('Orders', { kind: 'sales', role: 'customer' })} />
              <Stat label="إشعارات جديدة" icon="notifications-outline" value={unread.data?.count} onPress={go('Notifications')} />
              {hasBiz ? <Stat label="طلبات العملاء" icon="file-tray-full-outline" value={bizOpen.data?.count} onPress={go('Orders', { kind: 'sales', role: 'business' })} /> : null}
              {hasSup ? <Stat label="طلبات واردة" icon="layers-outline" value={supOpen.data?.count} onPress={go('Orders', { kind: 'purchase', role: 'supplier' })} /> : null}
              {hasBiz || hasSup ? <Stat label="مخزون منخفض" icon="warning-outline" value={lowCount} warn onPress={go(hasBiz ? 'MyOffers' : 'MyMaterials')} /> : null}
            </View>

            {me.active_role !== undefined ? (
              <View style={{ gap: space.sm }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <T weight="semibold">واجهتي: {ROLES.find((r) => r.value === me.active_role)?.label ?? 'زبون'}</T>
                  <Button small variant="ghost" icon="swap-horizontal-outline" title={changingRole ? 'إغلاق' : 'تغيير'} onPress={() => setChangingRole(!changingRole)} />
                </Row>
                {changingRole ? <RoleOptions value={me.active_role} onChoose={async (r) => { setChangingRole(false); await chooseRole(r); }} /> : null}
