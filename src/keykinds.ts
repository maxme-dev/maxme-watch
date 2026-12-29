// Kinds of key that can be told by their shape alone. The formats of the second list were checked against the rules of
// Betterleaks (https://github.com/betterleaks/betterleaks), MIT License, Copyright (c) 2026 Zachary Rice. The full text is in NOTICE.md.
export interface KeyKind {
  name: string; find: RegExp;
  /** A key for trying things out. */
  test?: boolean;
  /** Often public on purpose, so it is only worth a note. */
  open?: boolean;
}

export const KINDS: KeyKind[] = [
  { name: "AWS access key", find: /\bAKIA[A-Z2-7]{16}\b/g },
  { name: "GitHub token", find: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{60,})/g },
  { name: "Anthropic key", find: /\bsk-ant-[\w-]{24,}/g },
  { name: "OpenAI key", find: /\bsk-(?!ant-|or-v1-)(?=[\w-]{0,200}\d)(?=[\w-]{0,200}[A-Z])(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}/g },
  { name: "Stripe live key", find: /\b[sr]k_live_[A-Za-z0-9]{16,}/g },
  { name: "Stripe test key", find: /\b[sr]k_test_[A-Za-z0-9]{16,}/g, test: true },
  { name: "Slack token", find: /\bxox[abeprs]-[A-Za-z0-9-]{20,}/g },
  { name: "Slack webhook address", find: /hooks\.slack\.com\/services\/T\w+\/B\w+\/\w{16,}/g },
  { name: "npm token", find: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { name: "Resend key", find: /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}\b/g },
  { name: "SendGrid key", find: /\bSG\.[\w-]{16,}\.[\w-]{32,}/g },
  { name: "Telegram bot token", find: /\b\d{8,10}:AA[\w-]{33}\b/g },
  { name: "Supabase secret key", find: /\b(?:sb_secret_[\w-]{20,}|sbp_[a-f0-9]{40})\b/g },
  { name: "Database password", find: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^:\s/@"'`]{1,100}:[^@\s"'`]{6,300}@[\w.-]+/g },

  // AI services
  { name: "Google API key", find: /\bAIza[\w-]{35}(?![\w-])/g, open: true },
  { name: "Google Gemini key", find: /\bAQ\.Ab8RN6[\w-]{44}(?![\w-])/g },
  { name: "OpenRouter key", find: /\bsk-or-v1-[0-9a-f]{64}\b/g },
  { name: "Groq key", find: /\bgsk_[A-Za-z0-9]{52}\b/g },
  { name: "xAI key", find: /\bxai-(?=[\w-]{0,60}[A-Z])(?=[\w-]{0,60}\d)[\w-]{70,}/g },
  { name: "Perplexity key", find: /\bpplx-[A-Za-z0-9]{48}\b/g },
  { name: "Hugging Face token", find: /\bhf_(?=[a-z]*[A-Z])(?=[A-Z]*[a-z])[A-Za-z]{34}\b/g },
  { name: "Replicate token", find: /\br8_[A-Za-z0-9]{37}\b/g },
  { name: "NVIDIA key", find: /\bnvapi-[\w-]{60,}/g },
  { name: "Pinecone key", find: /\bpcsk_[A-Za-z0-9]{5,6}_[A-Za-z0-9]{63}\b/g },
  { name: "LangSmith key", find: /\blsv2_(?:pt|sk)_[0-9a-f]{32}_[0-9a-f]{10}\b/g },
  { name: "Tavily key", find: /\btvly-(?:[A-Za-z0-9]{6}-)?[A-Za-z0-9]{32,42}\b/g },
  { name: "Firecrawl key", find: /\bfc-[a-f0-9]{32}\b/g },

  // Hosting, databases and packages
  { name: "GitLab token", find: /\bgl(?:pat|dt|rt|ptt|soat|ft|imt|agent|cbt|ffct|oas)-(?=[\w-]{0,40}\d)[\w-]{20,}/g },
  { name: "Vercel token", find: /\bvc[pickar]_[\w-]{56}(?![\w-])/g },
  { name: "Cloudflare token", find: /\bcf[ua]t_[A-Za-z0-9]{40}[a-f0-9]{8}\b/g },
  { name: "DigitalOcean token", find: /\bdo[opr]_v1_[a-f0-9]{64}\b/g },
  { name: "Neon key", find: /\bnapi_[A-Za-z0-9]{64}\b/g },
  { name: "PlanetScale password", find: /\bpscale_(?:pw|tkn|oauth)_[\w=.-]{32,}/g },
  { name: "Render key", find: /\brnd_(?=[A-Za-z]*\d)[A-Za-z0-9]{28}\b/g },
  { name: "Fly.io token", find: /\bFlyV1 [\w=\-,/+]{100,}/g },
  { name: "Heroku key", find: /\bHRKU-AA[\w-]{58}(?![\w-])/g },
  { name: "Terraform token", find: /\b[A-Za-z0-9]{14}\.atlasv1\.[\w=-]{60,}/g },
  { name: "Databricks token", find: /\bdapi[a-f0-9]{32}\b/g },
  { name: "Docker token", find: /\bdckr_[po]at_[\w-]{27,}/g },
  { name: "Doppler token", find: /\bdp\.(?:pt|st|ct|sa|scim|audit)\.[\w.-]{40,}/g },
  { name: "PyPI token", find: /\bpypi-AgEIcHlwaS5vcmc[\w-]{50,}/g },
  { name: "RubyGems key", find: /\brubygems_[a-f0-9]{48}\b/g },
  { name: "Azure storage key", find: /\bAccountKey=[A-Za-z0-9+/]{86}==/g },
  { name: "Tailscale key", find: /\btskey-[a-z]+-?[A-Za-z0-9]{4,}CNTRL-[A-Za-z0-9]{20,}/g },

  // Work tools, shops and messages
  { name: "Linear key", find: /\blin_(?:api|oauth)_[A-Za-z0-9]{40}\b/g },
  { name: "Notion token", find: /\bntn_[0-9]{11}[A-Za-z0-9]{35}\b/g },
  { name: "Figma token", find: /\bfig[dor]_(?=[\w-]{0,40}\d)[\w-]{38,}/g },
  { name: "Airtable token", find: /\bpat[A-Za-z0-9]{14}\.[a-f0-9]{64}\b/g },
  { name: "Atlassian token", find: /\bATAT[\w=-]{100,}/g },
  { name: "Postman key", find: /\bPMAK-[a-f0-9]{24}-[a-f0-9]{34}\b/gi },
  { name: "Shopify token", find: /\bshp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}\b/g },
  { name: "Square token", find: /\bsq0(?:atp|csp)-[\w-]{22,60}(?![\w-])|(?<![\w/+-])EAAA(?=[\w-]{0,59}\d)[\w-]{60}(?![\w/+=-])/g },
  { name: "Slack app or session token", find: /\bxapp-\d-[A-Z0-9]+-\d+-[a-z0-9]{20,}|\bxox[dc]-[\w%/+-]{40,}/g },
  { name: "Discord webhook address", find: /\bdiscord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d{17,19}\/[\w-]{68}/g },
  { name: "Teams webhook address", find: /\.webhook\.office\.com\/webhookb2\/[\w-]{36}@[\w-]{36}\/IncomingWebhook\/\w{32}/g },
  { name: "Brevo key", find: /\bxkeysib-[a-f0-9]{64}-[A-Za-z0-9]{16}\b/g },
  { name: "Polar token", find: /\bpolar_(?:oat|pat|at_[ou])_[\w-]{20,}/g },
  { name: "Mapbox secret token", find: /\bsk\.eyJ1Ijoi[\w-]{15,}\.[\w-]{22}/g },
  { name: "1Password service token", find: /\bops_eyJ[\w+/]{250,}/g },

  // Monitoring
  { name: "Sentry token", find: /\bsntry(?:u_[a-f0-9]{64}|s_eyJ[\w+/=]{40,})/g },
  { name: "PostHog personal key", find: /\bphx_[\w-]{41,}/g },
  { name: "Grafana token", find: /\bglsa_[A-Za-z0-9]{32}_[A-Fa-f0-9]{8}\b|\bglc_eyJ[\w+/=]{40,}/g },
];
