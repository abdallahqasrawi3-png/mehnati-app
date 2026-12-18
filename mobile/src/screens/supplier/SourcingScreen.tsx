import React, { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError } from '../../api/client';
import { Address, Paged, SourcingOffer, SourcingRequest } from '../../api/types';
import { useAuth } from '../../auth';
import { confirm, useToast } from '../../feedback';
import { useApi } from '../../hooks';
import { UNITS, useRefData } from '../../refdata';
import { colors, dateText, money, qty, space } from '../../theme';
import { Badge, Button, Card, Chips, Empty, ErrorView, Field, KV, Loading, Notice, Row, Screen, Select, T } from '../../ui';

const TONES: Record<string, any> = { open: 'warning', agreed: 'success', closed: 'neutral' };

/** original supplier -> the linking supplier -> the business */
function Chain({ origin, supplier, business }: { origin: string; supplier: string; business: string }) {
  const links = [...(origin ? [{ role: 'المورّد الأصلي', name: origin }] : []), { role: origin ? 'الوسيط' : 'المورّد', name: supplier }, { role: 'صاحب العمل', name: business }];
  return (
    <Row gap={4}>
      {links.map((l, i) => (
        <React.Fragment key={l.role}>
          {i ? <Ionicons name="arrow-back" size={16} color={colors.gold} /> : null}
          <View style={{ flex: 1, backgroundColor: colors.primarySoft, borderRadius: 8, padding: 6 }}>
            <T size={11} color={colors.muted} center>{l.role}</T>
            <T size={12} weight="bold" center numberOfLines={2}>{l.name}</T>
          </View>
        </React.Fragment>
      ))}
    </Row>
  );
}

function NewRequest({ onDone }: { onDone: () => void }) {
  const { materialCategories } = useRefData();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', details: '', category: null as number | null, quantity: '', unit: 'piece', needed_by: '' });
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const set = (k: string) => (v: any) => setForm((f) => ({ ...f, [k]: v }));
  if (!open) return <Button icon="add-circle-outline" title="اطلب مادة أو مستلزمات" onPress={() => setOpen(true)} />;
  const send = async () => {
    setError(null);
    try {
      await api('/sourcing/', { method: 'POST', body: { ...form, needed_by: form.needed_by || null } });
      toast('تم نشر الطلب وإشعار الموردين الوسطاء.');
      setOpen(false);
      setForm({ title: '', details: '', category: null, quantity: '', unit: 'piece', needed_by: '' });
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'تعذر الإرسال');
    }
  };
  return (
    <Card>
      <T weight="bold">ماذا تحتاج لعملك؟</T>
      <Field label="المادة المطلوبة *" value={form.title} onChangeText={set('title')} placeholder="مثال: قماش كتان أبيض" />
      <Field label="التفاصيل" value={form.details} onChangeText={set('details')} multiline placeholder="المواصفات، اللون، الجودة…" />
      <Select label="الصنف" allowNone options={materialCategories.map((c) => ({ value: c.id, label: c.name }))} value={form.category} onChange={set('category')} />
      <Field label="الكمية *" value={form.quantity} onChangeText={set('quantity')} keyboardType="decimal-pad" />
      <Chips options={UNITS} value={form.unit} onChange={(v) => v && set('unit')(v)} />
      <Field label="أحتاجها قبل" value={form.needed_by} onChangeText={set('needed_by')} placeholder="2026-12-31" />
      {error ? <ErrorView message={error} /> : null}
      <Button title="نشر الطلب" onPress={send} disabled={!form.title.trim() || !(Number(form.quantity) > 0)} disabledReason="اكتب المادة والكمية" />
      <Button small variant="ghost" title="إلغاء" onPress={() => setOpen(false)} />
    </Card>
  );
}

