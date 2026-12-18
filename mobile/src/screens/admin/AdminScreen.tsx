import React, { useEffect, useState } from 'react';
import { Linking, Platform, Share, View } from 'react-native';
import { api, ApiError, SERVER_URL } from '../../api/client';
import { Paged } from '../../api/types';
import { StatTile } from '../../charts';
import { confirm, useToast } from '../../feedback';
import { useApi } from '../../hooks';
import { colors, dateText, money, space } from '../../theme';
import { Badge, Button, Card, Chips, Empty, ErrorView, Field, KV, Loading, Notice, Row, Screen, SectionTitle, T } from '../../ui';
import { JoinRequests, Licenses, ProductsDatabase } from './Approvals';

const SALES_LABELS: Record<string, string> = {
  pending: 'بانتظار القبول', accepted: 'مقبول', preparing: 'قيد التجهيز', ready: 'جاهز', in_transit: 'في الطريق',
  completed: 'مكتمل', rejected: 'مرفوض', cancelled: 'ملغى', delivery_failed: 'تعذر التسليم', shipped: 'مشحون', received: 'مستلم',
};

function Indicators() {
  const { data: d, error, loading, reload } = useApi<any>('/reports/admin/');
  if (loading && !d) return <Loading />;
  if (error || !d) return <ErrorView message={error ?? ''} onRetry={reload} />;
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <StatTile count label="المستخدمون" value={d.users} note={`${d.active_users} فعّال`} />
        <StatTile count label="المشاريع المنزلية" value={d.businesses} />
        <StatTile count label="الموردون" value={d.suppliers} />
        <StatTile count label="العروض / المواد" value={`${d.offers} / ${d.materials}` as any} />
        <StatTile label="قيمة المبيعات المكتملة" value={d.completed_sales_value} />
        {d.pending_profiles !== undefined ? <StatTile count label="طلبات انضمام بانتظارك" value={d.pending_profiles} emphasis={d.pending_profiles > 0} /> : null}
        {d.pending_licenses !== undefined ? <StatTile count label="رخص قيد الفحص" value={d.pending_licenses} emphasis={d.pending_licenses > 0} /> : null}
        {d.open_complaints !== undefined ? <StatTile count label="شكاوى جديدة" value={d.open_complaints} emphasis={d.open_complaints > 0} /> : null}
        <StatTile count label="بلاغات على المحتوى" value={d.open_abuse_reports} />
      </View>
      <Card>
        <T weight="bold">طلبات البيع حسب الحالة</T>
        {Object.entries(d.sales_orders_by_status).map(([k, v]) => <KV key={k} k={SALES_LABELS[k] ?? k} v={String(v)} />)}
        <T weight="bold">طلبات الشراء حسب الحالة</T>
        {Object.entries(d.purchase_orders_by_status).map(([k, v]) => <KV key={k} k={SALES_LABELS[k] ?? k} v={String(v)} />)}
      </Card>
    </>
  );
}

const wa = (phone: string) => `https://wa.me/${phone.replace(/\D/g, '').replace(/^0/, '970')}`;

type ResetLink = { url: string; valid_for: string; email: string; full_name: string; phone: string };

