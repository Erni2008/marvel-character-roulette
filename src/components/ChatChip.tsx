import { MessageCircle } from 'lucide-react';
import { useShared } from '../app/useShared';
import type { ChatRound } from '../app/chat';

/** tablet: how many in chat already got this hero (the full chat panel is on stream only) */
export default function ChatChip({ roundKey, t }: { roundKey: string; t: (en: string, ru: string) => string }) {
  const [on] = useShared('chat.on', false),
    [r] = useShared<ChatRound | null>('chat.round', null);
  if (!on) return null;
  const n = r && r.key === roundKey ? r.count : 0;
  return (
    <span className={`sc-chat ${n ? 'has' : ''}`} title={t('Chat guesses', 'Чат угадывает')}>
      <MessageCircle size={14} /> {t('chat', 'чат')} {n}
    </span>
  );
}
