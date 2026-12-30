"use client";

import { useState } from "react";
import { ChefHat } from "lucide-react";

export default function OrderItemThumbnail({ src, name }: { src?: string | null; name: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const validSrc = typeof src === "string" && /^(https:\/\/|data:image\/(?:png|jpeg|webp);base64,|\/)/i.test(src) ? src : null;
  const showImage = Boolean(validSrc && failedSrc !== validSrc);
  return <span className="order-item-thumbnail" aria-label={name} role="img">
    {showImage
      ? <img src={validSrc!} alt={name} loading="lazy" decoding="async" onError={() => setFailedSrc(validSrc)} />
      : <ChefHat aria-hidden="true" size={22} />}
  </span>;
}