/** The business accepts an offer, and a normal purchase order opens between the two. */
function ReceivedOffer({ request, offer, onDone, navigation }: { request: SourcingRequest; offer: SourcingOffer; onDone: () => void; navigation: any }) {
  const toast = useToast();
  const { pickup_available: pickup, delivery_available: delivery } = offer.supplier;
  const [fulfillment, setFulfillment] = useState(pickup ? 'pickup' : 'delivery');
  const [address, setAddress] = useState<number | null>(null);
  const addresses = useApi<Address[]>(request.status === 'open' && delivery ? '/addresses/' : null);
  const accept = async () => {
    if (!(await confirm(`الاتفاق مع ${offer.supplier.name}؟`, `يُفتح طلب شراء بقيمة ${money(offer.total)} ويُغلق طلب التوريد.`))) return;
    try {
      const r = await api<SourcingRequest>(`/sourcing/${request.id}/accept/`, { method: 'POST', body: { offer: offer.id, fulfillment, address_id: fulfillment === 'delivery' ? address : null } });
      toast('تم الاتفاق وفُتح طلب الشراء.');
      onDone();
      const po = r.offers.find((o) => o.is_accepted)?.purchase_order;
      if (po) navigation.navigate('Order', { kind: 'purchase', id: po });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر الاتفاق', 'error');
    }
  };
  return (
    <View style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: space.sm, gap: space.sm }}>
      <Chain origin={offer.origin_name} supplier={offer.supplier.name} business={request.business_name} />
      <Row style={{ justifyContent: 'space-between' }}>
        <T weight="bold" color={colors.primary}>{money(offer.unit_price)} لكل {request.unit_display}</T>
        <T size={13}>المجموع {money(offer.total)} · خلال {offer.delivery_days} يوم</T>
      </Row>
      {offer.note ? <T size={13} color={colors.muted}>{offer.note}</T> : null}
      {request.status === 'open' ? (
        <>
          {pickup && delivery ? <Chips options={[{ value: 'pickup', label: 'أستلم من المورّد' }, { value: 'delivery', label: 'توصيل' }]} value={fulfillment} onChange={(v) => v && setFulfillment(v)} /> : null}
          {fulfillment === 'delivery' ? (
            addresses.data?.length ? <Chips options={addresses.data.map((a) => ({ value: a.id, label: `${a.label}: ${a.city_name}` }))} value={address} onChange={setAddress} />
              : <Button small variant="ghost" icon="add" title="أضف عنوان التوصيل" onPress={() => navigation.navigate('Addresses')} />
          ) : null}
          <Button small icon="checkmark-circle-outline" title="أوافق على هذا العرض" onPress={accept} disabled={fulfillment === 'delivery' && !address} disabledReason="اختر عنوان التوصيل" />
        </>
      ) : offer.is_accepted && offer.purchase_order ? (
        <Button small variant="outline" icon="receipt-outline" title={`طلب الشراء #${offer.purchase_order}`} onPress={() => navigation.navigate('Order', { kind: 'purchase', id: offer.purchase_order })} />
      ) : null}
    </View>
  );
}

function MyOffer({ request, onDone, navigation }: { request: SourcingRequest; onDone: () => void; navigation: any }) {
  const toast = useToast();
  const mine = request.offers[0];
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState({ unit_price: mine?.unit_price ?? '', delivery_days: String(mine?.delivery_days ?? ''), origin_name: mine?.origin_name ?? '', note: mine?.note ?? '' });
  const set = (k: string) => (v: any) => setForm((f) => ({ ...f, [k]: v }));
  const send = async () => {
    try {
      await api(`/sourcing/${request.id}/offer/`, { method: 'POST', body: { ...form, delivery_days: Number(form.delivery_days) || 0 } });
      toast('تم إرسال عرضك لصاحب العمل.');
      setEdit(false);
      onDone();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر الإرسال', 'error');
    }
  };
  if (!edit) {
    return (
      <View style={{ gap: space.sm }}>
        {mine ? (
          <>
            <Chain origin={mine.origin_name} supplier={mine.supplier.name} business={request.business_name} />
            <T size={13}>عرضك: {money(mine.unit_price)} لكل {request.unit_display} · المجموع {money(mine.total)}</T>
          </>
        ) : null}
        {request.status === 'open' ? <Button small variant={mine ? 'outline' : 'primary'} icon="pricetag-outline" title={mine ? 'تعديل عرضي' : 'قدّم عرضًا'} onPress={() => setEdit(true)} />
          : mine?.is_accepted && mine.purchase_order ? <Button small title={`قُبل عرضك · طلب الشراء #${mine.purchase_order}`} onPress={() => navigation.navigate('Order', { kind: 'purchase', id: mine.purchase_order })} />
            : null}
      </View>
    );
  }
  return (
    <View style={{ gap: space.sm }}>
      <Field label="اسم المورّد الأصلي (إذا كنت وسيطًا)" value={form.origin_name} onChangeText={set('origin_name')} placeholder="المصنع أو المستورد الذي تجلب منه" />
      <Row>
        <View style={{ flex: 1 }}><Field label={`السعر لكل ${request.unit_display} ₪ *`} value={String(form.unit_price)} onChangeText={set('unit_price')} keyboardType="decimal-pad" /></View>
        <View style={{ flex: 1 }}><Field label="يصل خلال (أيام) *" value={form.delivery_days} onChangeText={set('delivery_days')} keyboardType="numeric" /></View>
      </Row>
      <Field value={form.note} onChangeText={set('note')} placeholder="ملاحظة لصاحب العمل" />
      <Button title="إرسال العرض" onPress={send} disabled={!(Number(form.unit_price) > 0) || form.delivery_days === ''} />
      <Button small variant="ghost" title="إلغاء" onPress={() => setEdit(false)} />
    </View>
  );
}

