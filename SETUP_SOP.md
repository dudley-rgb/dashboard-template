How to Set Up a Client Sales Dashboard, From Zero

This is a complete, start to finish guide for setting up a sales and marketing dashboard for a client, the same kind of dashboard we built for Property Hussle. It is written for someone who has never worked on this specific system before. Follow the steps in order. Do not skip ahead.

The dashboard pulls together data from several different places (bookings, payments, ad spend, forms) into one live view. Most clients already have some of these tools running (a booking calendar, a lead form, a payment processor). Your job is not to set those tools up from scratch, it is to connect the ones that already exist into the dashboard, and to build the few pieces that do not exist anywhere yet (mainly the Deal Form and the End of Day forms).

By the end you will have: a working database, a live dashboard website, and every external tool sending its data into that dashboard automatically.

STEP 1. Understand the shape of the system before you touch anything

Every client gets their own private database and their own private dashboard. Nothing is ever shared between clients. This is not optional, it is a hard rule, because one client's leads, payments and customer names must never be visible to another client.

The database lives in a tool called Supabase. Think of Supabase as a spreadsheet that lives online, that other tools can write into automatically, and that our dashboard reads from to show numbers and tables.

The dashboard itself is a website (built once as a template, then copied for each new client) that logs into that client's Supabase database and displays the numbers.

Data gets into Supabase in two ways.

The first way is called polling. This means a small automated job runs every few minutes and asks an external system (like a booking calendar, or a payment processor) "has anything new happened since I last checked?" and copies the answer into Supabase. This is the reliable backbone. Even if something else goes wrong, polling will always eventually catch every event.

The second way is called a webhook. A webhook is a URL that we give to an external tool, and the tool calls that URL the instant something happens (for example, the instant someone submits a form). This is faster than polling, but less reliable on its own, because if our server is briefly down the message can be lost. That is why for the most important data (bookings and payments) we use both a webhook and a polling job as a backup.

You do not need to build either of these from scratch. The dashboard template already contains the code for all of this. Your job in this guide is to create accounts, generate keys and tokens, and paste them into the right places so the code that already exists can talk to each tool.

STEP 2. Create the Supabase project

Go to supabase.com and log in (or create an account if this is the first time).

Click New Project.

Name the project using the client's name, for example property-hussle-dashboard. This keeps it easy to find later.

Pick a region close to where the client's team actually works. If the team is mostly in the UK, pick London. If mostly in the US, pick a US region.

Click Create. Wait a minute or two while Supabase provisions the project.

Once it is ready, go to the project's Settings, then API. You will see three important values here.

The Project URL. This is the address of the client's database.

The anon public key. This is a key that is safe to put inside the actual dashboard website, because it only allows limited, safe actions.

The service role key. This key has full admin power over the database. It must never be exposed in the website's code, and must never be committed to GitHub. It is only ever used inside secure backend functions.

Copy all three of these values somewhere safe for now, you will paste them into the client's .env file in the next step.

STEP 3. Get the dashboard codebase running against that new project

You do not build the dashboard's code from scratch. Start from the dashboard-template repository at github.com/dudley-rgb/dashboard-template. Create your own free GitHub account if you do not already have one, then on that page click the green "Use this template" button and choose "Create a new repository" to make your own copy of it under your own GitHub account. That copy is now yours to work in, it is fully independent of the original.

A note on what you are starting from: this template is a working skeleton, not a finished dashboard. It has the login screen, the folder structure, the database schema for the core tables, and a handful of the webhook functions already built. It does not yet have every tab fully built out. The requirements.md file in this same repository describes every tab, every metric and every formula in full detail, and BUILD_SOP.md describes the technical build patterns to use. Use both as your spec for building out the rest.

Open the new project's folder on your computer.

Install its dependencies (the exact command depends on the package manager the project uses, but it is a single install command run from inside the project folder).

Create a file called .env inside the project folder. Paste in the Project URL, the anon key and the service role key from Step 2, each on its own line, in the format KEY=value. Never commit this file to GitHub. It should already be listed in .gitignore, but double check.

Apply the database schema to the new Supabase project. The template comes with a set of migration files that create all of the required tables (leads, bookings, payments, deals, and so on). Running the migration push command applies every one of these files to the new project in order.

Run the dashboard's local development server and open it in a browser. You should see a login screen. If you see that, the dashboard is correctly talking to the new Supabase project.

STEP 4. Create the first admin login

Go into Supabase, into the Authentication section, and manually create a new user with an email and password. This will be your first login.

Then go into the database's team_members table and add a matching row for that same person: their name, their email (must match exactly), their role set to admin, and their status set to active.

