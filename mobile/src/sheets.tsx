import React, { createContext, ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError, imageUrl } from './api/client';
import { Address, Offer } from './api/types';
import { useAuth } from './auth';
import { useCompare } from './compare';
import { useToast } from './feedback';
import { go } from './nav';
import { useRefData } from './refdata';
import { colors, dateText, money, radius, space } from './theme';
import { Button, Card, Chips, ErrorView, Field, Loading, Notice, Row, Select, Stars, T, Thumb } from './ui';
import { prepText, QtyStepper, StarPicker } from './widgets';

type SheetsState = { openOrder: (offer: Offer) => void; openRating: (offer: Offer) => void };
const Ctx = createContext<SheetsState>(null as any);
/** «اطلب الآن» and «التقييم والمنافسون» open over the current page, so the customer never loses the search. */
export const useSheets = () => useContext(Ctx);

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const wide = width >= 640;
  return (
    <Modal visible transparent animationType={wide ? 'fade' : 'slide'} onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: wide ? 'center' : 'flex-end', alignItems: 'center' }}>
        <Pressable onPress={onClose} accessibilityLabel="إغلاق" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)' }} />
        <View style={{
          width: '100%', maxWidth: 560, maxHeight: height * 0.9, backgroundColor: colors.bg, overflow: 'hidden',
          borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, borderBottomLeftRadius: wide ? radius.lg : 0, borderBottomRightRadius: wide ? radius.lg : 0,
        }}>
          <Row style={{ justifyContent: 'space-between', padding: space.md, backgroundColor: colors.card, borderBottomWidth: 1, borderColor: colors.border }}>
            <T weight="bold" size={17} style={{ flex: 1 }} numberOfLines={1}>{title}</T>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="إغلاق"><Ionicons name="close" size={24} color={colors.text} /></Pressable>
          </Row>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.md, gap: space.md, paddingBottom: space.xl }}>{children}</ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------- one-step order
/** A first address needs only what the seller must know to reach the customer. */
function QuickAddress({ onSaved }: { onSaved: (a: Address) => void }) {
  const { me } = useAuth();
  const { cities } = useRefData();
  const [form, setForm] = useState({ phone: me?.phone ?? '', city: me?.city ?? (null as number | null), street: '' });
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    try {
      onSaved(await api<Address>('/addresses/', { method: 'POST', body: { ...form, label: 'المنزل', recipient_name: me!.full_name } }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'تعذر حفظ العنوان');
    }
  };
  return (
    <Card>
      <T weight="semibold">وين نوصّل الطلب؟</T>
      <Select options={cities.map((c) => ({ value: c.id, label: c.name }))} value={form.city} onChange={(city) => setForm({ ...form, city })} placeholder="المدينة" />
      <Field value={form.street} onChangeText={(street) => setForm({ ...form, street })} placeholder="الشارع أو أقرب معلم" />
      <Field value={form.phone} onChangeText={(phone) => setForm({ ...form, phone })} placeholder="رقم الهاتف" keyboardType="phone-pad" />
      {error ? <T size={13} color={colors.danger}>{error}</T> : null}
      <Button small variant="outline" title="استخدم هذا العنوان" onPress={save} disabled={!form.city || !form.street.trim() || !form.phone.trim()} />
    </Card>
  );
}

