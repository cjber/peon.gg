import { staticWithAnswers } from "../../lib/first-answers.js";

export const onRequestGet = staticWithAnswers("/leaderboard/", ["/api/leaders"]);
