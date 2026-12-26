import Image from "next/image";
import { AVATARS } from "@/lib/profile";

/** The user's picture: a food icon, or the initial of the name (specs/profile REQ-3). Decorative: the name is always beside it. */
export function Avatar({ name, avatar, className }: { name: string; avatar?: string | null; className: string }) {
  return (
    <span className={className} aria-hidden>
      {avatar && avatar in AVATARS ? <Image src={`/food/${avatar}.png`} alt="" width={96} height={96} unoptimized /> : (name.trim().charAt(0) || "U").toUpperCase()}
    </span>
  );
}
