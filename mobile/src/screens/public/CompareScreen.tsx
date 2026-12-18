import React, { ReactNode } from 'react';
import { View } from 'react-native';
import { imageUrl } from '../../api/client';
import { COMPARE_MAX, useCompare } from '../../compare';
import { prepText } from '../../components';
import { useApi } from '../../hooks';
import { useLayout } from '../../layout';
import { useSheets } from '../../sheets';
import { colors, money, qty, space } from '../../theme';
import { Badge, Button, Card, ErrorView, Loading, Notice, ROW, Screen, Stars, T, Thumb } from '../../ui';

/** Index of the single best item, or -1 when there is nothing to choose between. */
function best(values: (number | null)[], pick: 'min' | 'max') {
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return -1;
  const top = pick === 'min' ? Math.min(...known) : Math.max(...known);
  return known.filter((v) => v === top).length === 1 ? values.indexOf(top) : -1;
}

type RowDef = { label: string; cell: (x: any) => ReactNode; winner?: number; note?: string };

/** Three products side by side: price, rating, specifications and delivery. The columns share the page width. */
export default function CompareScreen({ route, navigation }: any) {
  const { kind = 'offers', ids = '' } = (route.params ?? {}) as { kind?: 'offers' | 'materials'; ids?: number[] | string };
  const offers = kind === 'offers';
  const idList = (Array.isArray(ids) ? ids : String(ids).split(',')).filter(Boolean).slice(0, COMPARE_MAX).join(',');
  const { data, error, loading, reload } = useApi<any>(idList ? `/${kind}/compare/` : null, { ids: idList });
  const { openOrder, openRating } = useSheets();
  const { remove } = useCompare();
  const { width } = useLayout();
  const small = width < 560;
  const back = () => navigation.navigate('Main', { screen: offers ? 'Search' : 'Materials' });

  if (!idList) return <Screen><Notice text="اختر حتى 3 منتجات من البحث بالضغط على «مقارنة»." /><Button title="اختيار المنتجات" onPress={back} /></Screen>;
  if (loading && !data) return <Screen><Loading /></Screen>;
  if (error || !data) return <Screen><ErrorView message={error ?? ''} onRetry={reload} /></Screen>;
  const items: any[] = offers ? data.offers : data.materials;
  const seller = (x: any) => (offers ? x.business : x.supplier);
  const sameUnit = !data.note;
  const cheapest = sameUnit ? best(items.map((x) => Number(x.price)), 'min') : -1;

  const rows: RowDef[] = offers
    ? [
        { label: 'السعر', winner: cheapest, note: 'الأقل', cell: (x) => <><T weight="bold" center color={colors.primary}>{money(x.price)}</T><T size={11} center color={colors.muted}>{x.price_unit}</T></> },
        {
          label: 'التقييم', winner: best(items.map((x) => (x.business.rating_count ? Number(x.business.rating_avg) : null)), 'max'), note: 'الأعلى',
          cell: (x) => <><Stars value={x.business.rating_avg} count={x.business.rating_count} /><Button small variant="ghost" title="التفاصيل" onPress={() => openRating(x)} /></>,
        },
        { label: 'المواصفات', cell: (x) => x.specifications || x.description || 'غير مذكورة' },
        { label: 'التوصيل', cell: (x) => [x.business.delivery_available && 'توصيل', x.business.pickup_available && 'استلام'].filter(Boolean).join(' أو ') },
        { label: 'التجهيز', winner: best(items.map((x) => x.preparation_days), 'min'), note: 'الأسرع', cell: (x) => prepText(x.preparation_days) },
        { label: 'النوع', cell: (x) => x.offer_type_display },
        { label: 'المتاح', cell: (x) => x.available_quantity ?? 'حسب الطلب' },
        { label: 'البائع', cell: (x) => <><T size={13} center>{x.business.name}</T><T size={11} center color={colors.muted}>{x.business.city_name}</T>{x.business.is_licensed ? <Badge text="✓ مرخّص" tone="success" /> : null}</> },
      ]
    : [
        { label: 'السعر', winner: cheapest, note: 'الأقل', cell: (x) => <><T weight="bold" center color={colors.primary}>{money(x.price)}</T><T size={11} center color={colors.muted}>لكل {x.unit_display}</T></> },
        { label: 'المواصفات', cell: (x) => x.specifications || x.description || 'غير مذكورة' },
        {
          label: 'التوصيل', winner: best(items.map((x) => (x.supplier.delivery_available ? x.supplier.delivery_days : null)), 'min'), note: 'الأسرع',
          cell: (x) => (x.supplier.delivery_available ? `${x.supplier.delivery_days ?? '؟'} يوم · ${x.supplier.delivery_cost ? `${money(x.supplier.delivery_cost)} تقديرية` : 'التكلفة غير محددة'}` : 'استلام فقط'),
        },
        { label: 'المتاح', cell: (x) => `${qty(x.available_quantity)} ${x.unit_display}` },
        { label: 'الحد الأدنى', cell: (x) => `${qty(x.min_order_quantity)} ${x.unit_display}` },
        { label: 'المورّد', cell: (x) => <><T size={13} center>{x.supplier.name}</T><T size={11} center color={colors.muted}>{x.supplier.city_name}</T></> },
        { label: 'المورّد الأصلي', cell: (x) => x.origin_name || '—' },
      ];

  const drop = (id: number) => {
    remove(kind, id);
    const left = items.filter((x) => x.id !== id).map((x) => x.id);
    if (left.length >= 2) navigation.setParams({ ids: left.join(',') });
    else back();
  };
  const cellStyle = { flex: 1, padding: small ? 4 : space.sm, alignItems: 'center' as const, justifyContent: 'center' as const, gap: 2 };

  return (
    <Screen style={small ? { padding: space.sm } : undefined}>
      {data.note ? <Notice tone="warning" text={data.note} /> : null}
      {items.length < COMPARE_MAX ? <Button small variant="outline" icon="add" title="أضف ثالثًا للمقارنة" onPress={back} /> : null}
      <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
        <View style={{ flexDirection: ROW }}>
          {items.map((x) => (
            <View key={x.id} style={{ ...cellStyle, justifyContent: 'flex-start' }}>
              <Thumb uri={imageUrl(x.images[0]?.image)} size={small ? 84 : 120} />
              <T weight="bold" size={small ? 12 : 14} center numberOfLines={3}>{x.title}</T>
              {small ? null : <T size={12} color={colors.muted} center numberOfLines={1}>{seller(x).name}</T>}
              <Button small variant="ghost" icon="close" title="إزالة" onPress={() => drop(x.id)} />
            </View>
          ))}
        </View>
        {rows.map((r) => (
          <View key={r.label}>
            <View style={{ backgroundColor: colors.primarySoft, paddingVertical: 2 }}><T size={12} weight="bold" center color={colors.primaryDark}>{r.label}</T></View>
            <View style={{ flexDirection: ROW }}>
              {items.map((x, i) => {
                const v = r.cell(x);
                return (
                  <View key={x.id} style={{ ...cellStyle, borderStartWidth: i ? 1 : 0, borderColor: colors.border, backgroundColor: r.winner === i ? colors.successSoft : 'transparent' }}>
                    {typeof v === 'string' || typeof v === 'number' ? <T size={small ? 12 : 13} center>{v}</T> : v}
                    {r.winner === i ? <T size={11} weight="bold" center color={colors.success}>{r.note}</T> : null}
                  </View>
                );
              })}
            </View>
          </View>
        ))}
        <View style={{ flexDirection: ROW, borderTopWidth: 1, borderColor: colors.border }}>
          {items.map((x) => (
            <View key={x.id} style={cellStyle}>
              {offers && x.is_orderable ? <Button small title="اطلب" onPress={() => openOrder(x)} /> : null}
              <Button small variant="ghost" title="التفاصيل" onPress={() => navigation.navigate(offers ? 'Offer' : 'Material', { id: x.id })} />
            </View>
          ))}
        </View>
      </Card>
    </Screen>
  );
}
