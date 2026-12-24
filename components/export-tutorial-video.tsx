"use client";

import { Play } from "@phosphor-icons/react";
import Image from "next/image";
import { useState } from "react";

const videoId = "LVQsta5MvzA";
const videoTitle = "How to export Instagram followers to CSV";

export function ExportTutorialVideo() {
  const [demo, setDemo] = useState<"mobile" | "desktop" | null>(null);

  return (
    <div className="mt-8 max-w-3xl">
      <h3 className="mb-3 text-lg font-semibold">{videoTitle}</h3>
      <div className={`relative overflow-hidden rounded-2xl bg-[#102a24] ${demo === "mobile" ? "aspect-[390/844] max-w-[390px]" : "aspect-video min-h-[200px] w-full"}`}>
        {demo ? (
          <video
            ref={(player) => player?.focus()}
            aria-label={videoTitle}
            src={`/export-results-demo-${demo}.mp4`}
            autoPlay
            controls
            muted
            playsInline
            className="absolute inset-0 size-full object-contain"
          />
        ) : (
          <button
            type="button"
            aria-label="Play the Instagram follower export tutorial"
            onClick={() => setDemo(window.matchMedia("(max-width: 639px)").matches ? "mobile" : "desktop")}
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
