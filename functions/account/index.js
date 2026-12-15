import { staticWithAnswers } from "../../lib/first-answers.js";

export const onRequestGet = staticWithAnswers("/account/", ["/api/me", "/api/apps"]);
