import { useMemo } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { VideoView, useVideoPlayer } from 'expo-video';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Page } from '@/components/Page';
import { useActiveHousehold } from '@/providers/ActiveHouseholdProvider';
import { useOverviewData } from '@/features/overview/useOverviewData';
import { colors, spacing } from '@/theme';

const formatMoney = (amount: number, currency: string) =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency, maximumFractionDigits: 0 }).format(
    amount,
  );

function AmountList({
  title,
  values,
  tone,
}: {
  title: string;
  values: Array<{ currency: string; amount: number }>;
  tone: 'income' | 'expense';
}) {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricLabel}>{title}</Text>
      {values.length ? (
        values.map((item) => (
          <Text
            key={item.currency}
            style={[styles.metricValue, tone === 'income' ? styles.income : styles.expense]}
          >
            {formatMoney(item.amount, item.currency)}
          </Text>
        ))
      ) : (
        <Text style={styles.metricValue}>0 ₽</Text>
      )}
    </View>
  );
}

export default function OverviewScreen() {
  const {
    activeHousehold,
    activeHouseholdId,
    loading: householdLoading,
    error: householdError,
  } = useActiveHousehold();
  const data = useOverviewData(activeHouseholdId);
  const refreshing = data.loading && !householdLoading;
  // Metro resolves bundled video assets through require().
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const balancePlayer = useVideoPlayer(require('../../assets/total_animation.mov'), (player) => {
    player.loop = true;
    player.muted = true;
    player.play();
  });
  const maxChart = useMemo(
    () => Math.max(1, ...data.chart.flatMap((item) => [item.income, item.expenses])),
    [data.chart],
  );

  if (householdLoading || (data.loading && !data.balances.length && !data.error)) {
    return (
      <Page>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.muted}>Загружаем ваш бюджет…</Text>
        </View>
      </Page>
    );
  }

  return (
    <Page scroll={false}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={data.refresh}
            tintColor={colors.accent}
          />
        }
      >
        <Text style={styles.eyebrow}>ВАШИ ФИНАНСЫ</Text>
        <Text style={styles.title}>Обзор</Text>
        <Text style={styles.subtitle}>{activeHousehold?.name ?? 'Ваш бюджет'}</Text>

        {householdError || data.error ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>
              {householdError ?? 'Не удалось загрузить финансовые данные.'}
            </Text>
            <Pressable onPress={data.refresh}>
              <Text style={styles.retry}>Повторить</Text>
            </Pressable>
          </View>
        ) : null}

        <LinearGradient
          colors={['#0D6848', '#0A523B', '#073D2E']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.balanceCard}
        >
          <View style={styles.balanceContent}>
            <Text style={styles.balanceLabel}>Общий баланс</Text>
            {data.balances.length ? (
              data.balances.map((item) => (
                <Text key={item.currency} style={styles.balanceValue}>
                  {formatMoney(item.amount, item.currency)}
                </Text>
              ))
            ) : (
              <Text style={styles.balanceValue}>0 ₽</Text>
            )}
            <Text style={styles.balanceHint}>
              {data.balances.length
                ? 'По всем активным счетам'
                : 'Создайте первый счёт, чтобы начать'}
            </Text>
          </View>
          <View pointerEvents="none" style={styles.balanceAnimationWrap}>
            <VideoView
              player={balancePlayer}
              style={styles.balanceAnimation}
              nativeControls={false}
              contentFit="contain"
            />
          </View>
        </LinearGradient>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>За текущий месяц</Text>
        </View>
        <View style={styles.metrics}>
          <AmountList title="Доходы" values={data.income} tone="income" />
          <AmountList title="Расходы" values={data.expenses} tone="expense" />
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Динамика за 6 месяцев</Text>
        </View>
        <View style={styles.card}>
          <View style={styles.legend}>
            <View style={styles.legendItem}>
              <View style={[styles.dot, styles.incomeDot]} />
              <Text style={styles.muted}>Доходы</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.dot, styles.expenseDot]} />
              <Text style={styles.muted}>Расходы</Text>
            </View>
          </View>
          {data.chart.map((item, index) => (
            <View key={item.label + index} style={styles.chartRow}>
              <Text style={styles.chartMonth}>{item.label}</Text>
              <View style={styles.chartBars}>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.bar,
                      styles.incomeBar,
                      { width: `${(item.income / maxChart) * 100}%` },
                    ]}
                  />
                </View>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.bar,
                      styles.expenseBar,
                      { width: `${(item.expenses / maxChart) * 100}%` },
                    ]}
                  />
                </View>
              </View>
            </View>
          ))}
          {!data.chart.some((item) => item.income || item.expenses) ? (
            <Text style={styles.emptyText}>Операции появятся здесь после их добавления.</Text>
          ) : null}
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Расходы по категориям</Text>
        </View>
        <View style={styles.card}>
          {data.categories.length ? (
            data.categories.map((item, index) => {
              const total = data.categories
                .filter((entry) => entry.currency === item.currency)
                .reduce((sum, entry) => sum + entry.amount, 0);
              return (
                <View key={item.name + item.currency} style={styles.categoryRow}>
                  <View style={styles.categoryTop}>
                    <Text style={styles.categoryName}>{item.name}</Text>
                    <Text style={styles.categoryAmount}>
                      {formatMoney(item.amount, item.currency)}
                    </Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.bar,
                        {
                          backgroundColor: categoryColors[index % categoryColors.length],
                          width: `${total ? (item.amount / total) * 100 : 0}%`,
                        },
                      ]}
                    />
                  </View>
                </View>
              );
            })
          ) : (
            <Text style={styles.emptyText}>В этом месяце расходов пока нет.</Text>
          )}
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Последние операции</Text>
        </View>
        <View style={styles.card}>
          {data.operations.length ? (
            data.operations.map((item) => (
              <View key={item.id} style={styles.operationRow}>
                <View style={styles.operationInfo}>
                  <Text style={styles.operationTitle}>
                    {item.description?.trim() ||
                      item.category?.name ||
                      (item.kind === 'income'
                        ? 'Доход'
                        : item.kind === 'transfer'
                          ? 'Перевод'
                          : 'Расход')}
                  </Text>
                  <Text style={styles.muted}>
                    {item.accountName} · {new Date(item.occurred_at).toLocaleDateString('ru-RU')}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.operationAmount,
                    item.kind === 'income'
                      ? styles.income
                      : item.kind === 'expense'
                        ? styles.expense
                        : null,
                  ]}
                >
                  {item.kind === 'income' ? '+' : item.kind === 'expense' ? '−' : ''}
                  {formatMoney(Number(item.amount), item.currency)}
                </Text>
              </View>
            ))
          ) : (
            <Text style={styles.emptyText}>
              Операции появятся после добавления доходов и расходов.
            </Text>
          )}
        </View>
      </ScrollView>
    </Page>
  );
}

