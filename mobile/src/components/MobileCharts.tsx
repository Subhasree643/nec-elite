import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

export interface KpiItem {
  label: string;
  value: string | number;
}

export function MobileKpiGrid({ items }: { items: KpiItem[] }) {
  return (
    <View style={styles.kpiGrid}>
      {items.map((item, idx) => (
        <View key={idx} style={styles.kpiTile}>
          <Text style={styles.kpiLabel}>{item.label}</Text>
          <Text style={styles.kpiValue}>{item.value}</Text>
        </View>
      ))}
    </View>
  );
}

export interface BarDatum {
  label: string;
  value: number;
}

export function MobileBarChart({
  data,
  maxDomain,
  barColor = '#1d4ed8',
  valueSuffix = '',
  emptyMessage = 'No chart data available yet.',
}: {
  data: BarDatum[];
  maxDomain?: number;
  barColor?: string;
  valueSuffix?: string;
  emptyMessage?: string;
}) {
  if (!data || data.length === 0) {
    return <Text style={styles.emptyText}>{emptyMessage}</Text>;
  }

  const maxVal =
    maxDomain ?? Math.max(1, ...data.map((d) => (Number.isFinite(d.value) ? d.value : 0)));
  const chartHeight = 140;

  return (
    <View style={styles.chartWrapper}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.barsRow}>
          {data.map((item, idx) => {
            const safeVal = Math.max(0, Number.isFinite(item.value) ? item.value : 0);
            const ratio = maxVal > 0 ? Math.min(1, safeVal / maxVal) : 0;
            const barHeight = Math.max(safeVal > 0 ? 6 : 2, Math.round(ratio * chartHeight));
            return (
              <View key={idx} style={styles.barColumn}>
                <Text style={styles.barValue}>
                  {safeVal}
                  {valueSuffix}
                </Text>
                <View style={[styles.barTrack, { height: chartHeight }]}>
                  <View
                    style={[
                      styles.barFill,
                      {
                        height: barHeight,
                        backgroundColor: barColor,
                      },
                    ]}
                  />
                </View>
                <Text style={styles.barLabel} numberOfLines={2}>
                  {item.label}
                </Text>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

export function MobileProgressBar({
  percent,
  label,
}: {
  percent: number;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <View style={styles.progressWrap}>
      {label && <Text style={styles.progressLabel}>{label}</Text>}
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${clamped}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiTile: {
    width: '48%',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
    gap: 4,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    textTransform: 'uppercase',
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0f172a',
  },
  chartWrapper: {
    paddingTop: 6,
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 14,
    paddingHorizontal: 4,
  },
  barColumn: {
    width: 68,
    alignItems: 'center',
    gap: 4,
  },
  barValue: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  barTrack: {
    width: 28,
    justifyContent: 'flex-end',
    backgroundColor: '#f1f5f9',
    borderRadius: 6,
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    borderRadius: 6,
  },
  barLabel: {
    fontSize: 11,
    color: '#475569',
    textAlign: 'center',
    height: 30,
  },
  emptyText: {
    color: '#64748b',
    fontSize: 13,
  },
  progressWrap: {
    gap: 6,
  },
  progressLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  progressTrack: {
    height: 10,
    backgroundColor: '#e2e8f0',
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#047857',
    borderRadius: 999,
  },
});
