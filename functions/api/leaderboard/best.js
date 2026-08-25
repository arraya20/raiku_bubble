import { handleBestScore, methodNotAllowed } from "../../../server/leaderboard-api.js";

export function onRequestGet(context) {
  return handleBestScore(context);
}

export function onRequest() {
  return methodNotAllowed("GET");
}
