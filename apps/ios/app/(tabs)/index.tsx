import { StyleSheet, Text, View } from 'react-native';
import { Page } from '@/components/Page';
import { colors, spacing } from '@/theme';

export default function OverviewScreen() {
  return (
    <Page>
      <Text style={styles.greeting}>ВАШИ ФИНАНСЫ</Text>
      <Text style={styles.title}>Обзор</Text>
      <Text style={styles.subtitle}>Всё самое важное о вашем бюджете — в одном месте.</Text>
      <View style={styles.balanceCard}>
        <Text style={styles.balanceLabel}>Общий баланс</Text>
        <Text style={styles.balanceValue}>— ₽</Text>
        <Text style={styles.balanceHint}>Подключаем ваши счета</Text>
      </View>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>За текущий месяц</Text>
      </View>
      <View style={styles.metrics}>
        <View style={styles.metricCard}>
          <Text style={styles.metricLabel}>Доходы</Text>
          <Text style={styles.metricValue}>— ₽</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricLabel}>Расходы</Text>
          <Text style={styles.metricValue}>— ₽</Text>
        </View>
      </View>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Последние операции</Text>
      </View>
      <View style={styles.emptyCard}>
        <Text style={styles.emptyTitle}>Здесь появится ваша история</Text>
        <Text style={styles.emptyText}>
          После подключения данных вы увидите последние доходы, расходы и переводы.
        </Text>
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  greeting: { color: colors.accentSoft, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: colors.text, fontSize: 31, fontWeight: '800', marginTop: 7 },
  subtitle: { color: colors.textSecondary, fontSize: 14, lineHeight: 21, marginTop: 7 },
  balanceCard: {
    backgroundColor: colors.accent,
    borderRadius: 22,
    padding: spacing.lg,
    marginTop: 25,
  },
  balanceLabel: { color: '#D5E8DF', fontSize: 13, fontWeight: '600' },
  balanceValue: { color: '#FFFFFF', fontSize: 36, fontWeight: '800', marginTop: 14 },
  balanceHint: { color: '#D5E8DF', fontSize: 12, marginTop: 8 },
  sectionHeader: { marginTop: 28, marginBottom: 13 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  metrics: { flexDirection: 'row', gap: 12 },
  metricCard: {
    flex: 1,
    minHeight: 98,
    padding: 15,
    borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  metricLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  metricValue: { color: colors.text, fontSize: 21, fontWeight: '800', marginTop: 14 },
  emptyCard: {
    padding: spacing.lg,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  emptyText: { color: colors.textSecondary, fontSize: 13, lineHeight: 20, marginTop: 7 },
});
