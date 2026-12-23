import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { useThemeColors } from '@/theme/ThemeProvider';
import { AppRadius, AppSpacing, AppTypography } from '@/theme/tokens';

interface EmptyStateProps {
  icon?: keyof typeof Icon.glyphMap;
  title: string;
  message?: string;
  /** Optional next step, e.g. "Add a class" or "Call PHC Reception". */
  actionLabel?: string;
  onAction?: () => void;
  /** Smaller padding and icon, for an empty section inside a longer screen. */
  compact?: boolean;
}

/**
 * The one empty state every screen shares: an icon in a tinted circle, what is missing, why, and (when
 * there is something useful to do about it) a single action.
 */
export function EmptyState({
  icon = 'file-tray-outline',
  title,
  message,
  actionLabel,
  onAction,
  compact = false,
}: EmptyStateProps) {
  const theme = useThemeColors();
  const circle = compact ? 48 : 64;

  return (
    <View style={[styles.container, compact && styles.compact]}>
      <View
        style={[
          styles.iconCircle,
          { width: circle, height: circle, borderRadius: circle / 2, backgroundColor: theme.primaryTint },
        ]}
      >
        <Icon name={icon} size={compact ? 24 : 32} color={theme.iconMuted} />
      </View>
      <Text style={[compact ? styles.titleCompact : styles.title, { color: theme.text }]}>{title}</Text>
      {message ? (
        <Text style={[styles.message, { color: theme.textMuted }]}>
          {message}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          style={({ pressed }) => [styles.action, { backgroundColor: theme.primary }, pressed && styles.pressed]}
        >
          <Text style={[styles.actionText, { color: theme.onPrimary }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: AppSpacing.xl,
    gap: AppSpacing.sm,
  },
  compact: {
    padding: AppSpacing.lg,
  },
  iconCircle: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: AppSpacing.xs,
  },
  title: {
    ...AppTypography.h2,
    textAlign: 'center',
  },
  titleCompact: {
    ...AppTypography.bodyHeader,
    textAlign: 'center',
  },
  message: {
    ...AppTypography.bodySmall,
    textAlign: 'center',
    maxWidth: 320,
  },
  action: {
    minHeight: 44,
    borderRadius: AppRadius.full,
    paddingHorizontal: AppSpacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: AppSpacing.sm,
  },
  actionText: {
    ...AppTypography.button,
  },
  pressed: {
    opacity: 0.8,
  },
});
