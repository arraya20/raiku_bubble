const AVATARS = ["nova", "kai", "mira", "zen", "luma"];

export const LEVELS = [
  { id: 1, timeLimit: 90, rows: 4, avatarPool: AVATARS.slice(0, 3), objective: { type: "clearAll" }, blocker: null },
  { id: 2, timeLimit: 85, rows: 5, avatarPool: AVATARS.slice(0, 3), objective: { type: "clearAll" }, blocker: null },
  { id: 3, timeLimit: 80, rows: 5, avatarPool: AVATARS.slice(0, 4), objective: { type: "clearAll" }, blocker: null },
  { id: 4, timeLimit: 75, rows: 6, avatarPool: AVATARS.slice(0, 4), objective: { type: "clearAll" }, blocker: "static" },
  { id: 5, timeLimit: 70, rows: 6, avatarPool: AVATARS.slice(0, 4), objective: { type: "clearAll" }, blocker: "static" },
  { id: 6, timeLimit: 65, rows: 7, avatarPool: AVATARS, objective: { type: "clearAll" }, blocker: "static" },
  { id: 7, timeLimit: 60, rows: 7, avatarPool: AVATARS, objective: { type: "clearAll" }, blocker: "armored" },
  { id: 8, timeLimit: 55, rows: 7, avatarPool: AVATARS, objective: { type: "clearAll" }, blocker: "armored" },
  { id: 9, timeLimit: 50, rows: 8, avatarPool: AVATARS, objective: { type: "clearAll" }, blocker: "armored" },
  { id: 10, timeLimit: 45, rows: 8, avatarPool: AVATARS, objective: { type: "clearAll" }, blocker: "armored" },
];

export const AVATAR_PROFILES = {
  nova: { name: "Nova", initials: "NV", accent: "#b4ff19", imageSrc: "./assets/avatars/nova.jpg?v=leaderboard-live-1" },
  kai: { name: "Kai", initials: "KI", accent: "#ff2f92", imageSrc: "./assets/avatars/kai.jpg?v=leaderboard-live-1" },
  mira: { name: "Mira", initials: "MR", accent: "#e5ad2a", imageSrc: "./assets/avatars/mira.jpg?v=leaderboard-live-1" },
  zen: { name: "Zen", initials: "ZN", accent: "#8e7dff", imageSrc: "./assets/avatars/zen.jpg?v=leaderboard-live-1" },
  luma: { name: "Luma", initials: "LM", accent: "#69e9ff", imageSrc: "./assets/avatars/luma.jpg?v=leaderboard-live-1" },
};
