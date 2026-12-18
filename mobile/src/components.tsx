import React, { useState } from 'react';
import { Image, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { imageUrl, uploadImage, ApiError } from './api/client';
import { Img, Material, Offer } from './api/types';
import { useAuth } from './auth';
import { useCompare } from './compare';
import { useLayout } from './layout';
import { useSheets } from './sheets';
import { colors, money, qty, radius, space } from './theme';
import { Badge, Button, Card, Row, Stars, T, Thumb } from './ui';
import { useToast } from './feedback';
import { prepText } from './widgets';

export { prepText, QtyStepper } from './widgets';

export function offerTypeTone(t: string) {
  return t === 'ready' ? 'success' : t === 'service' ? 'gold' : 'primary';
}

/** First photo, with the number of photos when there are more angles to see. */
function Cover({ images, size }: { images: Img[]; size: number }) {
  return (
    <View>
      <Thumb uri={imageUrl(images[0]?.image)} size={size} />
      {images.length > 1 ? (
        <View style={{ position: 'absolute', bottom: 4, left: 4, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: radius.pill, paddingHorizontal: 6 }}>
          <Row gap={3}><Ionicons name="images-outline" size={11} color="#fff" /><T size={11} color="#fff">{images.length}</T></Row>
        </View>
      ) : null}
    </View>
  );
}

function CompareToggle({ on, onPress, title }: { on: boolean; onPress: () => void; title: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`مقارنة ${title}`}>
      <Row gap={4}>
        <Ionicons name={on ? 'checkbox' : 'square-outline'} size={18} color={colors.primary} />
        <T size={13} weight="semibold" color={colors.primary}>مقارنة</T>
      </Row>
    </Pressable>
  );
}

export function LicensedBadge({ show }: { show?: boolean }) {
  return show ? <Badge text="✓ مرخّص" tone="success" /> : null;
}

/** A product in results. Rating, competitors and ordering open right here, without leaving the list.
 *  `comparable` needs a <CompareBar kind="offers" /> on the same page. */
export function OfferCard({ offer, compact, comparable }: { offer: Offer; compact?: boolean; comparable?: boolean }) {
  const nav = useNavigation<any>();
  const { me } = useAuth();
  const { openOrder, openRating } = useSheets();
  const compare = useCompare();
  const shop = offer.business;
  const own = !!me && me.business_profile_id === shop.id;
  return (
    <Card style={{ padding: space.md }}>
      <Pressable onPress={() => nav.navigate('Offer', { id: offer.id })} accessibilityRole="button" style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}>
      <Row style={{ alignItems: 'flex-start' }} gap={space.md}>
        <Cover images={offer.images} size={compact ? 72 : 92} />
        <View style={{ flex: 1, gap: 2 }}>
          <T weight="bold" numberOfLines={2}>{offer.title}</T>
          <Row wrap gap={6}>
            <Badge text={offer.offer_type_display} tone={offerTypeTone(offer.offer_type) as any} />
            <LicensedBadge show={shop.is_licensed} />
            {!offer.is_orderable ? <Badge text="غير متاح حاليًا" tone="danger" /> : null}
          </Row>
          <T size={13} color={colors.muted} numberOfLines={1}>
            {shop.name} · {shop.city_name}
          </T>
          <T weight="bold" color={colors.primary}>
            {money(offer.price)} <T size={12} color={colors.muted}>{offer.price_unit}</T>
          </T>
          <T size={12} color={colors.muted}>
            <Ionicons name="time-outline" size={12} /> {prepText(offer.preparation_days)}
            {offer.available_quantity !== null ? ` · المتاح ${offer.available_quantity}` : ''}
          </T>
        </View>
      </Row>
      </Pressable>
      <Row wrap style={{ justifyContent: 'space-between', borderTopWidth: 1, borderColor: colors.border, paddingTop: space.sm }}>
        <Pressable onPress={() => openRating(offer)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`تقييم ${shop.name} والمنافسون`}>
          <Row gap={6}>
            <Stars value={shop.rating_avg} count={shop.rating_count} size={16} />
            <T size={13} weight="semibold" color={colors.gold}>قيّم وقارن</T>
          </Row>
        </Pressable>
        <Row gap={space.md}>
          {comparable ? <CompareToggle title={offer.title} on={compare.picked.offers.some((x) => x.id === offer.id)} onPress={() => compare.toggle('offers', offer)} /> : null}
          {offer.is_orderable && !own ? <Button small icon="flash-outline" title="اطلب" onPress={() => openOrder(offer)} /> : null}
        </Row>
      </Row>
    </Card>
  );
}

