import React, { useState } from 'react';
import { Image, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { api, ApiError, imagePart } from '../../api/client';
import { License } from '../../api/types';
import { useAuth } from '../../auth';
import { useToast } from '../../feedback';
import { useApi } from '../../hooks';
import { colors, dateText, radius } from '../../theme';
import { Badge, Button, Card, Chips, ErrorView, Field, KV, Loading, Notice, Row, Screen, SectionTitle, T } from '../../ui';

export const LICENSE_TONES: Record<string, 'warning' | 'success' | 'danger'> = { pending: 'warning', approved: 'success', rejected: 'danger' };

/** The work license is uploaded, checked and approved inside the platform. */
export default function LicenseScreen({ route }: any) {
  const { me } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<License[]>('/my/licenses/');
  const roles = [
    me?.business_profile_id && { value: 'business', label: 'رخصة العمل' },
    me?.supplier_profile_id && { value: 'supplier', label: 'رخصة المورّد' },
  ].filter(Boolean) as { value: string; label: string }[];
  const [role, setRole] = useState<string>(route.params?.role ?? roles[0]?.value ?? 'business');
  const [form, setForm] = useState({ number: '', issuer: '', expires_on: '' });
  const [photo, setPhoto] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const pick = async () => {
    if (Platform.OS !== 'web' && !(await ImagePicker.requestMediaLibraryPermissionsAsync()).granted) return toast('يجب السماح بالوصول إلى الصور.', 'error');
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (!res.canceled && res.assets?.length) setPhoto(res.assets[0].uri);
  };
  const send = async () => {
    setFormError(null);
    try {
      const body = new FormData();
      body.append('role', role);
      body.append('number', form.number);
      body.append('issuer', form.issuer);
      if (form.expires_on) body.append('expires_on', form.expires_on);
      await imagePart(body, 'image', photo!);
      await api('/my/licenses/', { method: 'POST', form: body });
      toast('تم إرسال الرخصة للفحص.');
      setForm({ number: '', issuer: '', expires_on: '' });
      setPhoto(null);
      reload();
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : 'تعذر رفع الرخصة');
    }
  };

  if (!roles.length) return <Screen><Notice text="أنشئ ملف عملك أو ملف المورّد أولًا، ثم ارفع الرخصة من هنا." /></Screen>;
  if (loading && !data) return <Screen><Loading /></Screen>;
  if (error && !data) return <Screen><ErrorView message={error} onRetry={reload} /></Screen>;
  const mine = (data ?? []).filter((l) => l.role === role);
  const waiting = mine.some((l) => l.status === 'pending');
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <Screen style={{ maxWidth: 680 }} refreshing={loading} onRefresh={reload}>
      {roles.length > 1 ? <Chips options={roles} value={role} onChange={(v) => v && setRole(v)} /> : null}
      <Notice text="ارفع رخصتك هنا، ويفحصها مدير النظام ويعتمدها من داخل المنصة. بعد الاعتماد تظهر شارة «مرخّص» على صفحتك. صورة الرخصة خاصة: تراها أنت والإدارة فقط." />
      {waiting ? <Notice tone="warning" text="رخصتك قيد الفحص. يصلك إشعار عند القرار." /> : (
        <Card>
          <T weight="bold">{mine.length ? 'رفع رخصة جديدة' : 'رفع الرخصة'}</T>
          <Field label="رقم الرخصة *" value={form.number} onChangeText={set('number')} />
          <Field label="الجهة التي أصدرتها *" value={form.issuer} onChangeText={set('issuer')} placeholder="البلدية، وزارة الصحة، الغرفة التجارية…" />
          <Field label="تاريخ الانتهاء" value={form.expires_on} onChangeText={set('expires_on')} placeholder="2027-12-31" />
          {photo ? <Image source={{ uri: photo }} style={{ width: '100%', height: 220, borderRadius: radius.md, backgroundColor: colors.border }} resizeMode="contain" /> : null}
          <Button variant="outline" icon="image-outline" title={photo ? 'تغيير الصورة' : 'اختر صورة الرخصة *'} onPress={pick} />
          {formError ? <ErrorView message={formError} /> : null}
          <Button icon="cloud-upload-outline" title="إرسال للفحص" onPress={send} disabled={!photo || !form.number.trim() || !form.issuer.trim()} disabledReason="أكمل الرقم والجهة والصورة" />
        </Card>
      )}
      {mine.length ? <SectionTitle title="رخصي" /> : null}
      {mine.map((l) => (
        <Card key={l.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T weight="bold">رخصة رقم {l.number}</T>
            <Badge text={l.status_display} tone={LICENSE_TONES[l.status]} />
          </Row>
          <KV k="الجهة" v={l.issuer} />
          <KV k="تنتهي في" v={l.expires_on ? dateText(l.expires_on) : 'غير محدد'} />
          {l.admin_note ? <T color={l.status === 'rejected' ? colors.danger : colors.muted}>ملاحظة الإدارة: {l.admin_note}</T> : null}
          <Image source={{ uri: l.image_url }} style={{ width: '100%', height: 200, borderRadius: radius.md, backgroundColor: colors.border }} resizeMode="contain" />
        </Card>
      ))}
    </Screen>
  );
}
