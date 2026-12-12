"use client";

import { Play } from "@phosphor-icons/react";
import Image from "next/image";
import { useState } from "react";

const videoId = "LVQsta5MvzA";
const videoTitle = "How to export Instagram followers to CSV";

export function ExportTutorialVideo() {
  const [showPlayer, setShowPlayer] = useState(false);

  return (
    <div className="mt-8 max-w-3xl">
      <h3 className="mb-3 text-lg font-semibold">{videoTitle}</h3>
      <div className="relative aspect-video min-h-[200px] w-full rounded-2xl bg-[#102a24]">
        {showPlayer ? (
          <iframe
            ref={(player) => player?.focus()}
            title={videoTitle}
            src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&playsinline=1`}
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            className="absolute inset-0 size-full rounded-2xl"
          />
        ) : (
          <button
            type="button"
            aria-label="Play the Instagram follower export tutorial"
            onClick={() => setShowPlayer(true)}
            className="focus-ring group absolute inset-0 grid size-full cursor-pointer place-items-center overflow-hidden rounded-2xl"
          >
            <Image src="/export-followers-tutorial.webp" alt="" fill unoptimized className="object-contain" />
            <span className="relative grid size-14 place-items-center rounded-full bg-white text-[#102a24] shadow-lg group-hover:bg-[#e4efe9]">
              <Play aria-hidden size={25} weight="fill" />
            </span>
          </button>
        )}
      </div>
      <a
        href={`https://www.youtube.com/watch?v=${videoId}`}
        target="_blank"
        rel="noreferrer"
        className="focus-ring mt-3 inline-block rounded text-sm font-medium text-[var(--accent)] underline underline-offset-4"
      >
        Watch on YouTube
      </a>
    </div>
  );
}
