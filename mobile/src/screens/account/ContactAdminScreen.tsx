import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError } from '../../api/client';
import { useAuth } from '../../auth';
import { useApi } from '../../hooks';
import { colors, dateText, radius, space } from '../../theme';
import { Badge, Button, Card, Chips, ErrorView, Field, Row, Screen, SectionTitle, T } from '../../ui';

const KINDS = [
  { value: 'problem', label: 'مشكلة في التطبيق' },
  { value: 'abuse', label: 'بلاغ عن محتوى أو مستخدم' },
  { value: 'order', label: 'شكوى على طلب' },
  { value: 'suggestion', label: 'اقتراح' },
  { value: 'other', label: 'أخرى' },
];

type Report = { id: number; kind_display: string; message: string; status: string; status_display: string; admin_note: string; created_at: string };

/** The signed-in user's earlier reports and the administrator's answers. */
function MyReports({ refresh }: { refresh: number }) {
  const { data } = useApi<Report[]>(`/contact-admin/?r=${refresh}`);
  if (!Array.isArray(data) || !data.length) return null;
  return (
    <>
      <SectionTitle title="بلاغاتي" />
      {data.map((r) => (
        <Card key={r.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T weight="bold" style={{ flex: 1 }}>#{r.id} · {r.kind_display}</T>
            <Badge text={r.status === 'open' ? 'قيد المتابعة' : 'تمت المعالجة'} tone={r.status === 'open' ? 'warning' : 'success'} />
          </Row>
          <T size={13} numberOfLines={3}>{r.message}</T>
          <T size={12} color={colors.muted}>{dateText(r.created_at)}</T>
          {r.admin_note ? (
            <View style={{ backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: space.sm, gap: 2 }}>
              <T size={12} weight="bold" color={colors.primary}>ردّ الإدارة</T>
              <T size={13}>{r.admin_note}</T>
            </View>
          ) : null}
        </Card>
      ))}
    </>
  );
}

/** Report or complain to the platform administrator. It stays inside the app: the administrator sees it
 * in «البلاغات (الشكاوي)», and the answer comes back as a notification. */
export default function ContactAdminScreen({ route, navigation }: any) {
  const { me } = useAuth();
  const empty = () => ({
    kind: route.params?.kind ?? 'problem',
    name: me?.full_name.replace('[تجريبي]', '').trim() ?? '',
    phone: me?.phone ?? '',
    order_ref: route.params?.order ? String(route.params.order) : '',
    message: '',
  });
  const [form, setForm] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [refresh, setRefresh] = useState(0);
  // The account may load after the screen opens: fill in the name and phone then, without overwriting.
  useEffect(() => {
    if (me) setForm((f) => ({ ...f, name: f.name || me.full_name.replace('[تجريبي]', '').trim(), phone: f.phone || (me.phone ?? '') }));
  }, [me]);
  const set = (k: keyof ReturnType<typeof empty>) => (v: string | null) => setForm((f) => ({ ...f, [k]: v ?? '' }));

  const send = async () => {
    setError(null);
    if (form.name.trim().length < 2) return setError('اكتب اسمك.');
    if (form.message.trim().length < 10) return setError('اكتب تفاصيل البلاغ (10 أحرف على الأقل).');
    setBusy(true);
    try {
      const r = await api<{ id: number }>('/contact-admin/', { method: 'POST', body: form });
      setSent(r.id);
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'تعذر إرسال البلاغ');
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Screen style={{ maxWidth: 640 }}>
        <Card style={{ alignItems: 'center', gap: space.md }}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="checkmark-circle" size={40} color={colors.success} />
          </View>
          <T weight="bold" size={20} center>وصل بلاغك رقم #{sent} إلى الإدارة</T>
          <T center color={colors.muted}>
            {me ? 'بتتابعه الإدارة من داخل التطبيق، وبيوصلك إشعار بردّها. تقدر تتابعه من «بلاغاتي».'
              : form.phone.trim() ? 'بتتابعه الإدارة من داخل التطبيق، وإذا احتاجت تتواصل معك على رقمك.'
                : 'بتتابعه الإدارة من داخل التطبيق. لتوصلك متابعة، سجّل الدخول أو اكتب رقمك بالمرة الجاية.'}
          </T>
          <Button title="بلاغ آخر" variant="outline" onPress={() => { setForm(empty()); setSent(null); }} style={{ alignSelf: 'stretch' }} />
          <Button title="رجوع" variant="ghost" onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Main'))} />
        </Card>
        {me ? <MyReports refresh={refresh} /> : null}
      </Screen>
    );
  }

  return (
    <Screen style={{ maxWidth: 640 }}>
      <Row style={{ backgroundColor: colors.primarySoft, borderRadius: radius.lg, padding: space.lg, alignItems: 'flex-start' }} gap={space.md}>
        <Ionicons name="shield-checkmark-outline" size={28} color={colors.primary} />
        <View style={{ flex: 1, gap: 4 }}>
          <T weight="bold" size={17}>بلاغ أو شكوى للإدارة</T>
          <T size={13} color={colors.muted}>
            أبلغ عن مشكلة أو محتوى مخالف أو شكوى على طلب. يوصل بلاغك للإدارة داخل التطبيق، وبيوصلك ردّها كإشعار.
          </T>
        </View>
      </Row>
      <Card>
        <T weight="semibold" size={14}>نوع البلاغ</T>
        <Chips options={KINDS} value={form.kind} onChange={(v) => v && set('kind')(v)} />
        <Field label="اسمك *" value={form.name} onChangeText={set('name')} />
        <Field label={me ? 'رقم هاتفك (اختياري)' : 'رقم هاتفك (اختياري، لتتواصل معك الإدارة)'} value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
        {form.kind === 'order' ? (
          <Field label="رقم الطلب" value={form.order_ref} onChangeText={set('order_ref')} keyboardType="numeric" placeholder="مثال: 15" />
        ) : null}
        <Field label="تفاصيل البلاغ *" value={form.message} onChangeText={set('message')} multiline
          placeholder="اشرح ما حدث: اسم المحل أو المنتج، ومتى، وما المشكلة." />
        {error ? <ErrorView message={error} /> : null}
        <Button title="إرسال البلاغ" icon="send-outline" onPress={send} loading={busy} />
      </Card>
      {me ? <MyReports refresh={refresh} /> : null}
    </Screen>
  );
}