Log into the dashboard using that email and password. You should now see the full dashboard with every tab visible, because admins can see everything.

STEP 5. Connect the booking software

The client almost certainly already has a booking tool set up and already has real call types and a real calendar in use, most commonly Calendly, sometimes something else like GoHighLevel's calendar. You are not setting this up from scratch, you are connecting the dashboard to whatever they already have running.

Find out which tool the client actually uses to book calls. Ask them if it is not obvious.

Inside that tool, confirm the different call types that already exist (for example a general application call, one used for Instagram DM bookings, one used for outbound phone bookings, and a webinar call type if they run webinars). You do not need to create these, they should already exist, you are just noting what they are called so the dashboard can recognise them correctly.

The dashboard recognises which type of call a booking is by reading the event or appointment's name. Keep whatever naming pattern is already in use consistent (for example if IG bookings already use "(ig)" somewhere in the name), and do not rename these later without checking the dashboard still recognises them.

Get an API key or access token from the booking tool's own integration or developer settings. Paste this into the client's .env file.

Set up a webhook from the booking tool pointing to the dashboard's booking webhook function, so that the moment someone books, cancels or no shows, the dashboard is told immediately. There is also a backup polling job that checks the booking tool's API every few minutes in case a webhook event is ever missed, so nothing falls through the cracks.

If bookings from a particular link ever suddenly stop attributing correctly, the most common cause is the booking tool quietly changing that call type's internal ID (this happens in Calendly if an event type is deleted and recreated). The fix is to make sure the dashboard is matching by the name pattern, not by that internal ID alone.

STEP 6. Connect the lead capture form

The client almost certainly already has a lead form live somewhere, most commonly Typeform, that a visitor fills in before they can book a call. You are not building this form from scratch, you are connecting it to the dashboard and making sure it is carrying the right hidden data through.

Open the existing form and add hidden fields for utm_source, utm_medium, utm_campaign, utm_content, utm_term and campaign_id, if they are not already there. A hidden field does not show up to the person filling in the form, but it silently carries information through from the web address that brought them to the form. This is how we know which ad or which video brought this exact lead in. Step 10 below explains UTM parameters in full detail.

Get an API key from the form tool's developer settings, and generate a webhook signing secret. Paste both into the client's .env file.

In the form's settings, add a webhook pointing to the dashboard's lead form webhook function, and paste in the same signing secret so the dashboard can confirm the submission genuinely came from that form and not somewhere else.

If using Typeform specifically, and you also want to capture people who start the form but do not finish it (a partial submission), you must do two separate things, not just one. First, enable the partial submission event type through Typeform's API settings. Second, go into the form editor itself and manually place a "Partial submit point" at whatever question you want to count as "far enough to count as a partial lead." If you only do the first of these two steps, nothing will happen, because Typeform will not fire the partial event without a submit point placed inside the form editor.

STEP 7. Build the Deal Form, where closed sales get recorded

This one does not already exist anywhere, you need to build it. There is no external system that automatically knows when a closer has sold something, a human has to tell the system, and this form is how they do that.

Build a simple form (a Typeform or a Google Form both work) that a closer fills in immediately after they close a deal. Include these fields:

The lead's email or phone number, so the dashboard can match the deal to the right person.

What they bought (the name of the program or product).

The total contract value, and the currency.

Whether they paid in full or on a payment plan.

If the client wants to track payment plans and installments (this shows up on the Client CRM tab as "on track" or "behind" status), you must include, for each installment, a due date, an amount, and a way to mark it paid or not paid later. Without these fields, the dashboard has no way to know when an installment was due, and the Client CRM tab will not be able to flag anyone as behind on payments.

Generate a shared secret for this form and connect its submissions to the dashboard's Deal Form webhook function.

When this form is submitted, the dashboard automatically creates a row in the deals table and links it to the matching lead. This is what powers the Commissions tab, the Client CRM tab, and the closed deal numbers across the rest of the dashboard. Build this step regardless of which payment processor the client uses or whether they use one at all, the Deal Form is what records that a sale happened, separately from whether the money has actually landed yet.

STEP 8. Set up the End of Day report forms

Closers, phone setters and DM setters each fill in their own short End of Day form, so the sales team's daily activity shows up in the dashboard.

Build one form per role (the questions will differ slightly per role, for example a closer reports different numbers than a phone setter does).

Generate a shared secret for each and connect them to the dashboard's End of Day webhook function, the same pattern as the Deal Form above.

STEP 9. Connect Meta, the Facebook and Instagram ads account

