import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError } from '../../api/client';
import { Material, Paged, SupplierCard } from '../../api/types';
import { CompareBar, useCompare } from '../../compare';
import { MaterialCard } from '../../components';
import { useApi } from '../../hooks';
import { UNITS, useRefData } from '../../refdata';
import { colors, space } from '../../theme';
import { Button, Card, Chips, Empty, ErrorView, Field, Loading, Row, Screen, SectionTitle, Select, T, Toggle } from '../../ui';

const ORDERING = [
  { value: 'newest', label: 'الأحدث' },
  { value: 'price', label: 'الأقل سعرًا' },
  { value: 'delivery', label: 'الأسرع توصيلًا' },
];

export default function MaterialsScreen({ navigation, route }: any) {
  const { materialCategories, cities } = useRefData();
  const [f, setF] = useState<any>({ q: '', category: Number(route.params?.category) || null, city: null, unit: null, max_price: '', max_delivery_days: '', min_available: '', delivery: false, ordering: 'newest' });
  const [show, setShow] = useState(false);
  const [items, setItems] = useState<Material[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const comparing = useCompare().picked.materials.length > 0;
  const suppliers = useApi<Paged<SupplierCard>>('/suppliers/');

  useEffect(() => {
    if (route.params && 'category' in route.params) setF((c: any) => ({ ...c, category: Number(route.params.category) || null }));
  }, [route.params]);

  useEffect(() => {
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const d = await api<Paged<Material>>('/materials/', { params: { ...f, delivery: f.delivery ? 1 : '' } });
        setItems(d.results);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'تعذر البحث');
      } finally {
        setLoading(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [JSON.stringify(f)]);

  const set = (k: string) => (v: any) => {
    if (k === 'category') navigation.setParams({ category: v }); // keeps the sidebar in step
    setF((c: any) => ({ ...c, [k]: v }));
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Field value={f.q} onChangeText={set('q')} placeholder="ابحث عن قماش، خيوط، أدوات…" />
        <Row style={{ justifyContent: 'space-between' }}>
          <Pressable onPress={() => setShow(!show)}>
            <Row gap={4}><Ionicons name="options-outline" size={20} color={colors.primary} /><T weight="semibold" color={colors.primary}>الفلاتر</T></Row>
          </Pressable>
          <Pressable onPress={() => navigation.navigate('SmartSearch', { target: 'materials', text: f.q })}>
            <Row gap={4}><Ionicons name="sparkles-outline" size={18} color={colors.gold} /><T weight="semibold" color={colors.gold}>المساعد الذكي</T></Row>
          </Pressable>
        </Row>
        {show ? (
          <Card>
            <Select label="التصنيف" allowNone options={materialCategories.map((c) => ({ value: c.id, label: c.name }))} value={f.category} onChange={set('category')} placeholder="الكل" />
            <Select label="موقع المورد" allowNone options={cities.map((c) => ({ value: c.id, label: c.name }))} value={f.city} onChange={set('city')} placeholder="كل المدن" />
            <T weight="semibold" size={14}>وحدة القياس</T>
            <Chips allowNone options={UNITS} value={f.unit} onChange={set('unit')} />
            <Row>
              <View style={{ flex: 1 }}><Field label="أعلى سعر للوحدة ₪" value={f.max_price} onChangeText={set('max_price')} keyboardType="numeric" /></View>
              <View style={{ flex: 1 }}><Field label="الوصول خلال (أيام)" value={f.max_delivery_days} onChangeText={set('max_delivery_days')} keyboardType="numeric" /></View>
            </Row>
            <Field label="الكمية التي أحتاجها (على الأقل متوفرة)" value={f.min_available} onChangeText={set('min_available')} keyboardType="numeric" />
            <Toggle label="يوفر التوصيل" value={f.delivery} onChange={set('delivery')} />
          </Card>
        ) : null}
        <Chips options={ORDERING} value={f.ordering} onChange={(v) => set('ordering')(v ?? 'newest')} />
        {suppliers.data?.results.length ? (
          <>
            <SectionTitle title="الموردون" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {suppliers.data.results.map((s) => (
                <Card key={s.id} onPress={() => navigation.navigate('Supplier', { id: s.id })} style={{ width: 180, padding: space.md }}>
                  <T weight="bold" numberOfLines={1}>{s.name}</T>
                  {s.supplier_type === 'intermediary' || s.supplier_type === 'both' ? <T size={12} weight="semibold" color={colors.gold}>وسيط مع المورّد الأصلي</T> : null}
                  <T size={12} color={colors.muted}>{s.city_name} · {s.delivery_available ? 'توصيل' : 'استلام'}</T>
                </Card>
              ))}
            </ScrollView>
          </>
        ) : null}
        <Card onPress={() => navigation.navigate('Sourcing', {})} style={{ backgroundColor: colors.goldSoft, borderColor: colors.gold }}>
          <Row>
            <Ionicons name="git-network-outline" size={24} color="#7A5A2B" />
            <View style={{ flex: 1 }}>
              <T weight="bold">ما لقيت المادة؟ اطلب توريدها</T>
              <T size={13} color={colors.muted}>المورّد الوسيط يجيبها لك من المورّد الأصلي، وتقارن العروض.</T>
            </View>
          </Row>
        </Card>
        <SectionTitle title="المواد الخام" />
        {error ? <ErrorView message={error} /> : loading ? <Loading /> : !items.length ? (
          <Empty icon="layers-outline" title="لا توجد مواد مطابقة" subtitle="غيّر كلمات البحث أو الفلاتر." />
        ) : items.map((m) => <MaterialCard key={m.id} m={m} comparable />)}
        {comparing ? <View style={{ height: 70 }} /> : null}
      </Screen>
      <CompareBar kind="materials" />
    </View>
  );
}
