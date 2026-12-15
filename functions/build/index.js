import { staticWithAnswers } from "../../lib/first-answers.js";

export const onRequestGet = staticWithAnswers("/build/", ["/api/requests?progress=unclaimed"]);