This step connects the dashboard to the client's Meta ad account, so you can see ad spend and results directly inside the dashboard, matched up against the leads and sales those ads actually produced.

First, confirm the client has a Meta Business Manager account, and that their ad account sits inside it (not a separate personal ad account). You need admin access to that Business Manager to continue.

Create a Meta developer app. This is a one time setup, the same app is reused for every client, you do not create a new one each time. Go to developers.facebook.com, log in, and create a new app. When asked for a use case, pick "Other," not "Business," because "Business" forces you through a verification process you do not need. When asked for an app type, pick "Business." Give the app a name like Scaling Offers Dashboard.

Inside that new app, add the Marketing API product. This is what unlocks ad account access permissions later on.

Create what is called a System User inside the Business Manager. A System User is a non human account that can hold a permanent access token, so the dashboard never breaks just because someone changed their personal Facebook password. Go into Business Settings, then Users, then System Users, and add one with the Admin role.

Now link the System User and the app together, in both directions. This step trips people up the most, so do it carefully. First direction: inside the app's settings, add the System User as a person with access to the app. Second direction: inside the System User's own settings, add the app as an asset it has access to. Both directions are required. If you skip the second direction, Meta will show "No permissions available" when you try to generate a token later.

Assign the client's actual ad account to the System User, from the System User's asset settings, granting it permission to manage campaigns.

Now generate the access token. With the System User selected, click Generate New Token, choose your app, set the expiration to Never, and tick the ads_read permission. Copy the token the moment it is shown to you, because Meta only shows it once. If you lose it you have to generate a new one, which invalidates the old one.

Paste the access token and the ad account ID (it looks like act_ followed by a number) into the client's .env file.

Confirm it works by making a simple test request to Meta's API using the token and the ad account ID. If it returns account information back, it works. If it returns an error, the most likely cause is that the ad account was never actually assigned to the System User.

STEP 10. Understand UTM parameters and set them correctly on every ad and every link

This step explains something used throughout the entire system, so read it carefully even if you already touched UTMs earlier in this guide.

A UTM parameter is a small piece of text added to the end of a web address, after a question mark, that does not change what the page looks like but does get recorded. It exists purely so we can tell, after the fact, exactly which link someone clicked to arrive on our page.

There are five of them we use. utm_source tells us which platform sent the visitor, for example meta, youtube or ig. utm_medium tells us what kind of placement it was, for example paid, video or bio. utm_campaign tells us the name of the specific campaign or piece of content, for example the exact ad campaign name or the exact video title. utm_content is used to tell apart multiple ads or creatives inside the same campaign. utm_term is rarely used by us today, it is left available for future use such as tracking a specific search keyword.

These five values get attached to a link once, at the very start of someone's journey (for example, in a YouTube video description, or on a Meta ad). As that person clicks through the landing page, into the lead form, and eventually into a booked call, those same UTM values are carried forward at every step, so that a closed sale weeks later can still be traced all the way back to the exact ad, video or setter that started it.

On Meta specifically, do not type UTM values in by hand. Instead, in Ads Manager, at the ad level, use the URL Parameters field, and use Meta's own dynamic placeholders inside it, for example ones that automatically insert the real campaign name, the real ad set name and the real ad ID at the moment someone clicks. This means you set it up once per ad and it fills itself in correctly for every single click, instead of you having to manually rename URLs every time a campaign changes.

There is one extra value that matters just as much as the five UTM values above: the campaign ID. This is different from the campaign name. The campaign name is text a human chose, and it can be renamed, or reused across different campaigns, or duplicated by accident. The campaign ID is a number Meta assigns internally the moment a campaign is created, and it never changes and is never reused. Whenever possible, capture this ID as well, not just the campaign name, because it is the only fully reliable way to match ad spend back to the leads it produced when campaign names get messy over time. This ID gets picked up from the ad's URL parameters on the landing page, carried through as a hidden field on the lead form the same way the UTM values are, and stored on the lead's record in the database.

STEP 11. Connect the payment processor (optional, but needed for live payment tracking and the Client CRM)

If the client does not want live payment reconciliation inside the dashboard, you can skip this step entirely. The Deal Form from Step 7 will still work, deals will still be recorded and commissions will still be trackable off the contract value. What you will not get without this step is the actual Payments tab, the live Cash Collected numbers, or automatic flagging of overdue installments.

If you are connecting one, the process is the same no matter which processor it is. Get an API key from the processor's own dashboard, paste it into the client's .env file, and (where the processor supports it) set up a webhook pointing to the dashboard's matching webhook function so payments show up the moment they happen. Most processors also get checked on a backup polling schedule every few minutes, so even if a webhook message is ever missed, the payment still shows up shortly after.

