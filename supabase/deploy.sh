#!/usr/bin/env bash
set -euo pipefail

# AI Operator 2.0 — Supabase Database & Edge Functions Deployment Script
PROJECT_ID="dnhtvbhnqcyuvtmzqbih"

npx supabase link --project-ref "$PROJECT_ID"
npx supabase db push

# Deploy all AI Operator 2.0 Edge Functions
npx supabase functions deploy ai-orchestrator --no-verify-jwt
npx supabase functions deploy telegram-webhook --no-verify-jwt
npx supabase functions deploy website-widget --no-verify-jwt
npx supabase functions deploy knowledge-ingest
npx supabase functions deploy billing-webhook --no-verify-jwt
npx supabase functions deploy automation-runner --no-verify-jwt

echo "Done! Set your Edge Function secrets via: npx supabase secrets set GEMINI_API_KEY=... TELEGRAM_GLOBAL_BOT_TOKEN=..."
