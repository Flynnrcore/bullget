import { StyleSheet, Text, View } from 'react-native';
import { Page } from '@/components/Page';
import { colors, spacing } from '@/theme';

type SectionPlaceholderProps = { eyebrow: string; title: string; description: string };

export function SectionPlaceholder({ eyebrow, title, description }: SectionPlaceholderProps) {
  return (
    <Page>
      <Text style={styles.eyebrow}>{eyebrow}</Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>
      <View style={styles.card}>
        <View style={styles.icon}>
          <Text style={styles.iconText}>✦</Text>
        </View>
        <Text style={styles.cardTitle}>Готовим раздел</Text>
        <Text style={styles.cardDescription}>
          Подключим реальные данные Bullget и перенесём сюда возможности веб-версии.
        </Text>
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  eyebrow: {
    color: colors.accentSoft,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
  title: { color: colors.text, fontSize: 30, fontWeight: '800', marginTop: 8 },
  description: { color: colors.textSecondary, fontSize: 15, lineHeight: 22, marginTop: 10 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: spacing.lg,
    marginTop: 28,
    borderWidth: 1,
    borderColor: colors.border,
  },
  icon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  iconText: { color: colors.accent, fontSize: 22, fontWeight: '800' },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  cardDescription: { color: colors.textSecondary, fontSize: 14, lineHeight: 21, marginTop: 7 },
});
