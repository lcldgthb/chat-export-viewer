// Frequency aggregation: zero-filled calendar buckets, streaks and means.
// All buckets are derived from local calendar dates in the chosen IANA timezone.

import { addDays, dateRange, monthOf, monthRange, weekStart, weekdayIndex } from '../time.mjs';

const sum = arr => arr.reduce((a, b) => a + b, 0);

export function aggregate(normalized) {
  const users = normalized.users;
  const dated = users.filter(u => u.date);
  const dateCounts = new Map();
  const participation = new Map();
  for (const u of dated) {
    dateCounts.set(u.date, (dateCounts.get(u.date) || 0) + 1);
    if (!participation.has(u.date)) participation.set(u.date, new Set());
    participation.get(u.date).add(u.conversationId);
  }
  const dates = [...dateCounts.keys()].sort();
  const start = dates[0] || null;
  const end = dates[dates.length - 1] || null;
  const calendar = dateRange(start, end);

  const daily = calendar.map(date => ({ date, count: dateCounts.get(date) || 0 }));
  const activeDays = daily.filter(d => d.count > 0).length;
  const days = calendar.length;
  let longestStreak = 0, run = 0;
  for (const d of daily) {
    if (d.count > 0) { run++; if (run > longestStreak) longestStreak = run; } else run = 0;
  }
  const range = {
    start,
    end,
    days,
    activeDays,
    longestStreak,
    meanAll: days ? dated.length / days : null,
    meanActive: activeDays ? dated.length / activeDays : null,
  };

  // Weekly buckets (Monday start), zero-filled across the observation window.
  const weekly = [];
  if (start && end) {
    const weekCounts = new Map();
    for (const u of dated) {
      const w = weekStart(u.date);
      weekCounts.set(w, (weekCounts.get(w) || 0) + 1);
    }
    const lastWeek = weekStart(end);
    for (let w = weekStart(start); w <= lastWeek; w = addDays(w, 7)) weekly.push({ weekStart: w, count: weekCounts.get(w) || 0 });
  }

  // Monthly buckets, zero-filled.
  const monthly = [];
  if (start && end) {
    const monthCounts = new Map();
    for (const u of dated) monthCounts.set(monthOf(u.date), (monthCounts.get(monthOf(u.date)) || 0) + 1);
    for (const m of monthRange(start, end)) monthly.push({ month: m, count: monthCounts.get(m) || 0 });
  }

  const hourCounts = new Array(24).fill(0);
  const weekdayCounts = new Array(7).fill(0);
  for (const u of dated) {
    if (Number.isInteger(u.hour) && u.hour >= 0 && u.hour < 24) hourCounts[u.hour]++;
    weekdayCounts[weekdayIndex(u.date)]++;
  }
  const hours = hourCounts.map((count, hour) => ({ hour, count }));
  const weekdays = weekdayCounts.map((count, weekday) => ({ weekday, count }));

  const participationDaily = calendar.map(date => ({ date, conversations: participation.get(date)?.size || 0 }));

  // New conversations by unique conversation creation date.
  const newCounts = new Map();
  let invalidCreated = 0, outsideWindow = 0;
  for (const c of normalized.conversations) {
    if (!c.createdDate) { invalidCreated++; continue; }
    if (!start || c.createdDate < start || c.createdDate > end) { outsideWindow++; continue; }
    newCounts.set(c.createdDate, (newCounts.get(c.createdDate) || 0) + 1);
  }
  const newConversations = calendar.map(date => ({ date, count: newCounts.get(date) || 0 }));
  const conversationCreation = { invalid: invalidCreated, outsideWindow, total: normalized.conversations.length };

  return {
    range, daily, weekly, monthly, hours, weekdays, participation: participationDaily,
    newConversations, conversationCreation,
    totals: { datedUsers: dated.length, unknownTime: users.length - dated.length, activeDays, days },
  };
}
