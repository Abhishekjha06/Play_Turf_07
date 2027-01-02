export const inviteJoinPath = '/score-room/join/';
export const inviteImagePath = '/score-room/invite-image.png';
export const inviteImageSize = { width: 1200, height: 630 };

export function inviteCode(value) {
  const code = value?.trim().toUpperCase();
  return /^[A-Z0-9]{6}$/.test(code) ? code : null;
}

export function inviteUrl(origin, code) {
  return new URL(inviteLink(code), origin);
}

export function inviteLink(code) {
  return inviteJoinPath + '?' + new URLSearchParams({ code });
}

export function describeInvitation(room) {
  if (room?.is_public === true) {
    const format = `${room.team_size}v${room.team_size}`;
    return {
      visibility: 'Public Room',
      title: `${room.team_a} vs ${room.team_b} | PlayTurf ScoreRoom`,
      description: `${room.name} · ${format} cricket · ${room.max_overs} overs per side. Join the match on PlayTurf.`,
      message: `Join ${room.team_a} vs ${room.team_b} on PlayTurf ScoreRoom! ${format} cricket · ${room.max_overs} overs per side.`,
      match: {
        name: room.name,
        teamA: room.team_a,
        teamB: room.team_b,
        format,
        overs: room.max_overs,
        host: room.host_name,
      },
    };
  }
  return {
    visibility: 'Private Room',
    title: 'Private ScoreRoom invitation | PlayTurf',
    description: 'You’re invited to a private cricket match on PlayTurf. Open the invitation to sign in and join.',
    message: 'You’re invited to a private cricket match on PlayTurf ScoreRoom. Join with this invite:',
    match: null,
  };
}
