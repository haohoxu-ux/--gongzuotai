import type { Post, TeacherId } from "./accounts";

export const teacherPortrait: Record<TeacherId, number> = { sun: 1, xu: 6, yang: 7 };
export const orbitCover = (index: number) => "/orbits/cover-" + index + ".webp";

export function postCover(post: Post) {
  const day = Number(post.date.slice(-2));
  return orbitCover((day + 2) % 9);
}