const categoryColors = ['#529275', '#D6B45D', '#E49A7E', '#91A88D', '#9B8AC4', '#A9B2B8'];

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xl },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  eyebrow: { color: colors.accentSoft, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: colors.text, fontSize: 31, fontWeight: '800', marginTop: 7 },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: 7 },
  balanceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 150,
    borderRadius: 22,
    padding: spacing.lg,
    marginTop: 25,
    overflow: 'hidden',
  },
  balanceContent: { flex: 1, minWidth: 0, zIndex: 1 },
  balanceAnimationWrap: {
    width: 112,
    height: 112,
    marginLeft: spacing.xs,
    marginRight: -spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceAnimation: { width: '100%', height: '100%' },
  balanceLabel: { color: '#D5E8DF', fontSize: 13, fontWeight: '600' },
  balanceValue: { color: '#FFFFFF', fontSize: 28, fontWeight: '800', marginTop: 12 },
  balanceHint: { color: '#D5E8DF', fontSize: 12, marginTop: 8 },
  sectionHeader: { marginTop: 26, marginBottom: 13 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  metrics: { flexDirection: 'row', gap: 12 },
  metricCard: {
    flex: 1,
    minHeight: 105,
    padding: 14,
    borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  metricLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  metricValue: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: 13 },
  income: { color: '#287A55' },
  expense: { color: '#B54735' },
  card: {
    padding: spacing.md,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  legend: { flexDirection: 'row', gap: 18, marginBottom: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  incomeDot: { backgroundColor: '#529275' },
  expenseDot: { backgroundColor: '#E49A7E' },
  muted: { color: colors.textSecondary, fontSize: 12 },
  chartRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 6 },
  chartMonth: { width: 32, color: colors.textSecondary, fontSize: 11, textTransform: 'capitalize' },
  chartBars: { flex: 1, gap: 4 },
  barTrack: {
    height: 7,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 5,
    overflow: 'hidden',
  },
  bar: { height: 7, borderRadius: 5 },
  incomeBar: { backgroundColor: '#529275' },
  expenseBar: { backgroundColor: '#E49A7E' },
  categoryRow: { marginBottom: 15 },
  categoryTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 7, gap: 10 },
  categoryName: { color: colors.text, fontSize: 13, fontWeight: '600' },
  categoryAmount: { color: colors.text, fontSize: 13, fontWeight: '700' },
  emptyText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  operationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  operationInfo: { flex: 1, gap: 5 },
  operationTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  operationAmount: { color: colors.text, fontSize: 13, fontWeight: '800' },
  errorCard: { marginTop: 18, padding: spacing.md, borderRadius: 14, backgroundColor: '#FCE8E6' },
  errorText: { color: colors.danger, fontSize: 13 },
  retry: { color: colors.accent, fontWeight: '800', marginTop: 10 },
});
