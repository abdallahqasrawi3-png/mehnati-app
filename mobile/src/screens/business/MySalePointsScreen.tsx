import React, { useState } from 'react';
import { View } from 'react-native';
import { api, ApiError } from '../../api/client';
import { SalePoint } from '../../api/types';
import { confirm, useToast } from '../../feedback';
import { currentPosition, parseCoordinates } from '../../geo';
import { useApi } from '../../hooks';
import { useRefData } from '../../refdata';
import { POINT_KINDS, SalePointCard } from '../../salepoints';
import { colors } from '../../theme';
import { Badge, Button, Card, Chips, Empty, ErrorView, Field, Loading, Notice, Row, Screen, SectionTitle, Select, T } from '../../ui';

const EMPTY = {
  id: null as number | null, name: '', kind: 'shop', city: null as number | null, area: null as number | null, address: '', hours: '', phone: '',
  latitude: null as number | null, longitude: null as number | null, starts_on: '', ends_on: '',
};

/** The owner lists the real places where customers can see and buy the products. */
export default function MySalePointsScreen() {
  const { cities } = useRefData();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<SalePoint[]>('/my/sale-points/');
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [paste, setPaste] = useState('');
  const set = (k: string) => (v: any) => setForm((f) => ({ ...f!, [k]: v, ...(k === 'city' ? { area: null } : {}) }));

  const save = async () => {
    setFormError(null);
    const { id, ...body } = form!;
    try {
      await api(id ? `/my/sale-points/${id}/` : '/my/sale-points/', {
        method: id ? 'PATCH' : 'POST', body: { ...body, starts_on: body.starts_on || null, ends_on: body.ends_on || null },
      });
      toast('تم حفظ نقطة البيع.');
      setForm(null);
      reload();
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : 'تعذر الحفظ');
    }
  };
  const remove = async (p: SalePoint) => {
    if (!(await confirm(`حذف «${p.name}»؟`))) return;
    try {
      await api(`/my/sale-points/${p.id}/`, { method: 'DELETE' });
      reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر الحذف', 'error');
    }
  };
  const gps = async () => {
    try {
      const p = await currentPosition();
      setForm((f) => ({ ...f!, latitude: p.latitude, longitude: p.longitude }));
    } catch (e: any) {
      toast(e?.message ?? 'تعذر تحديد الموقع', 'error');
    }
  };
  const fromLink = () => {
    const p = parseCoordinates(paste);
    if (!p) return toast('لم أجد إحداثيات. انسخ الرابط الكامل من خرائط Google.', 'error');
    setForm((f) => ({ ...f!, latitude: p.latitude, longitude: p.longitude }));
    setPaste('');
  };

  if (form) {
    const city = cities.find((c) => c.id === form.city);
    const temporary = form.kind === 'bazaar' || form.kind === 'exhibition';
    return (
      <Screen style={{ maxWidth: 680 }}>
        <SectionTitle title={form.id ? 'تعديل نقطة البيع' : 'نقطة بيع جديدة'} />
        <Card>
          <Chips options={POINT_KINDS} value={form.kind} onChange={(v) => v && set('kind')(v)} />
          {form.kind === 'home' ? <Notice tone="warning" text="العنوان والموقع يظهران للجميع. إذا كان بيتك فاكتفِ بالحي أو أقرب معلم." /> : null}
          <Field label="الاسم *" value={form.name} onChangeText={set('name')} placeholder="مثال: محل وسط البلد" />
          <Select label="المدينة *" options={cities.map((c) => ({ value: c.id, label: c.name }))} value={form.city} onChange={set('city')} />
          {city?.areas.length ? <Select label="المنطقة" allowNone options={city.areas.map((a) => ({ value: a.id, label: a.name }))} value={form.area} onChange={set('area')} /> : null}
          <Field label="العنوان كما يظهر للزبائن *" value={form.address} onChangeText={set('address')} placeholder="الشارع أو أقرب معلم" />
          <Field label="الدوام" value={form.hours} onChangeText={set('hours')} placeholder="السبت - الخميس 9 - 6" />
          <Field label="هاتف للنشر" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
          {temporary ? (
            <Row>
              <View style={{ flex: 1 }}><Field label="من تاريخ" value={form.starts_on} onChangeText={set('starts_on')} placeholder="2026-12-20" /></View>
              <View style={{ flex: 1 }}><Field label="حتى تاريخ" value={form.ends_on} onChangeText={set('ends_on')} placeholder="2026-12-23" /></View>
            </Row>
          ) : null}
        </Card>
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <T weight="bold">الموقع على الخريطة (اختياري)</T>
            {form.latitude !== null ? <Badge text="محدد" tone="success" /> : null}
          </Row>
          <Button small variant="outline" icon="locate-outline" title="أنا الآن في المكان" onPress={gps} />
          <Field value={paste} onChangeText={setPaste} placeholder="أو الصق رابط الموقع من خرائط Google" />
          {paste ? <Button small variant="outline" title="استخدم الرابط" onPress={fromLink} /> : null}
          {form.latitude !== null ? <Button small variant="ghost" title="إزالة الموقع" onPress={() => setForm({ ...form, latitude: null, longitude: null })} /> : null}
        </Card>
        {formError ? <ErrorView message={formError} /> : null}
        <Button title="حفظ" onPress={save} disabled={!form.name.trim() || !form.city || !form.address.trim()} disabledReason="أكمل الحقول المطلوبة (*)" />
        <Button title="إلغاء" variant="ghost" onPress={() => setForm(null)} />
      </Screen>
    );
  }
  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Button title="إضافة نقطة بيع أو بازار" icon="add-circle-outline" onPress={() => { setFormError(null); setForm({ ...EMPTY }); }} />
      {loading && !data ? <Loading /> : error ? <ErrorView message={error} onRetry={reload} /> : !data?.length ? (
        <Empty icon="storefront-outline" title="لم تضف نقاط بيع بعد" subtitle="أضف محلك أو البازار الذي تشارك فيه ليزورك الزبائن." />
      ) : data.map((p) => (
        <SalePointCard key={p.id} point={p}>
          <Row>
            <Button small variant="secondary" title="تعديل" icon="create-outline" onPress={() => { setFormError(null); setForm({
              id: p.id, name: p.name, kind: p.kind, city: p.city, area: p.area, address: p.address, hours: p.hours, phone: p.phone,
              latitude: p.latitude, longitude: p.longitude, starts_on: p.starts_on ?? '', ends_on: p.ends_on ?? '',
            }); }} />
            <Button small variant="ghost" title="حذف" icon="trash-outline" onPress={() => remove(p)} />
          </Row>
        </SalePointCard>
      ))}
      <T size={12} color={colors.muted}>تظهر نقاط البيع في صفحة مشروعك وفي «نقاط البيع والبازارات».</T>
    </Screen>
  );
}
