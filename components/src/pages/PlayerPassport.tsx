import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '@/hooks/use-auth';
import { useSeo } from '@/hooks/use-seo';
import { MobileShell } from '@/layout/MobileShell';
import { AppHeader } from '@/layout/AppHeader';
import { Button } from '@/ui/button';
import { PlayerPerformanceCard } from '@/scoreroom/PlayerPerformanceCard';
import { PassportHistory } from '@/scoreroom/PassportHistory';
import { passportUrl } from '@/scoreroom/passport-format.shared.mjs';
import { playingRoles, savePassport, usePassport, type Passport, type PlayingRole } from '@/scoreroom/passport-api';
import { copyInvite, nativeShareLink, whatsappLink } from '@/scoreroom/invitation';

function PassportSettings({ passport }: { passport: Passport }) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<PlayingRole | ''>(passport.role ?? '');
  const [isPublic, setIsPublic] = useState(Boolean(passport.is_public));
  const [shareInRooms, setShareInRooms] = useState(Boolean(passport.share_in_rooms));
  const [sharePhoto, setSharePhoto] = useState(Boolean(passport.share_photo));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const shareUrl = passport.is_public && passport.share_id ? passportUrl(passport.share_id, location.origin).href : null;
  const title = `${passport.name ?? 'My'} Player Passport`;
  const text = 'View my cricket career on PlayTurf.';
  const save = async () => {
    setSaving(true);
    setMessage('');
    try {
      await savePassport(role || null, isPublic, shareInRooms, sharePhoto);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['player-passport'] }),
        queryClient.invalidateQueries({ queryKey: ['passport-roster'] }),
      ]);
      setMessage('Player Passport updated.');
    } catch {
      setMessage('Could not save your Player Passport. Try again.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <h3 className="text-lg font-black">Passport settings</h3>
      <label className="grid gap-1 text-sm font-bold">Preferred playing role
        <select value={role} onChange={(event) => setRole(event.target.value as PlayingRole | '')}
          className="min-h-11 rounded-xl border border-border bg-background px-3">
          <option value="">Choose a role</option>
          {playingRoles.map((option) => <option key={option}>{option}</option>)}
        </select>
      </label>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={shareInRooms} onChange={(event) => setShareInRooms(event.target.checked)} /> Show career stats to players in my rooms</label>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={isPublic} onChange={(event) => setIsPublic(event.target.checked)} /> Allow anyone with the link to see my career summary</label>
      {isPublic && <label className="flex gap-2 text-sm"><input type="checkbox" checked={sharePhoto} onChange={(event) => setSharePhoto(event.target.checked)} /> Show my Google photo on my public Passport</label>}
      <Button type="button" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save settings'}</Button>
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      {shareUrl && <div className="space-y-2 border-t border-border pt-3">
        <h4 className="font-bold">Share Player Passport</h4>
        <div className="flex flex-wrap gap-2">
          {typeof navigator.share === 'function' && <Button type="button" variant="outline" onClick={() => void nativeShareLink({ title, text, url: shareUrl })}>Share</Button>}
          <Button variant="outline" asChild><a href={whatsappLink(text, shareUrl)} target="_blank" rel="noopener noreferrer">WhatsApp</a></Button>
          <Button variant="outline" asChild><a href={`https://t.me/share/url?${new URLSearchParams({ url: shareUrl, text })}`} target="_blank" rel="noopener noreferrer">Telegram</a></Button>
          <Button type="button" variant="outline" onClick={() => void copyInvite(shareUrl, 'Passport link copied', 'Clipboard unavailable.')}>Copy link</Button>
        </div>
      </div>}
    </section>
  );
}

export default function PlayerPassport() {
  const { shareId } = useParams();
  const { pathname, search } = useLocation();
  const { user, loading } = useAuth();
  const owned = !shareId;
  const validShare = shareId && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(shareId) ? shareId : undefined;
  const query = usePassport(owned ? user?.user_id ?? null : null, undefined, undefined, validShare);
  useSeo({ title: 'Player Passport', description: 'PlayTurf cricket career and performance statistics.', path: pathname, noindex: true });
  const passport = query.data;
  return (
    <MobileShell>
      <AppHeader />
      <main className="mx-auto max-w-3xl space-y-4 px-4 py-5 pb-12">
        {owned && <Link to="/more" className="text-sm font-semibold text-primary">Back to Account</Link>}
        <h1 className="text-3xl font-black">Player Passport</h1>
        {owned && !user && !loading ? (
          <Link to="/login" state={{ from: pathname + search }} className="font-semibold text-primary">Sign in to view your Player Passport</Link>
        ) : query.isPending && (owned || validShare) ? (
          <p role="status" className="animate-pulse rounded-2xl bg-muted p-6 text-sm">Loading Player Passport…</p>
        ) : passport ? (
          <>
            <PlayerPerformanceCard passport={passport} own={owned} />
            {owned && <><PassportSettings passport={passport} /><PassportHistory matches={passport.history ?? []} /></>}
          </>
        ) : <p role="status" className="text-sm text-muted-foreground">{query.isError ? 'Player Passport could not be loaded.' : 'This Player Passport is unavailable.'}</p>}
      </main>
    </MobileShell>
  );
}
