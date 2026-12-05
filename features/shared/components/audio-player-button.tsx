'use client';

import { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import type { ContentStatus } from '@/features/shared/types';
import { cn } from '@/lib/utils';

interface AudioPlayerButtonProps {
  textLez: string;
  transcriptionRu?: string | null;
  audioPath?: string | null;
  audioStatus?: ContentStatus;
  size?: 'sm' | 'md';
}

export function AudioPlayerButton({
  textLez,
  transcriptionRu,
  audioPath,
  audioStatus = 'draft',
  size = 'sm',
}: AudioPlayerButtonProps) {
  const [isPlaying, setIsPlaying] = useState(false);

  const hasVerifiedNativeAudio =
    Boolean(audioPath) && audioStatus === 'published';

  // Hide audio controls completely until a verified native recording exists
  if (!hasVerifiedNativeAudio || !audioPath) {
    return null;
  }

  function handlePlay() {
    if (isPlaying || !audioPath) return;

    try {
      setIsPlaying(true);
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const fullUrl = audioPath.startsWith('http')
        ? audioPath
        : `${supabaseUrl}/storage/v1/object/public/audio/${audioPath}`;
      const audio = new Audio(fullUrl);
      audio.onended = () => setIsPlaying(false);
      audio.onerror = () => setIsPlaying(false);
      void audio.play();
    } catch {
      setIsPlaying(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handlePlay}
      title="Прослушать запись носителя языка"
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-secondary font-semibold text-foreground transition-colors hover:bg-secondary/80',
        size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs',
        isPlaying && 'border-primary bg-primary text-[#F8FAFC]'
      )}
    >
      {isPlaying ? (
        <VolumeX className="h-3.5 w-3.5" />
      ) : (
        <Volume2 className="h-3.5 w-3.5" />
      )}
      <span>{isPlaying ? 'Звучит...' : 'Слушать'}</span>
    </button>
  );
}
