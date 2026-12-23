import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { Icon } from '@/components/Icon';
import { openService } from '@/services/openService';
import {
  pinnedServices,
  saveHomeServices,
  useHomeServices,
  type HomeService,
  type HomeServiceKey,
} from '@/services/homeServices';
import { useThemeColors } from '@/theme/ThemeProvider';
import { AppRadius, AppTypography, spacing } from '@/theme/tokens';

type IconName = keyof typeof MaterialIcons.glyphMap;

/**
 * Home "Services": the user's pinned services, four across. A tap opens the service; a long press offers
 * Remove from Home / Rearrange, and "Edit" in the header opens the customise screen.
 */
export function ServicesSection({ onOpen }: { onOpen?: (service: HomeService) => void }) {
  const theme = useThemeColors();
  const layout = useHomeServices();
  const services = pinnedServices(layout);
  const [menuFor, setMenuFor] = useState<HomeService | null>(null);

  const open = (service: HomeService) => {
    onOpen?.(service);
    void openService(service);
  };

  const removeFromHome = (key: string) => {
    void saveHomeServices({ ...layout, hidden: [...layout.hidden, key as HomeServiceKey] });
  };

  const menuActions: { icon: IconName; label: string; run: (service: HomeService) => void }[] = [
    { icon: 'open-in-new', label: 'Open', run: open },
    { icon: 'remove-circle-outline', label: 'Remove from Home', run: (s) => removeFromHome(s.key) },
    { icon: 'swap-vert', label: 'Rearrange', run: () => router.push('/customize-home') },
  ];

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={[styles.heading, { color: theme.text }]} accessibilityRole="header">
          Services
        </Text>
        <View style={styles.links}>
          <Pressable
            onPress={() => router.push('/customize-home')}
            hitSlop={8}
            accessibilityRole="link"
            accessibilityLabel="Edit the services shown on Home"
            style={({ pressed }) => [styles.moreLink, pressed && styles.pressed]}
          >
            <Text style={[styles.moreText, { color: theme.textMuted }]}>Edit</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/quick-links')}
            hitSlop={8}
            accessibilityRole="link"
            accessibilityLabel="More services"
            style={({ pressed }) => [styles.moreLink, pressed && styles.pressed]}
          >
            <Text style={[styles.moreText, { color: theme.linkText }]}>More</Text>
            <MaterialIcons name="arrow-forward" size={16} color={theme.linkText} />
          </Pressable>
        </View>
      </View>

      {services.length === 0 ? (
        <Pressable
          onPress={() => router.push('/customize-home')}
          accessibilityRole="button"
          style={[styles.empty, { borderColor: theme.border }]}
        >
          <Text style={[styles.emptyText, { color: theme.textMuted }]}>
            No services pinned. Tap to choose what appears here.
          </Text>
        </Pressable>
      ) : (
        <View style={[styles.grid, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {services.map((service) => (
            <Pressable
              key={service.key}
              onPress={() => open(service)}
              onLongPress={() => setMenuFor(service)}
              accessibilityRole="button"
              accessibilityLabel={service.label}
              accessibilityHint="Long press for options"
              style={({ pressed }) => [styles.cell, pressed && styles.pressed]}
            >
              <View style={[styles.iconChip, { backgroundColor: theme.primaryTint }]}>
                <Icon name={service.icon} size={24} color={theme.text} />
              </View>
              <Text style={[styles.cardTitle, { color: theme.text }]} numberOfLines={2}>
                {service.label}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      <Modal visible={menuFor != null} transparent animationType="fade" onRequestClose={() => setMenuFor(null)}>
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenuFor(null)} accessibilityLabel="Close menu" />
          {menuFor ? (
            <View style={[styles.menu, { backgroundColor: theme.surfaceRaised, borderColor: theme.border }]}>
              <Text style={[styles.menuTitle, { color: theme.text }]} accessibilityRole="header">
                {menuFor.label}
              </Text>
              {menuActions.map((action) => (
                <Pressable
                  key={action.label}
                  onPress={() => {
                    const service = menuFor;
                    setMenuFor(null);
                    action.run(service);
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.menuItem, pressed && styles.pressed]}
                >
                  <MaterialIcons name={action.icon} size={20} color={theme.text} />
                  <Text style={[styles.menuItemText, { color: theme.text }]}>{action.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 32,
  },
  heading: {
    ...AppTypography.h2,
  },
  links: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  moreLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 32,
  },
  moreText: {
    ...AppTypography.bodySmall,
    fontWeight: '600',
  },
  // Four across, like an app drawer: every pinned service is one glance and one tap away.
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderRadius: AppRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  cell: {
    width: '25%',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    gap: spacing.sm,
  },
  iconChip: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    ...AppTypography.small,
    fontWeight: '600',
    textAlign: 'center',
  },
  empty: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: AppRadius.md,
    padding: spacing.md,
  },
  emptyText: {
    ...AppTypography.body,
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: spacing.screenMargin,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  menu: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 400,
    borderRadius: AppRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  menuTitle: {
    ...AppTypography.h2,
    paddingBottom: spacing.sm,
  },
  menuItem: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  menuItemText: {
    ...AppTypography.body,
  },
  pressed: {
    opacity: 0.7,
  },
});
