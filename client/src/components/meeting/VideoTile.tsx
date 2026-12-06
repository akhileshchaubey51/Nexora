import React, { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { Mic, MicOff, Hand, MonitorUp, PictureInPicture2 } from 'lucide-react';
import { Badge } from '../ui/Badge';

interface VideoTileProps {
  stream: MediaStream | null | undefined;
  displayName: string;
  isLocal?: boolean;
  isMuted: boolean;
  isCameraOff: boolean;
  isHandRaised?: boolean;
  isScreenSharing?: boolean;
  isSpeaking?: boolean;
  role?: string;
  speakerDeviceId?: string;
  spotlight?: boolean;
  onPin?: () => void;
}

export const VideoTile: React.FC<VideoTileProps> = ({
  stream,
  displayName,
  isLocal = false,
  isMuted,
  isCameraOff,
  isHandRaised = false,
  isScreenSharing = false,
  isSpeaking = false,
  role,
  speakerDeviceId,
  spotlight = false,
  onPin,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== (stream ?? null)) {
      el.srcObject = stream ?? null;
    }
    if (!isLocal && speakerDeviceId && 'setSinkId' in el) {
      (el as HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> })
        .setSinkId?.(speakerDeviceId)
        .catch(() => undefined);
    }
  }, [stream, isLocal, speakerDeviceId]);

  const hasLiveVideo =
    Boolean(stream) &&
    stream!.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) &&
    (!isCameraOff || isScreenSharing);

  const handlePiP = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = videoRef.current;
    if (!el || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement === el) {
        await document.exitPictureInPicture();
      } else {
        await el.requestPictureInPicture();
      }
    } catch {
      // Browser PiP unavailable
    }
  };

  return (
    <motion.div
      layout
      onClick={onPin}
      className={`nexora-video-tile group flex items-center justify-center ${
        spotlight ? 'min-h-[340px] sm:min-h-[440px]' : 'min-h-[190px] sm:min-h-[220px]'
      } ${isSpeaking && !isMuted ? 'nexora-video-tile--speaking nexora-speaking-indicator' : ''} ${
        onPin ? 'cursor-pointer' : ''
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal}
        className={`h-full w-full ${
          isScreenSharing ? 'object-contain bg-black' : 'object-cover'
        } ${isLocal && !isScreenSharing ? '-scale-x-100' : ''} ${
          hasLiveVideo ? 'opacity-100' : 'opacity-0 absolute'
        }`}
      />

      {!hasLiveVideo && (
        <div className="flex flex-col items-center justify-center gap-3 p-6">
          <div
            className="flex h-16 w-16 items-center justify-center rounded-full font-display text-xl font-bold shadow-lg"
            style={{
              background: 'var(--gradient-brand)',
              color: 'var(--accent-contrast)',
            }}
          >
            {displayName.slice(0, 2).toUpperCase()}
          </div>
          <span className="text-xs text-[#a8c1bf]">Camera off</span>
        </div>
      )}

      {/* Top Indicators */}
      <div className="absolute top-3 right-3 left-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {isScreenSharing && (
            <Badge tone="cyan" className="nexora-screenshare-badge">
              <MonitorUp className="h-3 w-3" /> Presenting
            </Badge>
          )}
          {isHandRaised && (
            <Badge tone="warning">
              <Hand className="h-3 w-3" /> Hand Raised
            </Badge>
          )}
        </div>
        {hasLiveVideo && document.pictureInPictureEnabled && (
          <button
            type="button"
            onClick={handlePiP}
            title="Picture-in-Picture"
            className="opacity-0 group-hover:opacity-100 rounded-lg bg-black/55 p-1.5 text-white transition-opacity hover:bg-black/80 cursor-pointer"
          >
            <PictureInPicture2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Bottom Nameplate & Mic Bar */}
      <div className="absolute right-3 bottom-3 left-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 rounded-xl bg-black/65 px-2.5 py-1.5 backdrop-blur-md">
          <span
            className={`flex h-5 w-5 items-center justify-center rounded-md ${
              isMuted
                ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                : 'bg-[var(--mod-video-soft)] text-[var(--mod-video)]'
            }`}
          >
            {isMuted ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
          </span>
          <span className="truncate text-xs font-medium text-white">
            {displayName} {isLocal ? '(You)' : ''}
          </span>
          {role === 'HOST' && (
            <span className="rounded bg-[var(--mod-video-soft)] px-1.5 py-0.5 text-xs font-semibold text-[var(--mod-video)]">
              HOST
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
};