export function MaterialCard({ m, comparable }: { m: Material; comparable?: boolean }) {
  const nav = useNavigation<any>();
  const compare = useCompare();
  return (
    <Card onPress={() => nav.navigate('Material', { id: m.id })} style={{ padding: space.md }}>
      <Row style={{ alignItems: 'flex-start' }} gap={space.md}>
        <Cover images={m.images} size={84} />
        <View style={{ flex: 1, gap: 2 }}>
          <T weight="bold" numberOfLines={2}>{m.title}</T>
          <T size={13} color={colors.muted} numberOfLines={1}>{m.supplier.name} · {m.supplier.city_name}</T>
          {m.origin_name ? <T size={12} color={colors.muted} numberOfLines={1}>المورّد الأصلي: {m.origin_name}</T> : null}
          <T weight="bold" color={colors.primary}>
            {money(m.price)} <T size={12} color={colors.muted}>لكل {m.unit_display}</T>
          </T>
          <T size={12} color={colors.muted}>
            المتاح {qty(m.available_quantity)} {m.unit_display} · الحد الأدنى {qty(m.min_order_quantity)}
          </T>
          <Row style={{ justifyContent: 'space-between' }}>
            <T size={12} color={colors.muted} style={{ flexShrink: 1 }}>
              {m.supplier.delivery_available
                ? `توصيل ${m.supplier.delivery_days ? `خلال ${m.supplier.delivery_days} يوم` : ''} ${m.supplier.delivery_cost ? `(تقديري ${money(m.supplier.delivery_cost)})` : ''}`
                : 'استلام من المورد فقط'}
            </T>
            {comparable ? <CompareToggle title={m.title} on={compare.picked.materials.some((x) => x.id === m.id)} onPress={() => compare.toggle('materials', m)} /> : null}
          </Row>
        </View>
      </Row>
    </Card>
  );
}

const STATUS_TONES: Record<string, any> = {
  pending: 'warning', accepted: 'primary', preparing: 'primary', ready: 'gold', in_transit: 'gold', shipped: 'gold',
  completed: 'success', received: 'success', delivered: 'success', rejected: 'danger', cancelled: 'danger',
  delivery_failed: 'danger', failed: 'danger', returned: 'danger', created: 'primary', pending_carrier: 'warning', picked_up: 'gold',
};

export function StatusBadge({ status, label }: { status: string; label: string }) {
  return <Badge text={label} tone={STATUS_TONES[status] ?? 'neutral'} />;
}

function Arrow({ side, onPress }: { side: 'left' | 'right'; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={side === 'left' ? 'الصورة التالية' : 'الصورة السابقة'} hitSlop={8}
      style={{ position: 'absolute', top: '50%', marginTop: -20, [side]: 8, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={side === 'left' ? 'chevron-back' : 'chevron-forward'} size={22} color="#fff" />
    </Pressable>
  );
}

/** All photos of a product: arrows, counter, thumbnails, and tap to see the photo full screen. */
export function Gallery({ images }: { images: Img[] }) {
  const { width } = useLayout();
  const w = Math.min(width, 980) - space.lg * 2;
  const [index, setI] = useState(0);
  const [full, setFull] = useState(false);
  if (!images.length) return <Thumb size={Math.min(w, 320)} style={{ alignSelf: 'center' }} />;
  const i = Math.min(index, images.length - 1); // a photo may have been removed
  const move = (step: number) => () => setI((i + step + images.length) % images.length);
  const controls = images.length > 1 ? (
    <>
      <Arrow side="right" onPress={move(-1)} />
      <Arrow side="left" onPress={move(1)} />
      <View style={{ position: 'absolute', bottom: 10, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: radius.pill, paddingHorizontal: 10 }}>
        <T size={12} color="#fff">{i + 1} / {images.length}</T>
      </View>
    </>
  ) : null;
  return (
    <View style={{ gap: space.sm }}>
      <View>
        <Pressable onPress={() => setFull(true)} accessibilityRole="imagebutton" accessibilityLabel={`الصورة ${i + 1} من ${images.length}، اضغط للتكبير`}>
          <Image source={{ uri: imageUrl(images[i].image) }} style={{ width: '100%', height: Math.min(w * 0.75, 420), borderRadius: radius.lg, backgroundColor: colors.border }} resizeMode="cover" />
        </Pressable>
        {controls}
      </View>
      {images.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {images.map((img, idx) => (
            <Pressable key={img.id} onPress={() => setI(idx)} accessibilityLabel={`الصورة ${idx + 1}`}>
              <Thumb uri={imageUrl(img.image)} size={60} style={idx === i ? { borderWidth: 2, borderColor: colors.primary } : null} />
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      {full ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setFull(false)}>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center' }}>
            <Image source={{ uri: imageUrl(images[i].image) }} style={{ width: '100%', height: '85%' }} resizeMode="contain" />
            {controls}
            <Pressable onPress={() => setFull(false)} hitSlop={12} accessibilityRole="button" accessibilityLabel="إغلاق" style={{ position: 'absolute', top: 40, right: 20 }}>
              <Ionicons name="close" size={32} color="#fff" />
            </Pressable>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

/** Pick one image, or several with `max`, and upload to the given endpoint. Server validates type and size. */
export function ImageUploadButton({ path, onDone, title = 'إضافة صورة', max = 1 }: { path: string; onDone: () => void; title?: string; max?: number }) {
  const toast = useToast();
  const pick = async () => {
    if (Platform.OS !== 'web') {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        toast('يجب السماح بالوصول إلى الصور.', 'error');
        return;
      }
    }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, allowsMultipleSelection: max > 1, selectionLimit: max });
    if (res.canceled || !res.assets?.length) return;
    const files = res.assets.slice(0, max);
    let done = 0;
    try {
      for (const file of files) {
        await uploadImage(path, file.uri);
        done += 1;
      }
      toast(done > 1 ? `تم رفع ${done} صور.` : 'تم رفع الصورة.');
    } catch (e) {
      toast(`${e instanceof ApiError ? e.message : 'تعذر رفع الصورة.'}${done ? ` (رُفعت ${done} من ${files.length})` : ''}`, 'error');
    }
    if (done) onDone();
  };
  return <Button title={title} icon="images-outline" variant="outline" small onPress={pick} />;
}
