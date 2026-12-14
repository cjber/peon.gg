// The board as tools for AI apps.

import { reported } from "../lib/alerts.js";
import { serveMcp } from "../lib/mcp.js";

export const onRequest = reported("/mcp", serveMcp);
