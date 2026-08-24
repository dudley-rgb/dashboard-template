# Edge Functions

Each folder is a Supabase Edge Function. Two flavours:

## Polling syncs (cron-triggered)

| Function | Cadence | Wired? | Env needed |
|---|---|---|---|
| `calendly-sync` | every 5 min | stub | `CALENDLY_API_KEY`, `CALENDLY_USER_URI` |
| `stripe-sync` | every 5 min | stub | `STRIPE_SECRET_KEY` |
| `whop-sync` | every 5 min | not started | `WHOP_API_KEY` |
| `pim-sync` | every 30 min | not started | `PIM_API_KEY` |
| `meta-ads-sync` | hourly + daily | not started | `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID` |
| `google-ads-sync` | daily | not started | Google Ads OAuth creds |
| `youtube-stats-sync` | daily | not started | `YOUTUBE_API_KEY`, `YOUTUBE_CHANNEL_ID` |
| `close-leads-sync` | every 15 min | not started | `CLOSE_API_KEY` |
| `missed-installment-cron` | daily | not started | (internal) |

## Webhook endpoints (HTTP-triggered)

| Function | Verifies | Wired? |
|---|---|---|
| `typeform-lead-webhook` | HMAC SHA-256 (`TYPEFORM_SECRET`) | stub |
| `webinarjam-register-webhook` | shared token | not started |
| `deal-form-webhook` | shared token (`DEAL_FORM_SECRET`) | stub |
| `eod-form-webhook` | shared token (`EOD_FORM_SECRET`) | stub |

## Local dev

```bash
supabase functions serve --env-file ../../.env.local
```

## Deploy

```bash
supabase functions deploy <name> --project-ref $SUPABASE_PROJECT_REF
supabase secrets set CALENDLY_API_KEY=... --project-ref $SUPABASE_PROJECT_REF
```

## Cron scheduling

In Supabase SQL editor:

```sql
select cron.schedule('calendly-sync', '*/5 * * * *',
  $$ select net.http_post(
       url:='https://<ref>.supabase.co/functions/v1/calendly-sync',
       headers:='{"Authorization":"Bearer <anon-key>"}'::jsonb
     ) $$);
```

(Or use external cron — GitHub Actions, Vercel Cron, etc.)