export default function SourcingScreen({ route, navigation }: any) {
  const { me } = useAuth();
  const toast = useToast();
  const isBusiness = !!me?.business_profile_id;
  const isSupplier = !!me?.supplier_profile_id;
  const wanted = route.params?.role;
  const [role, setRole] = useState<string>(wanted === 'supplier' || wanted === 'business' ? wanted : isBusiness ? 'business' : 'supplier');
  const allowed = role === 'business' ? isBusiness : isSupplier;
  const { data, error, loading, reload } = useApi<Paged<SourcingRequest>>(allowed ? '/sourcing/' : null, { role });
  const close = async (r: SourcingRequest) => {
    if (!(await confirm('إغلاق طلب التوريد؟', 'لن يصلك عليه عروض جديدة.'))) return;
    try {
      await api(`/sourcing/${r.id}/close/`, { method: 'POST', body: {} });
      reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر الإغلاق', 'error');
    }
  };
  return (
    <Screen refreshing={loading} onRefresh={reload}>
      {isBusiness && isSupplier ? <Chips options={[{ value: 'business', label: 'طلباتي كصاحب عمل' }, { value: 'supplier', label: 'طلبات أوفّرها كمورّد' }]} value={role} onChange={(v) => v && setRole(v)} /> : null}
      {!allowed ? <Notice text={role === 'business' ? 'طلبات التوريد لأصحاب الأعمال. أنشئ ملف عملك من «حسابي».' : 'هذه الصفحة للمورّدين. سجّل كمورّد من «حسابي».'} /> : (
        <>
          <Notice text={role === 'business' ? 'اكتب ما تحتاجه، ويصلك المورّد الوسيط بعروض من المورّد الأصلي. قارن واختر.' : 'أصحاب أعمال يبحثون عن مواد. اجلبها من المورّد الأصلي وقدّم عرضك.'} />
          {role === 'business' ? <NewRequest onDone={reload} /> : null}
          {loading && !data ? <Loading /> : error ? <ErrorView message={error} onRetry={reload} /> : !data?.results.length ? (
            <Empty icon="git-network-outline" title={role === 'business' ? 'لا توجد طلبات توريد بعد' : 'لا توجد طلبات مفتوحة الآن'} />
          ) : data.results.map((r) => (
            <Card key={r.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T weight="bold" style={{ flex: 1 }}>{r.title}</T>
                <Badge text={r.status_display} tone={TONES[r.status]} />
              </Row>
              <KV k="الكمية" v={`${qty(r.quantity)} ${r.unit_display}`} />
              {role === 'supplier' ? <KV k="صاحب العمل" v={`${r.business_name} · ${r.city_name}`} /> : null}
              {r.needed_by ? <KV k="مطلوبة قبل" v={dateText(r.needed_by)} /> : null}
              {r.details ? <T size={13}>{r.details}</T> : null}
              {role === 'supplier' ? <MyOffer request={r} onDone={reload} navigation={navigation} /> : (
                <>
                  <T size={13} color={colors.muted}>{r.offers_count ? `وصلك ${r.offers_count} عرض` : 'بانتظار عروض المورّدين'}</T>
                  {r.offers.map((o) => <ReceivedOffer key={o.id} request={r} offer={o} onDone={reload} navigation={navigation} />)}
                  {r.status === 'open' ? <Button small variant="ghost" title="إغلاق الطلب" onPress={() => close(r)} /> : null}
                </>
              )}
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