/** Admin creates a one-time «choose a new password» link for a user and sends it (WhatsApp / copy / share). */
function useResetLink() {
  const toast = useToast();
  const [link, setLink] = useState<ResetLink | null>(null);
  const create = async (userId: number) => {
    try {
      setLink(await api<ResetLink>(`/admin/users/${userId}/reset_link/`, { method: 'POST', body: {} }));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر إنشاء الرابط', 'error');
    }
  };
  const text = link
    ? `مرحبًا ${link.full_name || ''}، هذا رابط لتعيين كلمة مرور جديدة لحسابك في مهنتي (${link.email}). صالح لمدة ${link.valid_for} ولمرة واحدة:\n${link.url}`
    : '';
  const copy = async () => {
    try {
      if (Platform.OS === 'web' && navigator.clipboard) {
        await navigator.clipboard.writeText(link!.url);
        toast('تم نسخ الرابط.');
      } else {
        await Share.share({ message: text });
      }
    } catch {
      toast('تعذر النسخ. حدّد الرابط وانسخه يدويًا.', 'error');
    }
  };
  const panel = link ? (
    <Card style={{ borderColor: colors.gold, borderWidth: 1.5 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T weight="bold">رابط استعادة كلمة المرور</T>
        <Button small variant="ghost" icon="close" title="إغلاق" onPress={() => setLink(null)} />
      </Row>
      <T size={13} color={colors.muted}>{link.full_name} · {link.email} · صالح لمدة {link.valid_for} ولمرة واحدة. أرسله لصاحب الحساب فقط.</T>
      <T size={12} selectable style={{ writingDirection: 'ltr', textAlign: 'left' }}>{link.url}</T>
      <Row wrap>
        <Button small icon="logo-whatsapp" title={link.phone ? 'إرسال عبر واتساب' : 'مشاركة عبر واتساب'}
          onPress={() => Linking.openURL(`${link.phone ? wa(link.phone) : 'https://wa.me/'}?text=${encodeURIComponent(text)}`)} />
        <Button small variant="outline" icon={Platform.OS === 'web' ? 'copy-outline' : 'share-outline'} title={Platform.OS === 'web' ? 'نسخ الرابط' : 'مشاركة'} onPress={copy} />
      </Row>
    </Card>
  ) : null;
  return { create, panel };
}

/** One complaint: read it, reach the sender if needed, answer and close it (the sender is notified). */
function ComplaintCard({ m, onDone, resetLink }: { m: any; onDone: () => void; resetLink: ReturnType<typeof useResetLink> }) {
  const toast = useToast();
  const [reply, setReply] = useState('');
  const resolve = async () => {
    try {
      await api(`/admin/contact-messages/${m.id}/resolve/`, { method: 'POST', body: { note: reply.trim() } });
      toast(m.user ? 'تم الحفظ، ووصل ردّك لصاحب البلاغ.' : 'تم تعليم البلاغ كمعالج.');
      onDone();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر التحديث', 'error');
    }
  };
  return (
    <Card style={m.status === 'open' ? { borderColor: colors.gold, borderWidth: 1.5 } : null}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T weight="bold" style={{ flex: 1 }}>#{m.id} · {m.kind_display}</T>
        <Badge text={m.status_display} tone={m.status === 'open' ? 'warning' : 'success'} />
      </Row>
      <T>{m.message}</T>
      <T size={12} color={colors.muted}>
        {m.name}{m.email && m.email !== m.name ? ` · ${m.email}` : ''}{m.phone ? ` · ${m.phone}` : ''}{m.order_ref ? ` · طلب #${m.order_ref}` : ''} · {dateText(m.created_at)}
      </T>
      {!m.user && m.kind !== 'password' ? <T size={12} color={colors.muted}>من زائر بدون حساب: لا يصله ردّ داخل التطبيق{m.phone ? '، تواصل معه على رقمه.' : '.'}</T> : null}
      {m.kind === 'password' && !m.user ? <Notice tone="warning" text="لا يوجد حساب فعّال بهذا البريد." /> : null}
      {m.admin_note ? <KV k="ردّ الإدارة" v={m.admin_note} /> : null}
      {m.status === 'open' && m.kind !== 'password' ? (
        <Field value={reply} onChangeText={setReply} multiline placeholder={m.user ? 'ردّك على صاحب البلاغ (يصله إشعار)' : 'ملاحظة داخلية (اختياري)'} />
      ) : null}
      <Row wrap>
        {m.kind === 'password' && m.user && m.status === 'open' ? (
          <Button small icon="key-outline" title="إنشاء رابط استعادة" onPress={() => resetLink.create(m.user)} />
        ) : null}
        {m.phone ? <Button small variant="outline" icon="call-outline" title="اتصال" onPress={() => Linking.openURL(`tel:${m.phone}`)} /> : null}
        {m.status === 'open' ? <Button small title={reply.trim() ? 'إرسال الرد وإغلاق البلاغ' : 'تمت المعالجة'} icon="checkmark-done-outline" onPress={resolve} /> : null}
      </Row>
    </Card>
  );
}

function ContactMessages({ kind }: { kind: 'complaints' | 'password' }) {
  const resetLink = useResetLink();
  const [status, setStatus] = useState('open');
  const { data, error, loading, reload } = useApi<Paged<any>>('/admin/contact-messages/', { status, kind });
  return (
    <>
      <Chips options={[{ value: 'open', label: 'جديدة' }, { value: 'resolved', label: 'معالجة' }]} value={status} onChange={(v) => v && setStatus(v)} />
      {resetLink.panel}
      {loading && !data ? <Loading /> : error ? <ErrorView message={error} onRetry={reload} /> : !data?.results.length ? (
        <Empty icon="chatbubbles-outline" title={kind === 'password' ? 'لا توجد طلبات' : status === 'open' ? 'لا توجد شكاوى جديدة' : 'لا توجد شكاوى'} />
      ) : data.results.map((m) => <ComplaintCard key={m.id} m={m} onDone={reload} resetLink={resetLink} />)}
    </>
  );
}

/** «البلاغات (الشكاوي)»: everything people report to the administrator, in one place. */
function Complaints() {
  const [part, setPart] = useState('complaints');
  return (
    <>
      <Notice text="البلاغات والشكاوى توصلك هون من داخل التطبيق، وبيوصلك إشعار مع كل بلاغ جديد. ردّك بيوصل لصاحب البلاغ كإشعار." />
      <Chips
        options={[
          { value: 'complaints', label: 'شكاوى المستخدمين' },
          { value: 'content', label: 'بلاغات على المحتوى' },
          { value: 'password', label: 'استعادة كلمة المرور' },
        ]}
        value={part}
        onChange={(v) => v && setPart(v)}
      />
      {part === 'content' ? <Reports /> : <ContactMessages key={part} kind={part as 'complaints' | 'password'} />}
    </>
  );
}

function Reports() {
  const toast = useToast();
  const [status, setStatus] = useState('open');
  const { data, error, loading, reload } = useApi<Paged<any>>('/admin/abuse-reports/', { status });
  const resolve = async (id: number, decision: string, hide: boolean) => {
    if (!(await confirm(decision === 'dismissed' ? 'رفض البلاغ؟' : hide ? 'قبول البلاغ وإخفاء/إيقاف المحتوى؟' : 'تعليم البلاغ كمعالج؟'))) return;
    try {
      await api(`/admin/abuse-reports/${id}/resolve/`, { method: 'POST', body: { decision, hide_content: hide } });
      toast('تم تحديث البلاغ.');
      reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر التحديث', 'error');
    }
  };
  return (
    <>
      <Chips options={[{ value: 'open', label: 'مفتوحة' }, { value: 'resolved', label: 'معالجة' }, { value: 'dismissed', label: 'مرفوضة' }]} value={status} onChange={(v) => v && setStatus(v)} />
      {loading && !data ? <Loading /> : error ? <ErrorView message={error} /> : !data?.results.length ? <Empty icon="flag-outline" title="لا توجد بلاغات" /> :
        data.results.map((r) => (
          <Card key={r.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T weight="bold">{r.target_type_display} #{r.target_id}</T>
              <Badge text={r.status_display} tone={r.status === 'open' ? 'warning' : 'neutral'} />
            </Row>
            <T>{r.reason}</T>
            {r.target ? <T size={12} color={colors.muted}>المحتوى: {JSON.stringify(r.target).replace(/[{}"]/g, ' ')}</T> : <T size={12} color={colors.muted}>المحتوى لم يعد موجودًا.</T>}
            <T size={12} color={colors.muted}>{dateText(r.created_at)}</T>
            {r.status === 'open' ? (
              <Row wrap>
                <Button small variant="danger" title="قبول وإخفاء المحتوى" onPress={() => resolve(r.id, 'resolved', true)} />
                <Button small variant="outline" title="معالج دون إخفاء" onPress={() => resolve(r.id, 'resolved', false)} />
                <Button small variant="ghost" title="رفض البلاغ" onPress={() => resolve(r.id, 'dismissed', false)} />
              </Row>
            ) : null}
          </Card>
        ))}
    </>
  );
}

function Users() {
  const toast = useToast();
  const resetLink = useResetLink();
  const [q, setQ] = useState('');
  const { data, loading, reload } = useApi<Paged<any>>('/admin/users/', { q });
  const profiles = useApi<any[]>('/admin/profiles/profiles/');
  const setActive = async (u: any) => {
    if (!(await confirm(u.is_active ? `إيقاف حساب ${u.email}؟` : `إعادة تفعيل ${u.email}؟`))) return;
    try {
      await api(`/admin/users/${u.id}/set_active/`, { method: 'POST', body: { is_active: !u.is_active } });
      reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر التحديث', 'error');
    }
  };
  const setProfile = async (p: any) => {
    const next = p.status === 'active' ? 'suspended' : 'active';
    if (!(await confirm(next === 'suspended' ? `إيقاف «${p.name}»؟` : `تفعيل «${p.name}»؟`))) return;
    await api(`/admin/profiles/${p.kind}/${p.id}/`, { method: 'POST', body: { status: next } });
    profiles.reload();
  };
  return (
    <>
      <Field value={q} onChangeText={setQ} placeholder="ابحث بالبريد أو الاسم" />
      {resetLink.panel}
      {loading && !data ? <Loading /> : data?.results.map((u) => (
        <Card key={u.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T weight="semibold">{u.full_name}</T>
              <T size={12} color={colors.muted}>{u.email} · {u.roles.join('، ')}</T>
            </View>
            {u.is_active ? <Button small variant="ghost" icon="key-outline" title="رابط كلمة المرور" onPress={() => resetLink.create(u.id)} /> : null}
            {u.is_staff ? <Badge text="مدير" tone="gold" /> : (
              <Button small variant={u.is_active ? 'outline' : 'primary'} title={u.is_active ? 'إيقاف' : 'تفعيل'} onPress={() => setActive(u)} />
            )}
          </Row>
        </Card>
      ))}
      <SectionTitle title="ملفات المشاريع والموردين" />
      {profiles.data?.map((p) => (
        <Card key={`${p.kind}${p.id}`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T weight="semibold">{p.name}</T>
              <T size={12} color={colors.muted}>{p.kind === 'business' ? 'مشروع منزلي' : 'مورد'} · {p.owner}</T>
            </View>
            <Badge text={p.status_display ?? (p.status === 'active' ? 'فعّال' : 'موقوف')} tone={p.status === 'active' ? 'success' : p.status === 'pending' ? 'warning' : 'danger'} />
            <Button small variant="outline" title={p.status === 'active' ? 'إيقاف' : 'تفعيل'} onPress={() => setProfile(p)} />
          </Row>
        </Card>
      ))}
    </>
  );
}

const TABS = [
  { value: 'indicators', label: 'المؤشرات', view: Indicators },
  { value: 'requests', label: 'طلبات الانضمام', view: JoinRequests },
  { value: 'licenses', label: 'الرخص', view: Licenses },
  { value: 'products', label: 'قاعدة المنتجات', view: ProductsDatabase },
  { value: 'complaints', label: 'البلاغات (الشكاوي)', view: Complaints },
  { value: 'users', label: 'الحسابات', view: Users },
];

const OLD_TABS: Record<string, string> = { reports: 'complaints', contact: 'complaints' };

export default function AdminScreen({ route }: any) {
  const [tab, setTab] = useState<string>('indicators');
  const wanted = OLD_TABS[route.params?.tab] ?? route.params?.tab;
  useEffect(() => {
    if (wanted) setTab(wanted);
  }, [wanted]);
  const View = (TABS.find((t) => t.value === tab) ?? TABS[0]).view;
  return (
    <Screen>
      <Chips options={TABS} value={tab} onChange={(v) => v && setTab(v)} />
      <View />
      <Notice text="لإدارة التصنيفات والمدن وشركات التوصيل وسجل العمليات الإدارية استخدم لوحة Django الإدارية." />
      <Button variant="outline" icon="open-outline" title="فتح لوحة الإدارة (Django)" onPress={() => Linking.openURL(`${SERVER_URL}/admin/`)} />
    </Screen>
  );
}
