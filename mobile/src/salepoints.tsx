import React, { ReactNode } from 'react';
import { Linking, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SalePoint } from './api/types';
import { colors, dateText } from './theme';
import { Badge, Button, Card, Row, T } from './ui';

export const POINT_KINDS = [
  { value: 'shop', label: 'محل' },
  { value: 'home', label: 'من البيت' },
  { value: 'bazaar', label: 'بازار' },
  { value: 'exhibition', label: 'معرض' },
];

const ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  shop: 'storefront-outline', home: 'home-outline', bazaar: 'basket-outline', exhibition: 'easel-outline',
};

/** A real place: see the product, talk to its owner, take it home. */
export function SalePointCard({ point: p, onPress, children }: { point: SalePoint; onPress?: () => void; children?: ReactNode }) {
  const dates = [p.starts_on && `من ${dateText(p.starts_on)}`, p.ends_on && `حتى ${dateText(p.ends_on)}`].filter(Boolean).join(' ');
  return (
    <Card>
      <Row style={{ alignItems: 'flex-start' }}>
        <Ionicons name={ICONS[p.kind] ?? 'location-outline'} size={26} color={colors.primary} />
        <View style={{ flex: 1, gap: 2 }}>
          <Row wrap gap={6}><T weight="bold">{p.name}</T><Badge text={p.kind_display} tone="gold" /></Row>
          {onPress ? <T size={13} weight="semibold" color={colors.primary}>{p.business_name}</T> : null}
          <T size={13} color={colors.muted}>{[p.city_name, p.area_name, p.address].filter(Boolean).join(' - ')}</T>
          {p.hours ? <T size={13} color={colors.muted}>الدوام: {p.hours}</T> : null}
          {dates ? <T size={13} color={colors.muted}>{dates}</T> : null}
        </View>
      </Row>
      {p.map_url || p.phone || onPress ? (
        <Row wrap>
          {onPress ? <Button small icon="storefront-outline" title="منتجات المشروع" onPress={onPress} /> : null}
          {p.map_url ? <Button small variant="outline" icon="navigate-outline" title="الموقع على الخريطة" onPress={() => { Linking.openURL(p.map_url!); }} /> : null}
          {p.phone ? <Button small variant="outline" icon="call-outline" title="اتصال" onPress={() => { Linking.openURL(`tel:${p.phone}`); }} /> : null}
        </Row>
      ) : null}
      {children}
    </Card>
  );
}
