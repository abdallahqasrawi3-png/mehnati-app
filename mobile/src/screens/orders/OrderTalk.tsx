import React, { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError } from '../../api/client';
import { useToast } from '../../feedback';
import { useApi } from '../../hooks';
import { colors, dateText, dateTimeText, radius, space } from '../../theme';
import { Button, Card, Field, KV, Row, T } from '../../ui';

type Step = { key: string; label: string; done: boolean };

function StepLine({ title, steps, mine }: { title: string; steps: Step[]; mine: boolean }) {
  const next = steps.findIndex((s) => !s.done);
  return (
    <View style={{ gap: space.xs }}>
      <T size={13} weight="bold" color={mine ? colors.primary : colors.muted}>{title}{mine ? ' (أنت)' : ''}</T>
      <View style={{ flexDirection: 'row' }}>
        {steps.map((s, i) => (
          <View key={s.key} style={{ flex: 1, alignItems: 'center', gap: 2 }} accessibilityLabel={`${s.label}: ${s.done ? 'تم' : 'لم يتم بعد'}`}>
            <View style={{
              width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', borderWidth: 2,
              borderColor: s.done ? colors.success : i === next ? colors.gold : colors.border, backgroundColor: s.done ? colors.success : colors.white,
            }}>
              {s.done ? <Ionicons name="checkmark" size={16} color="#fff" /> : <T size={12} weight="bold" center color={i === next ? colors.gold : colors.muted}>{i + 1}</T>}
            </View>
            <T size={12} center weight={i === next ? 'bold' : 'regular'}>{s.label}</T>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Seller: accept, prepare, ship, deliver. Buyer: confirm, pay, receive, review. */
export function StepsCard({ order }: { order: any }) {
  if (!order.steps || ['rejected', 'cancelled'].includes(order.status)) return null;
  const seller = order.my_role === 'seller';
  return (
    <Card style={{ gap: space.md }}>
      <StepLine title="البائع" steps={order.steps.seller} mine={seller} />
      <StepLine title="المشتري" steps={order.steps.buyer} mine={!seller} />
    </Card>
  );
}

export function PaymentCard({ order, path, onDone }: { order: any; path: string; onDone: (o: any) => void }) {
  const toast = useToast();
  if (order.buyer_paid_at === undefined || ['pending', 'rejected', 'cancelled'].includes(order.status)) return null;
  const seller = order.my_role === 'seller';
  const mine = seller ? order.seller_paid_at : order.buyer_paid_at;
  const record = async () => {
    try {
      onDone(await api(`${path}payment/`, { method: 'POST', body: {} }));
      toast(seller ? 'تم تأكيد استلام المبلغ.' : 'تم تسجيل الدفع وإشعار البائع.');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر التسجيل', 'error');
    }
  };
  return (
    <Card>
      <T weight="bold">الدفع</T>
      <KV k="المشتري دفع" v={order.buyer_paid_at ? dateText(order.buyer_paid_at) : 'لم يُسجَّل بعد'} />
      <KV k="البائع استلم المبلغ" v={order.seller_paid_at ? dateText(order.seller_paid_at) : 'لم يُؤكَّد بعد'} />
      {!mine ? <Button variant="outline" icon="cash-outline" title={seller ? 'استلمت المبلغ' : 'دفعت للبائع'} onPress={record} /> : null}
      <T size={12} color={colors.muted}>الدفع يتم بينكما مباشرة. هذا تسجيل فقط ليعرف الطرفان أنه تم.</T>
    </Card>
  );
}

type Message = { id: number; text: string; sender_name: string; is_mine: boolean; created_at: string };

/** Both parties discuss the order here, and the conversation also appears in their reports. */
export function Discussion({ path }: { path: string }) {
  const toast = useToast();
  const { data, error, reload } = useApi<Message[]>(`${path}messages/`);
  const [text, setText] = useState('');
  if (error && !data) return null; // older server
  const send = async () => {
    try {
      await api(`${path}messages/`, { method: 'POST', body: { text } });
      setText('');
      reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر الإرسال', 'error');
    }
  };
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <T weight="bold">النقاش حول الطلب</T>
        <Button small variant="ghost" icon="refresh-outline" title="تحديث" onPress={reload} />
      </Row>
      {!data?.length ? <T size={13} color={colors.muted}>اسأل عن اللون أو الموعد أو أي تفصيل. يراه طرفا الطلب فقط.</T> : data.map((m) => (
        <View key={m.id} style={{
          alignSelf: m.is_mine ? 'flex-start' : 'flex-end', maxWidth: '85%', borderRadius: radius.md, padding: space.sm,
          backgroundColor: m.is_mine ? colors.primarySoft : colors.goldSoft,
        }}>
          <T size={11} weight="semibold" color={colors.muted}>{m.is_mine ? 'أنت' : m.sender_name} · {dateTimeText(m.created_at)}</T>
          <T>{m.text}</T>
        </View>
      ))}
      <Field value={text} onChangeText={setText} placeholder="اكتب رسالتك…" multiline style={{ minHeight: 60 }} />
      <Button icon="send-outline" title="إرسال" onPress={send} disabled={!text.trim()} />
    </Card>
  );
}
