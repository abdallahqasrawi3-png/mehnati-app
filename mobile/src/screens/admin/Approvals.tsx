import React, { useState } from 'react';
import { Image, View } from 'react-native';
import { api, ApiError } from '../../api/client';
import { License, Paged } from '../../api/types';
import { confirm, useToast } from '../../feedback';
import { useApi } from '../../hooks';
import { colors, dateText, money, qty, radius } from '../../theme';
import { Badge, Button, Card, Chips, Empty, ErrorView, Field, KV, Loading, Row, T } from '../../ui';

/** Approve at once, or reject with a reason that the applicant will read. */
function Decision({ approve, onDecide }: { approve: string; onDecide: (ok: boolean, reason: string) => Promise<void> }) {
  const toast = useToast();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const decide = async (ok: boolean) => {
    try {
      await onDecide(ok, ok ? '' : reason.trim());
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر حفظ القرار', 'error');
    }
  };
  if (rejecting) {
    return (
      <View style={{ gap: 8 }}>
        <Field value={reason} onChangeText={setReason} placeholder="سبب الرفض: ما المطلوب تعديله؟" />
        <Row>
          <Button small variant="danger" title="تأكيد الرفض" onPress={() => decide(false)} disabled={!reason.trim()} />
          <Button small variant="ghost" title="رجوع" onPress={() => setRejecting(false)} />
        </Row>
      </View>
    );
  }
  return (
    <Row>
      <Button small icon="checkmark-circle-outline" title={approve} onPress={() => decide(true)} />
      <Button small variant="outline" icon="close-circle-outline" title="رفض" onPress={() => setRejecting(true)} />
    </Row>
  );
}

const PROFILE_TABS = [{ value: 'pending', label: 'بانتظار الموافقة' }, { value: 'active', label: 'موافق عليها' }, { value: 'rejected', label: 'مرفوضة' }];

