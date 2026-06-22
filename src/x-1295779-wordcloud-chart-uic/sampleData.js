/**
 * Built-in sample words so the component renders something meaningful the moment
 * it is dropped onto a page, before the author binds the `words` property to a
 * real data resource. Mirrors the `words` default in index.js.
 *
 * Shape: Array<{ text: string, value: number, color?: string }>
 *   - `text`  = the word.
 *   - `value` = the weight (drives font size via the size scale).
 *   - `color` = optional per-word color (used when Color mode = By word and
 *               "Use per-word colors" is on).
 *
 * Note this is a FLAT array - there is no `series` / categorical x-axis here.
 * The word cloud sizes each word by `value` and spiral-packs them with d3-cloud.
 */
export const SAMPLE_WORDS = [
	{ text: 'incident', value: 120 },
	{ text: 'request', value: 88 },
	{ text: 'change', value: 76 },
	{ text: 'problem', value: 64 },
	{ text: 'outage', value: 58 },
	{ text: 'priority', value: 52 },
	{ text: 'resolution', value: 49 },
	{ text: 'escalation', value: 44 },
	{ text: 'knowledge', value: 41 },
	{ text: 'catalog', value: 39 },
	{ text: 'workflow', value: 37 },
	{ text: 'assignment', value: 35 },
	{ text: 'SLA', value: 33 },
	{ text: 'breach', value: 31 },
	{ text: 'approval', value: 29 },
	{ text: 'network', value: 28 },
	{ text: 'hardware', value: 26 },
	{ text: 'software', value: 25 },
	{ text: 'database', value: 24 },
	{ text: 'server', value: 23 },
	{ text: 'access', value: 22 },
	{ text: 'password', value: 21 },
	{ text: 'email', value: 20 },
	{ text: 'VPN', value: 18 },
	{ text: 'printer', value: 17 },
	{ text: 'license', value: 16 },
	{ text: 'backup', value: 15 },
	{ text: 'patch', value: 14 },
	{ text: 'monitoring', value: 13 },
	{ text: 'security', value: 12 },
	{ text: 'firewall', value: 11 },
	{ text: 'latency', value: 10 },
	{ text: 'restart', value: 9 },
	{ text: 'ticket', value: 8 },
	{ text: 'onboarding', value: 7 },
	{ text: 'reset', value: 6 }
];
