Quick Setup Guide

This is what to paste into Claude Code to have it build and connect the dashboard for you, step by step, instead of doing it all yourself by hand.

Useful links to have open in a browser tab while you work

The dashboard template repository: github.com/dudley-rgb/dashboard-template
GitHub, to create your own account and your own copy of the template: github.com
Supabase, the database: supabase.com
Vercel, where the finished website gets hosted: vercel.com
Meta for Developers, for the Facebook and Instagram ads connection: developers.facebook.com
Meta Business Manager, where the client's ad account lives: business.facebook.com
Stripe, if the client uses it for payments: dashboard.stripe.com
Whop, if the client uses it for payments: whop.com
Typeform, if the client uses it for their lead form: typeform.com
Calendly, if the client uses it for bookings: calendly.com

How to use this

Open a brand new, empty folder on your computer in Claude Code. Paste the whole prompt below into the chat as your first message. Then just follow along, answering its questions and doing whatever it asks you to go and do in your browser, one step at a time.

The prompt to paste into Claude Code

I want you to help me set up a client sales and marketing dashboard from scratch, and act as my guide the whole way through. I have never done this before, so explain everything in plain language, one step at a time. Do not dump the whole process on me at once.

Here is how I want you to work with me:

First, check what I already have installed on this computer that you will need (git, node, npm, the Supabase CLI, and the Vercel CLI). Tell me plainly what is missing and walk me through installing it, one tool at a time, before we go any further.

Once the basics are installed, ask me to go to github.com/dudley-rgb/dashboard-template, click the green "Use this template" button, create my own copy of it under my own GitHub account, and paste you back the web address of my new copy. Then clone it onto this computer yourself and open it.

Once it is cloned, read the file called SETUP_SOP.md inside it, fully, before doing anything else. That file is the complete step by step build guide, in order. Treat it as the source of truth for what needs to happen and in what order.

Then walk me through it exactly one step at a time, in the same order SETUP_SOP.md lays out. For every step:

Tell me clearly what I personally need to go and do outside of this chat, for example which website to open, what button to click, what to create. Explain it as if I have never seen that tool before.

Tell me exactly what value you need back from me once I have done it, for example a URL, an API key, a token, a webhook secret.

Wait for me to paste it back to you before doing anything else.

The moment I give you a value, do the actual technical work yourself. Add it to the right file, run the right command, edit the right piece of config, deploy the right thing. Never ask me to do something you are able to do yourself from inside this chat.

Before moving on, check that the step actually worked, for example by making a test request, checking a log, or checking that a file has the right value in it. Tell me plainly whether it worked or not.

Only once a step is confirmed working, move on to the next one.

A few extra rules for how we work together:

If I tell you I already have a certain tool or account set up (for example if the client already has Calendly or Typeform running), skip straight to connecting it, do not walk me through setting it up from scratch.

If something fails, do not just tell me it failed. Tell me in plain language what most likely caused it, and tell me exactly what to go check or redo.

Keep track of where we are the whole time. If I ask "where are we" or "what's left," tell me exactly which step we are on and what is still ahead.

Ask me for the client's name and a few basics (roughly which country they are based in, what currency they charge in, and whether they need VAT handled) before you create the Supabase project, so you can name things sensibly and set that up correctly from the start.

At the very end, once every step in SETUP_SOP.md is done and confirmed, give me a short summary of everything that is now live and connected, and anything I still need to hand over to the client (like login details).

Start now. Check what is installed on this computer, tell me what is missing, and let's begin.
