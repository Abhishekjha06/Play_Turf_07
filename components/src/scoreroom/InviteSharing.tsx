import { useEffect, useState } from 'react';
import { Link2, MessageCircle, Share2 } from 'lucide-react';
import { Button } from '@/ui/button';
import { describeInvitation, inviteUrl } from './invitation.shared.mjs';
import { copyInvite } from './invitation';
import type { Room } from './api';

export function InviteSharing({ room }: { room: Room }) {
  const url = inviteUrl(window.location.origin, room.code).href;
  const invite = describeInvitation(room);
  const [qr, setQr] = useState('');
  const whatsapp = new URL('https://wa.me/');
  whatsapp.searchParams.set('text', invite.message + '\n' + url);

  useEffect(() => {
    let active = true;
    void import('qrcode')
      .then(({ default: qrCode }) => qrCode.toDataURL(url, { width: 160, margin: 2 }))
      .then((image) => { if (active) setQr(image); })
      .catch(() => {});
    return () => { active = false; };
  }, [url]);

  const copyLink = () => copyInvite(url, 'Invite link copied');
  const share = async () => {
    try {
      await navigator.share({ title: invite.title, text: invite.message, url });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) await copyLink();
    }
  };

  return (
    <div className="space-y-3">
      {qr && <img className="mx-auto rounded-xl" src={qr} width={160} height={160} alt="Scan to open the room invite" />}
      <div className="flex flex-wrap justify-center gap-2">
        {typeof navigator.share === 'function' && (
          <Button type="button" onClick={() => void share()}><Share2 aria-hidden /> Share invite</Button>
        )}
        <Button asChild variant="outline">
          <a href={whatsapp.href} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden /> WhatsApp</a>
        </Button>
        <Button type="button" variant="outline" onClick={() => void copyLink()}><Link2 aria-hidden /> Copy link</Button>
      </div>
    </div>
  );
}
