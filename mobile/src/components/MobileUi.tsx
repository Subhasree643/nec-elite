import React from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type { PaginationMeta } from '@nec-elite/shared-types';

export function ScreenScroll({
  refreshing = false,
  onRefresh,
  children,
}: {
  refreshing?: boolean;
  onRefresh?: () => void;
  children: React.ReactNode;
}) {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

export function MobileCard({
  title,
  subtitle,
  children,
}: {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.card}>
      {title && <Text style={styles.cardTitle}>{title}</Text>}
      {subtitle && <Text style={styles.cardSubtitle}>{subtitle}</Text>}
      {children}
    </View>
  );
}

export function MobileBadge({ value }: { value: string }) {
  const upper = value.toUpperCase();
  const isSuccess = ['ACTIVE', 'APPROVED', 'PUBLISHED', 'ACCEPTED', 'VALID'].includes(upper);
  const isDanger = ['REJECTED', 'INACTIVE', 'LOCKED', 'INVALID', 'WRONG_ANSWER'].includes(upper);
  return (
    <View
      style={[
        styles.badge,
        isSuccess ? styles.badgeSuccess : isDanger ? styles.badgeDanger : styles.badgeInfo,
      ]}
    >
      <Text
        style={[
          styles.badgeText,
          isSuccess ? styles.badgeTextSuccess : isDanger ? styles.badgeTextDanger : styles.badgeTextInfo,
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

export function PrimaryButton({
  label,
  onPress,
  disabled,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.btn,
        variant === 'secondary'
          ? styles.btnSecondary
          : variant === 'danger'
            ? styles.btnDanger
            : styles.btnPrimary,
        disabled && { opacity: 0.55 },
      ]}
    >
      <Text style={[styles.btnText, variant === 'secondary' && { color: '#0f172a' }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

export function MobileStateView({
  loading,
  error,
  empty,
  emptyMessage = 'No records available.',
  children,
}: {
  loading?: boolean;
  error?: unknown;
  empty?: boolean;
  emptyMessage?: string;
  children: React.ReactNode;
}) {
  if (loading) {
    return (
      <View style={styles.centerBox}>
        <ActivityIndicator size="large" color="#1d4ed8" />
        <Text style={styles.mutedText}>Loading...</Text>
      </View>
    );
  }
  if (error) {
    return (
      <View style={[styles.card, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}>
        <Text style={{ color: '#b91c1c', fontWeight: '600' }}>
          {error instanceof Error ? error.message : 'Something went wrong'}
        </Text>
      </View>
    );
  }
  if (empty) {
    return (
      <View style={styles.centerBox}>
        <Text style={styles.mutedText}>{emptyMessage}</Text>
      </View>
    );
  }
  return <>{children}</>;
}

export function MobilePagination({
  pagination,
  onPageChange,
}: {
  pagination?: PaginationMeta;
  onPageChange: (nextPage: number) => void;
}) {
  if (!pagination) return null;
  return (
    <View style={styles.paginationRow}>
      <Text style={styles.mutedText}>
        Page {pagination.page}/{pagination.totalPages} ({pagination.totalRecords})
      </Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <PrimaryButton
          label="Prev"
          variant="secondary"
          disabled={pagination.page <= 1}
          onPress={() => onPageChange(pagination.page - 1)}
        />
        <PrimaryButton
          label="Next"
          variant="secondary"
          disabled={pagination.page >= pagination.totalPages}
          onPress={() => onPageChange(pagination.page + 1)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f4f6fb' },
  content: { padding: 16, gap: 12 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 14,
    gap: 8,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  cardSubtitle: { fontSize: 13, color: '#475569' },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeSuccess: { backgroundColor: '#ecfdf5' },
  badgeDanger: { backgroundColor: '#fef2f2' },
  badgeInfo: { backgroundColor: '#eff6ff' },
  badgeText: { fontSize: 11, fontWeight: '700' },
  badgeTextSuccess: { color: '#047857' },
  badgeTextDanger: { color: '#b91c1c' },
  badgeTextInfo: { color: '#1d4ed8' },
  btn: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimary: { backgroundColor: '#1d4ed8' },
  btnSecondary: { backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#cbd5e1' },
  btnDanger: { backgroundColor: '#b91c1c' },
  btnText: { color: '#ffffff', fontWeight: '600', fontSize: 14 },
  centerBox: { padding: 24, alignItems: 'center', gap: 8 },
  mutedText: { color: '#64748b', fontSize: 13 },
  paginationRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
  },
});
