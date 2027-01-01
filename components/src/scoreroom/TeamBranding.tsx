import { Fragment } from 'react';
import { Shield } from 'lucide-react';
import type { TeamChoice } from '@/cricket/team-catalogue';

export function TeamCrest({
  team,
  size = 'regular',
  priority = false,
}: {
  team: TeamChoice;
  size?: 'small' | 'regular' | 'large';
  priority?: boolean;
}) {
  const width = { small: 32, regular: 48, large: 68 }[size];
  return (
    <span
      className="grid shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-panel-3 text-primary"
      style={{ width, height: width }}
    >
      {team.identity ? (
        <picture className="size-full">
          <source type="image/webp" srcSet={team.identity.logo.replace(/\.png$/, '-192.webp')} />
          <img
            src={team.identity.logo}
            alt=""
            width={width}
            height={width}
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : undefined}
            decoding="async"
            className="size-full object-contain"
          />
        </picture>
      ) : (
        <Shield aria-hidden className="size-1/2" />
      )}
    </span>
  );
}

export function TeamBranding({
  team,
  size,
}: {
  team: TeamChoice;
  size?: 'small' | 'regular';
}) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <TeamCrest team={team} size={size} />
      <span className="min-w-0 break-words font-bold [overflow-wrap:anywhere]">
        {team.name}
      </span>
    </span>
  );
}

export function Matchup({ teamA, teamB, priority }: {
  teamA: TeamChoice;
  teamB: TeamChoice;
  priority?: boolean;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2 text-center">
      {[teamA, teamB].map((team, index) => (
        <Fragment key={index}>
          {index === 1 && (
            <span className="mt-5 rounded-full border border-border bg-panel px-2 py-1 text-xs font-black tracking-wider text-primary">
              VS
            </span>
          )}
          <div className="grid min-w-0 justify-items-center gap-2">
            <TeamCrest team={team} size="large" priority={priority} />
            <span className="min-w-0 text-sm font-extrabold [overflow-wrap:anywhere]">
              {team.name}
            </span>
          </div>
        </Fragment>
      ))}
    </div>
  );
}