Where to find the API key, per processor:

Stripe: Developers, then API keys, copy the Secret key. Also go to Developers, then Webhooks, add an endpoint pointing to the dashboard's Stripe webhook function, and copy the signing secret it gives you for that endpoint.

Whop: the developer or API settings section of the Whop dashboard. Also set up a webhook pointing to the dashboard's Whop webhook function.

PayItMonthly (a UK "pay monthly" financing option, only relevant if the client offers this): their API access section gives you an access key and secret. PayItMonthly does not have a reliable instant webhook, so this one runs on the backup polling schedule only.

One thing worth knowing about Whop specifically: its webhook messages use a different date and time format to what its own regular API returns. If payment dates ever look wrong coming from Whop, this mismatched format is the first thing to check.

One thing worth knowing about PayItMonthly specifically: when working out how much a closer or setter earns in commission on a PayItMonthly sale, always use the actual net amount PayItMonthly reports as having been paid out, never a percentage you calculate yourself, because their real fee can vary transaction to transaction.

STEP 12. Take every credential you have collected so far and make the live functions aware of them

Everything up to this point has been going into the client's local .env file, on your own computer. That file is only used for local testing. The functions that actually run live, in production, do not read that file, they have their own separate, secure storage for secrets.

For every single key, token and secret you collected in the steps above (Supabase service role key, booking tool token, lead form key and secret, Deal Form secret, End of Day form secret, Meta access token, and whichever payment processor keys and secrets you set up, if any) you must also add it to the live secrets storage for that client's Supabase project. This is a separate step from putting it in the .env file, and it is easy to forget. If a webhook or a sync job is failing in production but works fine locally, this is almost always why, a secret exists locally but was never added to the live project.

STEP 13. Deploy the backend functions

Once every secret from Step 12 is in place, deploy each of the backend functions (the webhooks and the polling jobs) to the live Supabase project. Each one is deployed individually, by name. After deploying, check the function's logs to confirm it started without errors.

STEP 14. Deploy the dashboard website itself

Push the dashboard's code to your own GitHub repository (the one you created in Step 3).

Create a free Vercel account if you do not already have one, and connect that GitHub repository to a new Vercel project. Import the project inside Vercel and point it at the GitHub repository.

Inside Vercel's project settings, add the two values the dashboard's frontend needs to talk to Supabase, the Project URL and the anon public key from Step 2. Never put the service role key here, the website frontend must never have access to that one.

Once deployed, Vercel gives you a live web address. Set up a proper custom domain for the client if you have one ready, otherwise the default Vercel address works fine to start with.

Every time new code is pushed to the main branch from now on, Vercel will automatically rebuild and redeploy the live site.

STEP 15. Backfill historical data, if the client already has a history before today

If this client already had bookings, payments or leads before you set this dashboard up, you do not want the dashboard to start empty. Each of the polling jobs can be run with an instruction to look further back than usual, so that older, pre existing data gets pulled in as well, not just anything that happens from today onward.

STEP 16. Add the rest of the sales team as dashboard users

For every person on the team (closers, setters, managers), create a login for them the same way you created the first admin login in Step 4: a Supabase Authentication user, plus a matching row in the team_members table.

Set their role correctly (admin, manager, closer, phone setter or DM setter), because the role controls which tabs of the dashboard they are allowed to see. Someone in a closer role should not automatically see the same tabs as an admin, for example.

STEP 17. Test the whole thing end to end before calling it done

Do not skip this step. Walk through the entire journey yourself, exactly as a real lead would, and confirm each piece lands correctly in the dashboard.

Click a link with UTM parameters on it, exactly like a real ad would use. Fill in the lead form. Book a real test call. Confirm the lead and the booking both appear in the dashboard with the correct source attached. Submit a test Deal Form. Confirm the deal appears in the Commissions and Client CRM tabs. If a payment processor is connected, run a small real or test payment through and confirm it appears correctly.

Once you are confident it all works, go back into the database and either delete these test records, or mark the email address you used as an excluded test address, so your own testing does not quietly inflate the client's real numbers going forward.

STEP 18. Final checklist before going live

Confirm every tab of the dashboard loads without errors, logged in as an admin.

Confirm the sales team can log in and see the correct tabs for their role, and nothing more.

Confirm every webhook and polling job has run at least once successfully, with no errors in its logs.

Confirm the custom domain (if used) is working and shows a secure connection.

Hand off login details to the client and the sales team, and you are live.