/** Requests to join as a business owner or a supplier. */
export function JoinRequests() {
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const { data, error, loading, reload } = useApi<any[]>('/admin/profiles/profiles/', { status });
  return (
    <>
      <Chips options={PROFILE_TABS} value={status} onChange={(v) => v && setStatus(v)} />
      {loading && !data ? <Loading /> : error ? <ErrorView message={error} onRetry={reload} /> : !data?.length ? <Empty icon="people-outline" title="لا توجد طلبات" /> : data.map((p) => (
        <Card key={`${p.kind}${p.id}`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T weight="bold" style={{ flex: 1 }}>{p.name}</T>
            <Badge text={p.kind === 'business' ? 'صاحب عمل' : 'مورّد'} tone="primary" />
          </Row>
          <KV k="مقدّم الطلب" v={p.owner_name} />
          <KV k="البريد" v={p.owner} />
          {p.phone ? <KV k="الهاتف" v={p.phone} /> : null}
          <KV k={p.kind === 'business' ? 'النشاط' : 'نوع المورّد'} v={`${p.role_detail} · ${p.city}`} />
          <KV k="الرخصة" v={p.is_licensed ? 'معتمدة' : 'غير معتمدة بعد'} />
          <KV k="تاريخ الطلب" v={dateText(p.created_at)} />
          {p.description ? <T size={13}>{p.description}</T> : null}
          {p.review_note ? <T size={13} color={colors.muted}>ملاحظة القرار: {p.review_note}</T> : null}
          {p.status === 'pending' ? (
            <Decision approve="موافقة" onDecide={async (ok, reason) => {
              await api(`/admin/profiles/${p.kind}/${p.id}/`, { method: 'POST', body: { status: ok ? 'active' : 'rejected', reason } });
              toast(ok ? 'تمت الموافقة وإشعار صاحب الطلب.' : 'تم الرفض وإشعار صاحب الطلب.');
              reload();
            }} />
          ) : null}
        </Card>
      ))}
    </>
  );
}

type AdminLicense = License & { owner_name: string; owner_email: string; profile_name: string | null };

export function Licenses() {
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const { data, error, loading, reload } = useApi<Paged<AdminLicense>>('/admin/licenses/', { status });
  return (
    <>
      <Chips options={[{ value: 'pending', label: 'قيد الفحص' }, { value: 'approved', label: 'معتمدة' }, { value: 'rejected', label: 'مرفوضة' }]} value={status} onChange={(v) => v && setStatus(v)} />
      {loading && !data ? <Loading /> : error ? <ErrorView message={error} onRetry={reload} /> : !data?.results.length ? <Empty icon="ribbon-outline" title="لا توجد رخص" /> : data.results.map((l) => (
        <Card key={l.id}>
          <T weight="bold">{l.profile_name ?? l.owner_name}</T>
          <KV k="صاحبها" v={`${l.owner_name} · ${l.role_display}`} />
          <KV k="رقم الرخصة" v={l.number} />
          <KV k="الجهة" v={l.issuer} />
          <KV k="تنتهي في" v={l.expires_on ? dateText(l.expires_on) : 'غير محدد'} />
          <Image source={{ uri: l.image_url }} style={{ width: '100%', height: 320, borderRadius: radius.md, backgroundColor: colors.border }} resizeMode="contain" accessibilityLabel="صورة الرخصة" />
          {l.admin_note ? <T size={13} color={colors.muted}>ملاحظة القرار: {l.admin_note}</T> : null}
          {l.status === 'pending' ? (
            <Decision approve="اعتماد الرخصة" onDecide={async (ok, note) => {
              await api(`/admin/licenses/${l.id}/decide/`, { method: 'POST', body: { status: ok ? 'approved' : 'rejected', note } });
              toast(ok ? 'تم اعتماد الرخصة.' : 'تم رفض الرخصة.');
              reload();
            }} />
          ) : null}
        </Card>
      ))}
    </>
  );
}

/** The whole product database. Only administrators can open it. */
export function ProductsDatabase() {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<string | null>(null);
  const { data, error, loading, reload } = useApi<any>('/admin/products/', { q });
  const toggle = async (p: any) => {
    if (!(await confirm(p.is_available ? `إيقاف بيع «${p.title}»؟` : `إعادة «${p.title}» للبيع؟`))) return;
    try {
      await api('/admin/products/', { method: 'POST', body: { kind: p.kind, id: p.id, is_available: !p.is_available } });
      reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر التحديث', 'error');
    }
  };
  const rows = (data?.results ?? []).filter((p: any) => !kind || p.kind === kind);
  return (
    <>
      <Field value={q} onChangeText={setQ} placeholder="ابحث باسم المنتج أو صاحبه أو الصنف" />
      {data ? (
        <Chips allowNone options={[{ value: 'offer', label: `منتجات وخدمات (${data.offers_count})` }, { value: 'material', label: `مواد خام (${data.materials_count})` }]} value={kind} onChange={setKind} />
      ) : null}
      {loading && !data ? <Loading /> : error ? <ErrorView message={error} onRetry={reload} /> : !rows.length ? <Empty title="لا توجد منتجات" /> : rows.map((p: any) => (
        <Card key={`${p.kind}${p.id}`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T weight="bold">{p.title}</T>
              <T size={13} color={colors.muted}>{p.shop} · {p.category}</T>
              <T size={12} color={colors.muted}>{p.owner}</T>
            </View>
            <T weight="bold" color={colors.primary}>{money(p.price)}</T>
          </Row>
          <Row style={{ justifyContent: 'space-between' }} wrap>
            <T size={12} color={colors.muted}>{p.photos} صورة · المخزون {qty(p.stock)} · آخر تعديل {dateText(p.updated_at)}</T>
            <Button small variant={p.is_available ? 'outline' : 'primary'} title={p.is_available ? 'إيقاف البيع' : 'إعادة للبيع'} onPress={() => toggle(p)} />
          </Row>
        </Card>
      ))}
    </>
  );
}
