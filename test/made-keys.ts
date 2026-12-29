// Every value is made up and built from pieces, so that no scanner takes this file for a leak.
const cut = (s: string) => (n: number) => s.repeat(10).slice(0, n);
export const mix = cut("q7Zr2LmX9vKtB4wNsH8cJdF3gYpR6aQe5uTiW1oE"), hex = cut("7f3a9c1e5b8d2064"), abc = cut("qZrLmXvKtBwNsHcJdFgYpRaQeuTiWoE"), num = cut("8203915746"), up = cut("K7QZ2MXW9R");
const id = `${hex(8)}-${hex(4)}-${hex(4)}-${hex(4)}-${hex(12)}`;
export const MADE: Record<string, string[]> = {
  "AWS access key": [`AKIA${up(16).replaceAll("9", "5")}`], "GitHub token": [`ghp_${mix(36)}`, `github_pat_${mix(82)}`], "Anthropic key": [`sk-ant-api03-${mix(90)}`], "OpenAI key": [`sk-proj-${mix(80)}`],
  "Stripe live key": [`sk_live_${mix(24)}`], "Stripe test key": [`sk_test_${mix(24)}`], "Slack token": [`xoxb-${num(12)}-${num(12)}-${mix(24)}`], "Slack webhook address": [`https://hooks.slack.com/services/T${up(9)}/B${up(9)}/${mix(24)}`],
  "npm token": [`npm_${mix(36)}`], "Resend key": [`re_${mix(8)}_${mix(24)}`], "SendGrid key": [`SG.${mix(22)}.${mix(43)}`], "Telegram bot token": [`${num(10)}:AA${mix(33)}`],
  "Supabase secret key": [`sb_secret_${mix(31)}`, `sbp_${hex(40)}`], "Database password": [`postgres://app:${mix(12)}@db.acme.test/x`],
  "Google API key": [`AIza${mix(35)}`], "Google Gemini key": [`AQ.Ab8RN6${mix(44)}`], "OpenRouter key": [`sk-or-v1-${hex(64)}`], "Groq key": [`gsk_${mix(52)}`], "xAI key": [`xai-${mix(80)}`], "Perplexity key": [`pplx-${mix(48)}`],
  "Hugging Face token": [`hf_${abc(34)}`], "Replicate token": [`r8_${mix(37)}`], "NVIDIA key": [`nvapi-${mix(64)}`], "Pinecone key": [`pcsk_${mix(6)}_${mix(63)}`], "LangSmith key": [`lsv2_pt_${hex(32)}_${hex(10)}`],
  "Tavily key": [`tvly-${mix(32)}`, `tvly-${mix(6)}-${mix(42)}`], "Firecrawl key": [`fc-${hex(32)}`], "GitLab token": [`glpat-${mix(20)}`, `gldt-${mix(20)}`], "Vercel token": [`vcp_${mix(56)}`], "Cloudflare token": [`cfut_${mix(40)}${hex(8)}`],
  "DigitalOcean token": [`dop_v1_${hex(64)}`], "Neon key": [`napi_${mix(64)}`], "PlanetScale password": [`pscale_pw_${mix(43)}`], "Render key": [`rnd_${mix(28)}`], "Fly.io token": [`FlyV1 fm2_${mix(120)}`], "Heroku key": [`HRKU-AA${mix(58)}`],
  "Terraform token": [`${mix(14)}.atlasv1.${mix(67)}`], "Databricks token": [`dapi${hex(32)}`], "Docker token": [`dckr_pat_${mix(27)}`], "Doppler token": [`dp.pt.${mix(43)}`, `dp.st.dev.${mix(43)}`], "PyPI token": [`pypi-AgEIcHlwaS5vcmc${mix(80)}`],
  "RubyGems key": [`rubygems_${hex(48)}`], "Azure storage key": [`AccountName=acme;AccountKey=${mix(86)}==;EndpointSuffix=core`], "Tailscale key": [`tskey-auth-${mix(11)}CNTRL-${mix(32)}`], "Linear key": [`lin_api_${mix(40)}`], "Notion token": [`ntn_${num(11)}${mix(35)}`],
  "Figma token": [`figd_${mix(40)}`], "Airtable token": [`pat${mix(14)}.${hex(64)}`], "Atlassian token": [`ATATT3${mix(180)}`], "Postman key": [`PMAK-${hex(24)}-${hex(34)}`], "Shopify token": [`shpat_${hex(32)}`],
  "Square token": [`sq0atp-${mix(22)}`, `EAAA${mix(60)}`], "Slack app or session token": [`xapp-1-A${up(10)}-${num(13)}-${hex(64)}`, `xoxd-${mix(60)}`], "Discord webhook address": [`https://discord.com/api/webhooks/${num(18)}/${mix(68)}`],
  "Teams webhook address": [`https://acme.webhook.office.com/webhookb2/${id}@${id}/IncomingWebhook/${hex(32)}/${id}`], "Brevo key": [`xkeysib-${hex(64)}-${mix(16)}`], "Polar token": [`polar_oat_${mix(43)}`], "Mapbox secret token": [`sk.eyJ1Ijoi${mix(40)}.${mix(22)}`],
  "1Password service token": [`ops_eyJ${mix(300)}`], "Sentry token": [`sntryu_${hex(64)}`, `sntrys_eyJ${mix(120)}`], "PostHog personal key": [`phx_${mix(43)}`], "Grafana token": [`glsa_${mix(32)}_${hex(8)}`, `glc_eyJ${mix(90)}`],
};
