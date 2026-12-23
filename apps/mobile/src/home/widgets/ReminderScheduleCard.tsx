import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { listTimetableEntries, type TimetableEntry } from '@/services/localDb';
import {
  formatClock,
  formatHomeDate,
  formatTimeRange,
  reminderTitle,
  splitReminders,
  todaySummary,
} from '@/reminders/reminderLogic';
import { useReminders } from '@/reminders/reminderStore';
import { useThemeColors } from '@/theme/ThemeProvider';
import { AppRadius, AppTypography, spacing } from '@/theme/tokens';
import { parseTimeToMinutes } from '@/utils/date';
import { getClassesForDay } from '@/utils/timetable';

const DAY_SHORT = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MAX_ITEMS = 3;

interface ScheduleItem {
  key: string;
  title: string;
  time: string;
  startMinutes: number;
  route: '/reminders' | '/timetable';
}

/**
 * Home's first card: today's date and reminder summary with "+" to add one, then today's schedule —
 * timetable classes and reminders together, in time order. The next item ahead carries the Matcha accent.
 */
export function ReminderScheduleCard({ now }: { now: Date }) {
  const theme = useThemeColors();
  const { reminders, ready } = useReminders();
  const [classes, setClasses] = useState<TimetableEntry[]>([]);

  // The timetable is edited on another screen, so re-read it whenever Home comes back into view.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void listTimetableEntries()
        .then((entries) => {
          if (active) setClasses(entries);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, []),
  );

  const { today } = useMemo(() => splitReminders(reminders, now), [reminders, now]);

  const schedule = useMemo<ScheduleItem[]>(() => {
    const fromClasses = getClassesForDay(classes, DAY_SHORT[now.getDay()]).map((c) => {
      const start = parseTimeToMinutes(c.startTime);
      return {
        key: `class-${c.id}`,
        title: c.className,
        time: `${formatClock(start)} – ${formatClock(parseTimeToMinutes(c.endTime))}`,
        startMinutes: start,
        route: '/timetable' as const,
      };
    });
    const fromReminders = today.map((r) => {
      const at = new Date(r.scheduledAt);
      return {
        key: `reminder-${r.id}`,
        title: reminderTitle(r),
        time: formatTimeRange(r),
        startMinutes: at.getHours() * 60 + at.getMinutes(),
        route: '/reminders' as const,
      };
    });
    return [...fromClasses, ...fromReminders].sort((a, b) => a.startMinutes - b.startMinutes);
  }, [classes, today, now]);

  // Lead with what is still ahead today; once everything has passed, show the day's last items.
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const ahead = schedule.filter((item) => item.startMinutes >= nowMinutes);
  const shown = (ahead.length > 0 ? ahead : schedule.slice(-MAX_ITEMS)).slice(0, MAX_ITEMS);
  const hiddenCount = schedule.length - shown.length;

  const { date, weekday } = formatHomeDate(now);
  const summary = ready ? todaySummary(today) : ' ';
  // The first item still ahead is the one to notice; it gets the Matcha "now" accent.
  const nextKey = ahead[0]?.key;

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.push('/reminders')}
          accessibilityRole="button"
          accessibilityLabel={`Today, ${weekday} ${date}. ${summary}. Open reminders`}
          style={({ pressed }) => [styles.headerMain, pressed && styles.pressed]}
        >
          <View style={[styles.dateTile, { backgroundColor: theme.highlight }]}>
            <Text style={[styles.dateWeekday, { color: theme.onHighlight }]}>{weekday.slice(0, 3)}</Text>
            <Text style={[styles.dateDay, { color: theme.onHighlight }]}>{now.getDate()}</Text>
          </View>
          <View style={styles.headerText}>
            <Text style={[styles.title, { color: theme.text }]} accessibilityRole="header">
              Today
            </Text>
            <Text style={[styles.subtitle, { color: theme.textMuted }]} numberOfLines={1}>
              {today.length > 0 ? `${weekday}, ${date} · ${summary}` : `${weekday}, ${date}`}
            </Text>
          </View>
        </Pressable>
        <Pressable
          onPress={() => router.push('/reminders/new')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Add a reminder"
          style={({ pressed }) => [styles.add, { backgroundColor: theme.primary }, pressed && styles.pressed]}
        >
          <MaterialIcons name="add" size={24} color={theme.onPrimary} />
        </Pressable>
      </View>

      {shown.length === 0 ? (
        <View style={[styles.emptyRow, { backgroundColor: theme.surfaceMuted }]}>
          <MaterialIcons name="event-available" size={20} color={theme.iconMuted} />
          <Text style={[styles.empty, { color: theme.textMuted }]}>
            Nothing scheduled. Tap + to add a reminder or a class.
          </Text>
        </View>
      ) : (
        <View style={styles.items}>
          {shown.map((item) => (
            <Pressable
              key={item.key}
              onPress={() => router.push(item.route)}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}, ${item.time}`}
              style={({ pressed }) => [styles.item, { backgroundColor: theme.surfaceMuted }, pressed && styles.pressed]}
            >
              <View
                style={[styles.itemBar, { backgroundColor: item.key === nextKey ? theme.highlight : theme.border }]}
              />
              <View style={styles.itemText}>
                <Text style={[styles.itemTitle, { color: theme.text }]} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={[styles.itemTime, { color: theme.textMuted }]} numberOfLines={1}>
                  {item.time}
                </Text>
              </View>
              <MaterialIcons
                name={item.route === '/timetable' ? 'school' : 'notifications-none'}
                size={18}
                color={theme.iconMuted}
              />
            </Pressable>
          ))}
          {hiddenCount > 0 ? (
            <Text style={[styles.more, { color: theme.textMuted }]}>+{hiddenCount} more today</Text>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: AppRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headerMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  dateTile: {
    width: 52,
    height: 56,
    borderRadius: AppRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateWeekday: {
    ...AppTypography.small,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  dateDay: {
    ...AppTypography.h2,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    ...AppTypography.h2,
  },
  subtitle: {
    ...AppTypography.bodySmall,
  },
  add: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: AppRadius.md,
    padding: spacing.md,
  },
  empty: {
    ...AppTypography.bodySmall,
    flex: 1,
  },
  items: {
    gap: spacing.sm,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: AppRadius.md,
    paddingVertical: spacing.sm,
    paddingRight: spacing.md,
    paddingLeft: spacing.sm,
    minHeight: 56,
  },
  itemBar: {
    width: 4,
    alignSelf: 'stretch',
    borderRadius: 2,
  },
  itemText: {
    flex: 1,
    minWidth: 0,
  },
  itemTitle: {
    ...AppTypography.bodyHeader,
  },
  itemTime: {
    ...AppTypography.bodySmall,
  },
  more: {
    ...AppTypography.small,
    paddingLeft: spacing.xs,
  },
  pressed: {
    opacity: 0.7,
  },
});
