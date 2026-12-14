import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

interface AccountAvatarProps {
  name: string;
  photoUrl?: string;
  className?: string;
}

export function AccountAvatar({ name, photoUrl, className }: AccountAvatarProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const initial = name.trim().charAt(0).toUpperCase() || 'U';

  useEffect(() => {
    setImageFailed(false);
  }, [photoUrl]);

  return (
    <span
      aria-label={`Avatar for ${name || 'account'}`}
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1E1B18] text-sm font-semibold text-[#F9F6F0]',
        className,
      )}
      role="img"
    >
      {photoUrl && !imageFailed ? (
        <img
          alt=""
          className="h-full w-full object-cover"
          onError={() => setImageFailed(true)}
          src={photoUrl}
        />
      ) : (
        initial
      )}
    </span>
  );
}
