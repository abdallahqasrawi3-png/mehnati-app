import React, { useState } from 'react';
import { Paged, SalePoint } from '../../api/types';
import { useApi } from '../../hooks';
import { useRefData } from '../../refdata';
import { POINT_KINDS, SalePointCard } from '../../salepoints';
import { Chips, Empty, ErrorView, Loading, Notice, Screen, Select } from '../../ui';

/** Real places where products can be seen and bought: shops, homes, bazaars and exhibitions. */
export default function SalePointsScreen({ navigation }: any) {
  const { cities, offerCategories } = useRefData();
  const [city, setCity] = useState<number | null>(null);
  const [category, setCategory] = useState<number | null>(null);
  const [kind, setKind] = useState<string | null>(null);
  const { data, error, loading, reload } = useApi<Paged<SalePoint>>('/sale-points/', { city, category, kind });
  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Notice text="شوف المنتج بعينك واحكِ مع صاحبه. هذه أماكن حقيقية أضافها أصحاب المشاريع." />
      <Chips allowNone options={POINT_KINDS} value={kind} onChange={setKind} />
      <Select allowNone options={cities.map((c) => ({ value: c.id, label: c.name }))} value={city} onChange={setCity} placeholder="كل المدن" />
      <Select allowNone options={offerCategories.map((c) => ({ value: c.id, label: c.name }))} value={category} onChange={setCategory} placeholder="كل الأصناف" />
      {loading && !data ? <Loading /> : error ? <ErrorView message={error} onRetry={reload} /> : !data?.results.length ? (
        <Empty icon="storefront-outline" title="لا توجد نقاط بيع مطابقة" subtitle="جرّب مدينة أو صنفًا آخر." />
      ) : data.results.map((p) => <SalePointCard key={p.id} point={p} onPress={() => navigation.navigate('Business', { id: p.business })} />)}
    </Screen>
  );
}
