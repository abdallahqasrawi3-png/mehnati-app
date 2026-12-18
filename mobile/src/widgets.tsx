import React from 'react';
import { Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, qty, space } from './theme';
import { Row, T } from './ui';

export function prepText(days: number) {
  if (days === 0) return 'جاهز فورًا';
  if (days === 1) return 'خلال يوم';
  if (days === 2) return 'خلال يومين';
  return `خلال ${days} أيام`;
}

export function QtyStepper({ value, onChange, min = 1, max, step = 1 }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) {
  const dec = () => onChange(Math.max(min, +(value - step).toFixed(2)));
  const inc = () => onChange(max !== undefined ? Math.min(max, +(value + step).toFixed(2)) : +(value + step).toFixed(2));
  return (
    <Row gap={space.sm}>
      <Pressable onPress={dec} style={stepBtn} accessibilityLabel="إنقاص"><Ionicons name="remove" size={18} color={colors.primary} /></Pressable>
      <T weight="bold" style={{ minWidth: 34 }} center>{qty(value)}</T>
      <Pressable onPress={inc} style={stepBtn} accessibilityLabel="زيادة"><Ionicons name="add" size={18} color={colors.primary} /></Pressable>
    </Row>
  );
}

const stepBtn = { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: colors.primary, alignItems: 'center' as const, justifyContent: 'center' as const };

export function StarPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <Row style={{ justifyContent: 'center' }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} onPress={() => onChange(n)} accessibilityRole="button" accessibilityLabel={`${n} من 5 نجوم`} hitSlop={4}>
          <Ionicons name={n <= value ? 'star' : 'star-outline'} size={34} color={colors.gold} />
        </Pressable>
      ))}
    </Row>
  );
}
