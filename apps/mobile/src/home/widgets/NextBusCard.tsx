import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import type {
  CalendarDoc,
  HolidaysDoc,
  TemporaryTransportScheduleDoc,
  TransportAlertsDoc,
  TransportDoc,
  TransportTrip,
} from '@/types/campus';
import { useCampusModule } from '@/hooks/useCampusModule';
import { useActiveScheduleException } from '@/hooks/useActiveScheduleException';
import { getTripsForToday } from '@/transport/services/ScheduleEngine';
import { directionOf, firstBusTomorrow, nowMinutesOf, toTimed, type BusDirection } from '@/transport/busBoard';
import { nextBusLabel, pickNextBus, type TimedTrip } from '@/transport/nextBus';
import { useThemeColors } from '@/theme/ThemeProvider';
import { AppRadius, AppTypography, spacing } from '@/theme/tokens';

const DIRECTIONS: { key: BusDirection; title: string; icon: keyof typeof MaterialIcons.glyphMap }[] = [
  { key: 'departure', title: 'To city', icon: 'north-east' },
  { key: 'arrival', title: 'To campus', icon: 'south-west' },
];

/** A bus leaving within this many minutes is highlighted so it is noticed at a glance. */
const SOON_MINUTES = 15;

/**
 * Home "Next bus": the next bus each way, one tile per direction. It reads the same schedule engine as
 * the Bus tab — holidays, temporary schedules, live exceptions and cancellations included — so Home can
 * never show a bus the Bus tab says is not running. Renders nothing until the timetable has synced.
 */
export function NextBusCard({ now }: { now: Date }) {
  const theme = useThemeColors();
  const transport = useCampusModule<TransportDoc>('transport');
  const calendar = useCampusModule<CalendarDoc>('calendar');
  const holidays = useCampusModule<HolidaysDoc>('holidays');
  const alerts = useCampusModule<TransportAlertsDoc>('transportAlerts');
  const tempSchedule = useCampusModule<TemporaryTransportScheduleDoc>('temporaryTransportSchedule');
  const { data: activeException } = useActiveScheduleException();
  const nowMin = nowMinutesOf(now);

  const next = useMemo(() => {
    if (!transport) return null;
    const trips = toTimed(getTripsForToday(transport, calendar, holidays, alerts, tempSchedule, activeException));
    return Object.fromEntries(
      DIRECTIONS.map(({ key }) => [
        key,
        pickNextBus(
          trips.filter((t) => directionOf(t.trip) === key && t.trip.serviceStatus !== 'cancelled'),
          nowMin,
        ),
      ]),
    ) as Record<BusDirection, TimedTrip<TransportTrip> | null>;
  }, [transport, calendar, holidays, alerts, tempSchedule, activeException, nowMin]);

  if (!transport || !next) return null;

  const openTransport = () => router.push('/(tabs)/transport');

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Pressable
        onPress={openTransport}
        hitSlop={8}
        accessibilityRole="link"
        accessibilityLabel="Next bus. Open the full bus timetable"
        style={({ pressed }) => [styles.header, pressed && styles.pressed]}
      >
        <Text style={[styles.title, { color: theme.text }]} accessibilityRole="header">
          Next bus
        </Text>
        <View style={styles.link}>
          <Text style={[styles.linkText, { color: theme.linkText }]}>Timetable</Text>
          <MaterialIcons name="arrow-forward" size={16} color={theme.linkText} />
        </View>
      </Pressable>

      <View style={styles.row}>
        {DIRECTIONS.map(({ key, title, icon }) => {
          const bus = next[key];
          const tomorrow = bus ? null : firstBusTomorrow(transport, calendar, holidays, key, now);
          const label = bus ? nextBusLabel(bus.startMin, bus.endMin, nowMin) : null;
          const soon = !!bus && bus.startMin >= nowMin && bus.startMin - nowMin <= SOON_MINUTES;
          return (
            <Pressable
              key={key}
              onPress={openTransport}
              accessibilityRole="button"
              accessibilityLabel={
                bus
                  ? `${title}: bus ${bus.trip.bus} at ${bus.trip.startTime}, ${bus.trip.from} to ${bus.trip.to}. ${label ?? ''}`
                  : `${title}: no more buses today${tomorrow ? `. First tomorrow ${tomorrow.bus} at ${tomorrow.startTime}` : ''}`
              }
              style={({ pressed }) => [
                styles.tile,
                { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.tileHead}>
                <MaterialIcons name={icon} size={16} color={theme.textMuted} />
                <Text style={[styles.direction, { color: theme.textMuted }]} numberOfLines={1}>
                  {title}
                </Text>
                {bus ? (
                  <View style={[styles.busChip, { backgroundColor: theme.text }]}>
                    <Text style={[styles.busChipText, { color: theme.surface }]}>{bus.trip.bus}</Text>
                  </View>
                ) : null}
              </View>

              {bus ? (
                <>
                  <Text style={[styles.time, { color: theme.text }]} numberOfLines={1}>
                    {bus.trip.startTime}
                  </Text>
                  <Text style={[styles.route, { color: theme.textMuted }]} numberOfLines={2}>
                    {bus.trip.from} → {bus.trip.to}
                  </Text>
                  {label ? (
                    <View style={[styles.status, { backgroundColor: soon ? theme.highlight : theme.primaryTint }]}>
                      <Text style={[styles.statusText, { color: soon ? theme.onHighlight : theme.text }]} numberOfLines={1}>
                        {label}
                      </Text>
                    </View>
                  ) : null}
                </>
              ) : (
                <>
                  <Text style={[styles.none, { color: theme.text }]}>No more today</Text>
                  <Text style={[styles.route, { color: theme.textMuted }]} numberOfLines={2}>
                    {tomorrow ? `First tomorrow: ${tomorrow.bus} · ${tomorrow.startTime}` : 'See the timetable for tomorrow'}
                  </Text>
                </>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: AppRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 32,
  },
  title: {
    ...AppTypography.h2,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  linkText: {
    ...AppTypography.bodySmall,
    fontWeight: '600',
  },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  tile: {
    flex: 1,
    minWidth: 0,
    borderRadius: AppRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: 2,
  },
  tileHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 24,
  },
  direction: {
    ...AppTypography.small,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    flex: 1,
  },
  busChip: {
    borderRadius: AppRadius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  busChipText: {
    ...AppTypography.small,
    fontWeight: '700',
  },
  time: {
    ...AppTypography.h2,
    fontVariant: ['tabular-nums'],
  },
  route: {
    ...AppTypography.bodySmall,
  },
  none: {
    ...AppTypography.bodyHeader,
  },
  status: {
    alignSelf: 'flex-start',
    borderRadius: AppRadius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    marginTop: spacing.sm,
  },
  statusText: {
    ...AppTypography.small,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
});