function OrderSheet({ offer, onClose, onLogin }: { offer: Offer; onClose: () => void; onLogin: () => void }) {
  const { me } = useAuth();
  const { pickup_available: pickup, delivery_available: delivery } = offer.business;
  const [q, setQ] = useState(1);
  const [fulfillment, setFulfillment] = useState<'pickup' | 'delivery'>(pickup ? 'pickup' : 'delivery');
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [addressId, setAddressId] = useState<number | null>(null);
  const [notes, setNotes] = useState('');
  const [withNote, setWithNote] = useState(offer.offer_type !== 'ready');
  const [error, setError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<any>(null);

  useEffect(() => {
    if (!me || !delivery) return;
    api<Address[]>('/addresses/')
      .then((list) => {
        setAddresses(list);
        setAddressId((cur) => cur ?? list[0]?.id ?? null);
      })
      .catch(() => setAddresses([]));
  }, [me?.id, delivery]);

  const place = async () => {
    setError(null);
    try {
      setPlaced(await api('/sales-orders/', {
        method: 'POST',
        body: { items: [{ offer_id: offer.id, quantity: q }], fulfillment, address_id: fulfillment === 'delivery' ? addressId : null, notes },
      }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'تعذر إنشاء الطلب');
    }
  };

  if (placed) {
    return (
      <Sheet title="تم إرسال الطلب" onClose={onClose}>
        <View style={{ alignItems: 'center', gap: space.sm }}>
          <Ionicons name="checkmark-circle" size={64} color={colors.success} />
          <T weight="bold" size={18} center>طلبك رقم #{placed.id} وصل إلى {offer.business.name}</T>
          <T center color={colors.muted}>المجموع {money(placed.total)}. سيصلك إشعار عند قبوله، والدفع مباشرة مع البائع.</T>
        </View>
        <Button title="متابعة الطلب" icon="receipt-outline" onPress={() => { onClose(); go('Order', { kind: 'sales', id: placed.id }); }} />
        <Button title="أكمل التصفح" variant="ghost" onPress={onClose} />
      </Sheet>
    );
  }

  const needsAddress = fulfillment === 'delivery' && !addressId;
  return (
    <Sheet title="اطلب الآن" onClose={onClose}>
      <Card>
        <Row style={{ alignItems: 'flex-start' }}>
          <Thumb uri={imageUrl(offer.images[0]?.image)} size={64} />
          <View style={{ flex: 1 }}>
            <T weight="bold" numberOfLines={2}>{offer.title}</T>
            <T size={13} color={colors.muted}>{offer.business.name} · {prepText(offer.preparation_days)}</T>
            <T weight="bold" color={colors.primary}>{money(offer.price)} <T size={12} color={colors.muted}>{offer.price_unit}</T></T>
          </View>
        </Row>
        <Row style={{ justifyContent: 'space-between' }}>
          <T weight="semibold">الكمية</T>
          <QtyStepper value={q} onChange={setQ} max={offer.available_quantity ?? 99} />
        </Row>
        {pickup && delivery ? (
          <Row style={{ justifyContent: 'space-between' }} wrap>
            <T weight="semibold">الاستلام</T>
            <Chips options={[{ value: 'pickup', label: 'آخذه بنفسي' }, { value: 'delivery', label: 'توصيل' }]} value={fulfillment} onChange={(v) => v && setFulfillment(v as any)} />
          </Row>
        ) : <T size={13} color={colors.muted}>{pickup ? 'الاستلام من البائع.' : 'يصلك بالتوصيل.'}</T>}
        {me && fulfillment === 'delivery' && addresses?.length ? (
          <Chips options={addresses.map((a) => ({ value: a.id, label: `${a.label}: ${a.city_name}` }))} value={addressId} onChange={(v) => v && setAddressId(v)} />
        ) : null}
        {withNote ? (
          <Field value={notes} onChangeText={setNotes} multiline placeholder={offer.offer_type === 'service' ? 'الموعد المناسب وأي تفاصيل (اختياري)' : 'المقاس، اللون، الكتابة… (اختياري)'} />
        ) : <Button small variant="ghost" icon="create-outline" title="إضافة ملاحظة" onPress={() => setWithNote(true)} />}
      </Card>
      {me && needsAddress ? (
        addresses === null ? <Loading /> : <QuickAddress onSaved={(a) => { setAddresses([a]); setAddressId(a.id); }} />
      ) : null}
      {error ? <ErrorView message={error} /> : null}
      {me ? (
        <Button title={`تأكيد الطلب · ${money(Number(offer.price) * q)}`} icon="checkmark-circle-outline" onPress={place} disabled={needsAddress} disabledReason="أضف عنوان التوصيل أولًا" />
      ) : (
        <Button title="سجّل الدخول لتأكيد الطلب" icon="log-in-outline" onPress={onLogin} />
      )}
      <T size={12} color={colors.muted} center>لا يوجد دفع إلكتروني. {fulfillment === 'delivery' ? 'يحدد البائع تكلفة التوصيل بعد القبول.' : 'تدفع للبائع عند الاستلام.'}</T>
    </Sheet>
  );
}

// ---------------------------------------------------------------- rating and competitors
type RatingData = {
  business: { id: number; name: string; rating_avg: string; rating_count: number };
  distribution: { stars: number; count: number }[];
  latest: { id: number; rating: number; comment: string; customer_name: string; created_at: string }[];
  rateable_order: number | null;
  my_review: { id: number; rating: number; comment: string } | null;
  is_own: boolean;
  competitors: Offer[];
};

function RateBox({ data, onDone }: { data: RatingData; onDone: () => void }) {
  const { me } = useAuth();
  const toast = useToast();
  const editing = data.rateable_order ? null : data.my_review;
  const [rating, setRating] = useState(editing?.rating ?? 0);
  const [comment, setComment] = useState(editing?.comment ?? '');
  const send = async () => {
    try {
      if (editing) await api(`/reviews/${editing.id}/`, { method: 'PATCH', body: { rating, comment } });
      else await api('/reviews/', { method: 'POST', body: { order: data.rateable_order, rating, comment } });
      toast('شكرًا، تم حفظ تقييمك.');
      onDone();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر حفظ التقييم', 'error');
    }
  };
  if (data.is_own) return <Notice text="هذا مشروعك. التقييم للزبائن فقط." />;
  if (!data.rateable_order && !editing) {
    return <Notice text={me ? 'تقدر تقيّم من هنا بعد أن يكتمل أول طلب لك من هذا المشروع. هكذا تبقى التقييمات من زبائن حقيقيين.' : 'سجّل الدخول لتقيّم. التقييم متاح لمن أكمل طلبًا من هذا المشروع.'} />;
  }
  return (
    <Card style={{ borderColor: colors.gold, borderWidth: 1.5 }}>
      <T weight="bold" center>{editing ? 'عدّل تقييمك' : `قيّم طلبك رقم #${data.rateable_order}`}</T>
      <StarPicker value={rating} onChange={setRating} />
      <Field value={comment} onChangeText={setComment} multiline placeholder="شو رأيك بالمنتج والتعامل؟ (اختياري)" />
      <Button title={editing ? 'حفظ التعديل' : 'إرسال التقييم'} onPress={send} disabled={!rating} disabledReason="اختر عدد النجوم" />
    </Card>
  );
}

function RatingSheet({ offer, onClose, onRated, onOrder }: { offer: Offer; onClose: () => void; onRated: () => void; onOrder: (o: Offer) => void }) {
  const compare = useCompare();
  const [data, setData] = useState<RatingData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    setError(null);
    api<RatingData>(`/offers/${offer.id}/ratings/`).then(setData).catch((e) => setError(e instanceof ApiError ? e.message : 'تعذر تحميل التقييم'));
  };
  useEffect(load, [offer.id]);
  const picked = compare.picked.offers.map((x) => x.id);
  const top = data ? Math.max(...data.distribution.map((d) => d.count), 1) : 1;
  return (
    <Sheet title={`تقييم ${offer.business.name}`} onClose={onClose}>
      {error ? <ErrorView message={error} onRetry={load} /> : !data ? <Loading /> : (
        <>
          <Card>
            <Row gap={space.lg}>
              <View style={{ alignItems: 'center' }}>
                <T weight="bold" size={34} center>{data.business.rating_count ? Number(data.business.rating_avg).toFixed(1) : '—'}</T>
                <T size={12} color={colors.muted} center>{data.business.rating_count ? `${data.business.rating_count} تقييم` : 'لا تقييمات بعد'}</T>
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                {data.distribution.map((d) => (
                  <Row key={d.stars} gap={6}>
                    <T size={12} style={{ width: 24 }}>{d.stars}★</T>
                    <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' }}>
                      <View style={{ width: `${(d.count / top) * 100}%`, height: 8, backgroundColor: colors.gold }} />
                    </View>
                    <T size={12} color={colors.muted} style={{ width: 22 }}>{d.count}</T>
                  </Row>
                ))}
              </View>
            </Row>
          </Card>
          <RateBox key={`${data.rateable_order}-${data.my_review?.id}`} data={data} onDone={() => { load(); onRated(); }} />
          {data.latest.map((r) => (
            <Card key={r.id}>
              <Row style={{ justifyContent: 'space-between' }}><T weight="semibold">{r.customer_name}</T><Stars value={r.rating} /></Row>
              {r.comment ? <T>{r.comment}</T> : null}
              <T size={12} color={colors.muted}>{dateText(r.created_at)}</T>
            </Card>
          ))}
          <T weight="bold" size={16}>المنافسون في «{offer.category.name}»</T>
          {!data.competitors.length ? <T color={colors.muted}>لا يوجد منافس في هذا الصنف حاليًا.</T> : data.competitors.map((c) => (
            <Card key={c.id} style={{ padding: space.md }}>
              <Row>
                <Thumb uri={imageUrl(c.images[0]?.image)} size={52} />
                <View style={{ flex: 1 }}>
                  <T weight="semibold" numberOfLines={1}>{c.title}</T>
                  <T size={12} color={colors.muted} numberOfLines={1}>{c.business.name}</T>
                  <Row gap={space.md}>
                    <Stars value={c.business.rating_avg} count={c.business.rating_count} />
                    <T size={13} weight="bold" color={colors.primary}>{money(c.price)}</T>
                  </Row>
                </View>
                <Button small variant={picked.includes(c.id) ? 'primary' : 'outline'} title={picked.includes(c.id) ? 'أُضيف' : 'قارن'}
                  onPress={() => (picked.length === 0 ? compare.start(offer, c) : compare.toggle('offers', c))} />
              </Row>
            </Card>
          ))}
          {picked.length >= 2 ? (
            <Button title={`قارن ${picked.length} جنب بعض`} variant="gold" icon="git-compare-outline"
              onPress={() => { onClose(); go('Compare', { kind: 'offers', ids: picked.join(',') }); }} />
          ) : null}
          {offer.is_orderable && !data.is_own ? <Button title="اطلب هذا المنتج" icon="flash-outline" onPress={() => onOrder(offer)} /> : null}
          <Button title="صفحة المشروع وكل التقييمات" variant="ghost" onPress={() => { onClose(); go('Business', { id: offer.business.id }); }} />
        </>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------- provider
const ratedListeners = new Set<() => void>();
/** Search results refresh their stars after a rating is saved. */
export function useAfterRating(fn: () => void) {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    const call = () => ref.current();
    ratedListeners.add(call);
    return () => { ratedListeners.delete(call); };
  }, []);
}

export function SheetsProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const [order, setOrder] = useState<Offer | null>(null);
  const [rating, setRating] = useState<Offer | null>(null);
  const waiting = useRef<Offer | null>(null);

  // Came back from the login page: continue the same order.
  useEffect(() => {
    const offer = waiting.current;
    if (!me || !me.active_role || !offer) return;
    waiting.current = null;
    if (offer.business.id !== me.business_profile_id) setOrder(offer);
  }, [me]);

  const value = useMemo(() => ({ openOrder: setOrder, openRating: setRating }), []);
  return (
    <Ctx.Provider value={value}>
      {children}
      {rating ? (
        <RatingSheet offer={rating} onClose={() => setRating(null)} onRated={() => ratedListeners.forEach((f) => f())}
          onOrder={(o) => { setRating(null); setOrder(o); }} />
      ) : null}
      {order ? (
        <OrderSheet key={order.id} offer={order} onClose={() => setOrder(null)}
          onLogin={() => { waiting.current = order; setOrder(null); go('Login'); }} />
      ) : null}
    </Ctx.Provider>
  );
}
