---
id: req-calcom-001
title: User signup flow
priority: P0
tags: [auth, signup, onboarding]
expects:
  routes:
    - { method: POST, path: /api/auth/signup }
  handlers:
    - apps/web/app/api/auth/signup/route.ts:POST
  db_models:
    - User
    - UserPassword
    - Membership
---

# User signup flow

Reverse-engineered from Cal.com's existing signup feature for codeForesight
external validation. Expected to map to:

- Email + password signup endpoint at `/api/auth/signup`
- Database tables for User and UserPassword (separate by Cal.com's design)
- Membership row for team assignment (if invited)

## Acceptance criteria

- [x] POST /api/auth/signup creates a new user
- [x] Password is stored in a separate `UserPassword` table (not on User)
- [x] User can be auto-added to a team via invitation token
- [x] Returns 200 on success, 4xx on validation failure
