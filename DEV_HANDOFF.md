Dashboard Build, Dev Handoff

Fill in the blanks below, then paste the prompt at the bottom into Claude Code. It'll clone the template repo and build the dashboard using whatever you've filled in.

WHAT YOU'RE BUILDING

A sales and marketing dashboard functionally equivalent to the Property Hussle dashboard, for a different client. Same stack: Vite, React, TypeScript, Supabase, deployed on Vercel. Starting point: github.com/dudley-rgb/dashboard-template (public, "Use this template" to fork it). The repo has requirements.md (every tab, every metric, every formula) and BUILD_SOP.md (build order and code patterns) already in it, treat those as the spec.

FILL IN BELOW

From Dudley (brand and funnel specifics):
Client name:
VSL or landing page URL:
Currency:
UK client, VAT applies (yes/no):
Qualified lead threshold:
Premium lead threshold:
Brand primary color:
Brand secondary color:

Supabase:
Project URL:
Anon key:
Service role key:
Project ref:

Booking software (Calendly or equivalent):
API key or token:
Event type names in use (general, IG, phone-setting, webinar if applicable):
Webhook signing secret (if the tool supports one):

Lead form (Typeform or equivalent):
API key:
Webhook signing secret:

Deal Form (built fresh, no external account needed, just generate a shared secret):
Deal Form webhook secret:

End of Day forms (built fresh, one shared secret covers all roles):
EOD webhook secret:

Payment processor(s), fill in whichever this client actually uses:

Stripe
Secret key:
Webhook signing secret:

Whop
API key:
Webhook signing secret:

PayItMonthly (UK pay-monthly financing, optional)
Access key:
Secret:

Meta ads:
Access token:
Ad account ID:

Webinar funnel, only if this client runs one:
Which platform (WebinarJam, Zoom, etc.):
No live API for this one. After each webinar, manually export the attendee report from the platform, it should show join time, leave time, total time in the room, and whether they attended. Paste that export to Claude Code afterward and it gets matched and loaded in, same process used for Property Hussle. Set up the webinar_attendance schema and matching logic during the build even before the first real export exists.

Vercel:
Token:
Project name to use:

PROMPT FOR CLAUDE CODE

I'm building a sales and marketing dashboard for [CLIENT NAME]. Clone github.com/dudley-rgb/dashboard-template as the starting point, don't build from scratch. It should end up functionally equivalent to the Property Hussle dashboard: Overview, Closers, Phone Setters, DM Setters, Ads Tracking, Client CRM, Commissions, Financials Hub, Payments, Failed Payments, EOD Reports, Team Members, and a Webinar Funnel tab if this client runs webinars.

Read requirements.md and BUILD_SOP.md in the template repo first, they're the full spec, follow them.

Set up the Supabase project and push the schema using these credentials:
Project URL: [ ]
Anon key: [ ]
Service role key: [ ]
Project ref: [ ]

Wire up these integrations. Where the template supports both a webhook and a backup polling sync, set up both, not just one.

Booking software. API key: [ ]. Event types in use: [ ].
Lead form. API key: [ ]. Webhook secret: [ ].
Payment processor(s): [ FILL IN WHICHEVER OF STRIPE / WHOP / PAYITMONTHLY APPLY, WITH THEIR KEYS ]
Meta ads. Access token: [ ]. Ad account ID: [ ].

Build the Deal Form and End of Day forms fresh, no client credentials needed for these, just generate shared secrets and wire the webhook endpoints.
Deal Form secret: [ ]
EOD secret: [ ]

[Include this paragraph only if the client runs webinars] This client runs webinars via [PLATFORM]. There's no live API integration for it, attendee data comes in as a manual CSV export after each session. Set up the webinar_attendance table and matching logic now (match by email, derive joined-at and the 30/45-minute reached flags from the export's join time and time-in-room duration), so I can paste you a CSV after each webinar and you process it the same way. Ask me for the first export when it's ready.

Brand and funnel settings: client name [ ], VSL URL [ ], currency [ ], UK VAT applies [ ], qualified lead threshold [ ], premium lead threshold [ ], brand colors [ ].

Deploy to Vercel using this token and project name: [ ]

Once everything is wired up, walk through a full end-to-end test yourself, a real UTM-tagged link through to a booked call and a test deal, and confirm it all lands correctly in the dashboard before telling me it's done.
