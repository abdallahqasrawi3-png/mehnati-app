import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StatTile } from './charts';
import { go } from './nav';
import { colors, dateTimeText, space } from './theme';
import { Badge, Card, KV, Row, SectionTitle, T } from './ui';

export type Collaboration = {
  orders: number;
  agreement_rate: number | null;
  average_reply_minutes: number | null;
  payment_confirmed_by_both: { orders: number; of: number };
  returning_parties: { name: string; orders: number }[];
  unanswered_discussions: number;
  discussions: {
    kind: 'sales' | 'purchase'; order: number; other: string; status_display: string; messages: number;
    last_text: string; last_at: string; waiting_for_me: boolean;
  }[];
};

function duration(minutes: number | null) {
  if (minutes === null) return '—';
  if (minutes < 60) return `${Math.max(1, minutes)} دقيقة`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} ساعة`;
  return `${Math.round(minutes / 60 / 24)} يوم`;
}

/** The human side of the report: how close both parties are, and what they are discussing about the orders. */
export function CollaborationSection({ data, title, returning }: { data?: Collaboration; title: string; returning: string }) {
  if (!data) return null; // older server
  return (
    <>
      <SectionTitle title={title} action={data.unanswered_discussions ? <Badge text={`${data.unanswered_discussions} بانتظار ردّك`} tone="warning" /> : undefined} />
      {!data.orders ? <Card><T color={colors.muted}>لا توجد طلبات في هذه الفترة.</T></Card> : (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <StatTile count label="نسبة الاتفاق على الطلبات" value={data.agreement_rate === null ? '—' : `${data.agreement_rate}%`} note={`من ${data.orders} طلب`} />
            <StatTile count label="متوسط سرعة الرد" value={duration(data.average_reply_minutes)} note="من وصول الطلب إلى قبوله أو رفضه" />
            <StatTile count label="دفع أكّده الطرفان" value={`${data.payment_confirmed_by_both.orders} / ${data.payment_confirmed_by_both.of}`} note="من الطلبات المكتملة" />
          </View>
          {data.returning_parties.length ? (
            <Card>
              <T weight="semibold">{returning}</T>
              {data.returning_parties.map((p) => <KV key={p.name} k={p.name} v={`${p.orders} طلبات`} />)}
            </Card>
          ) : null}
          <Card>
            <T weight="semibold">النقاشات حول الطلبات</T>
            {!data.discussions.length ? <T size={13} color={colors.muted}>لا نقاشات بعد. افتح أي طلب واكتب للطرف الآخر، ويظهر النقاش هنا.</T> : null}
          </Card>
          {data.discussions.map((d) => (
            <Card key={`${d.kind}${d.order}`} onPress={() => go('Order', { kind: d.kind, id: d.order })} style={d.waiting_for_me ? { borderColor: colors.gold, borderWidth: 1.5 } : null}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T weight="bold" style={{ flex: 1 }} numberOfLines={1}>{d.other} · طلب #{d.order}</T>
                <Badge text={d.waiting_for_me ? 'ردّ الآن' : d.status_display} tone={d.waiting_for_me ? 'warning' : 'neutral'} />
              </Row>
              <Row style={{ alignItems: 'flex-start' }}>
                <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.primary} />
                <T style={{ flex: 1 }} numberOfLines={2}>{d.last_text}</T>
              </Row>
              <T size={12} color={colors.muted}>{d.messages} رسالة · {dateTimeText(d.last_at)}</T>
            </Card>
          ))}
        </>
      )}
    </>
  );
}
