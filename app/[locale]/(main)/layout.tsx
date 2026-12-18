import { MobileShell } from '@/components/layout/mobile-shell';
import { getCurrentUserSession } from '@/features/profile/queries';

export default async function MainAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getCurrentUserSession();

  return (
    <MobileShell
      isAuthenticated={session.isAuthenticated}
      displayName={session.displayName}
      avatarId={session.avatarId}
      xp={session.xp}
      todayXp={session.todayXp}
      streakDays={session.streakDays}
      lastActiveDate={session.lastActiveDate}
      todayDateStr={session.todayDateStr}
      activeDates={session.activeDates}
    >
      {children}
    </MobileShell>
  );
}
