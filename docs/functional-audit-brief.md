# PlayTurf — Complete Functional Audit, Root Cause Analysis & Controlled Bug Fixing

## 1. Objective

Act as a senior full-stack engineer, QA automation engineer, security engineer and production reliability engineer.

**Target website:** https://playturf.in

**Mandatory testing tool:** Chrome DevTools MCP

**Official repository:** https://github.com/ChromeDevTools/chrome-devtools-mcp

Perform a comprehensive, evidence-based audit of the existing PlayTurf application.

Identify:

- Which features are working correctly.
- Which features are not working.
- Which features are partially working.
- Which features are visible but non-functional.
- Which features are implemented but not visible.
- Why certain pages, buttons or components are not rendering.
- Why certain APIs or database operations are failing.
- Whether any features are incomplete, disconnected or using mock data.
- Whether existing code is causing conflicts, unnecessary complexity or performance issues.

Do not assume that a feature works simply because its UI is visible.

## 2. Mandatory development rules

- Do not migrate the existing technology stack.
- Do not redesign the application.
- Do not introduce unnecessary code or dependencies.
- Do not create duplicate components, APIs, hooks or utilities.
- Do not replace existing working implementations.
- Do not perform bulk code modifications.
- Do not remove existing functionality.
- Do not use hardcoded responses or mock data to hide errors.
- Do not suppress console errors instead of resolving their root causes.
- Do not disable security policies to make functionality work.
- Do not modify production database records.
- Do not expose environment variables, tokens or API secrets.
- Reuse the existing architecture, components and design tokens.
- Make the smallest safe change necessary.
- Fix one issue at a time.
- Obtain my approval before implementing each fix.

## 3. Phase 1 — Application discovery

Before modifying any code:

1. Inspect the complete repository structure.
2. Identify the existing frontend, backend and infrastructure architecture.
3. Identify all registered routes and pages.
4. Identify all implemented features.
5. Identify existing APIs and database integrations.
6. Identify authentication and authorization flows.
7. Identify environment variable dependencies without exposing their values.
8. Identify third-party service integrations.
9. Identify unfinished implementations, TODOs and disconnected components.
10. Create a complete feature inventory.

Compare the source code inventory against the actual features available on the deployed website.

Do not assume that every feature listed below already exists. Mark missing or unimplemented features separately from broken features.

## 4. Phase 2 — Live browser inspection

Use Chrome DevTools MCP to open https://playturf.in in an isolated browser.

For every discovered page:

- Inspect the rendered DOM.
- Capture page screenshots.
- Inspect browser console messages.
- Inspect network requests and responses.
- Identify failed JavaScript and CSS resources.
- Identify failed API requests.
- Identify CORS and CSP errors.
- Identify HTTP 400, 401, 403, 404, 429 and 500 errors.
- Identify JavaScript runtime exceptions.
- Identify rendering and hydration errors.
- Identify infinite loading states.
- Identify broken images, icons and links.
- Identify incorrect redirects.
- Identify buttons without working event handlers.
- Identify forms that do not submit correctly.
- Identify features that silently fail.

Capture actual evidence for every confirmed issue.

## 5. Phase 3 — Complete feature testing

### A. Homepage

Test:

- Header and navigation.
- Logo and homepage redirection.
- Location detection and selection.
- Search functionality.
- Hero banners and carousel.
- Sports categories.
- Featured turfs.
- Nearby turfs.
- Recommended turfs.
- Offers and advertisements.
- Footer links.
- Loading, empty and error states.

### B. Turf discovery and listing

Test:

- Turf search.
- Location-based results.
- Filters and sorting.
- Price filters.
- Sports filters.
- Distance calculations.
- Turf cards.
- Listing detail pages.
- Images and galleries.
- Amenities.
- Reviews and ratings.
- Map integration.
- Similar turfs nearby.
- Pagination or infinite scrolling.
- Invalid listing URLs.
- Missing or incomplete listing data.

### C. Authentication

Test:

- User registration.
- Email login.
- Google login.
- Phone OTP, if implemented.
- Email verification.
- Password reset.
- Logout.
- Session persistence.
- Expired sessions.
- Authentication redirects.
- Protected routes.
- Duplicate registration.
- Invalid credentials.
- User profile updates.

Use dedicated test accounts. If credentials are unavailable, mark the relevant tests as blocked.

### D. Turf booking

Test the complete booking journey:

- Turf selection.
- Date selection.
- Slot availability.
- Time slot selection.
- Multiple-slot booking.
- Past-date restrictions.
- Already-booked slot restrictions.
- Price calculation.
- Platform fee calculation.
- Payment gateway fee calculation.
- Discounts and coupons.
- Booking summary.
- Checkout.
- Booking confirmation.
- Booking history.
- Booking cancellation.
- Refund status.
- Invoice and receipt generation.

Check whether the UI, backend and database maintain consistent booking information.

Use a staging environment to test booking creation, cancellation and simultaneous booking attempts.

### E. Payment system

Use test mode only.

Validate:

- Payment order creation.
- Payment amount accuracy.
- Successful payment handling.
- Failed payment handling.
- Cancelled payment handling.
- Duplicate payment prevention.
- Payment signature verification.
- Webhook processing.
- Idempotency.
- Owner settlement calculation.
- Platform commission.
- Refund processing.
- Payment and booking status synchronization.

Never initiate real payments, refunds or settlements.

### F. Open Game and community features

Test:

- Host Open Game.
- Game creation wizard.
- Date and time validation.
- Player limits.
- Game fees.
- Join Game functionality.
- Leave Game functionality.
- Game cancellation.
- Future game visibility.
- Player availability.
- Toss functionality.
- Notifications.
- Empty and error states.

### G. User profile

Test:

- Profile information.
- Avatar selection.
- Avatar persistence after refresh.
- Account settings.
- Theme selection.
- Saved turfs.
- Booking history.
- Notifications.
- Profile changes across sessions.

### H. Turf owner dashboard

Test:

- Owner authentication.
- Owner dashboard.
- Turf creation and editing.
- Image uploads.
- Sports and amenities management.
- Slot management.
- Pricing management.
- Booking management.
- Availability calendar.
- Revenue reports.
- Settlement information.
- Owner-specific data access.

Verify that one owner cannot access another owner's private information using authorized test accounts.

### I. Admin panel

Test:

- Normal user login flow.
- Admin access verification.
- Server-side authorization.
- Admin dashboard rendering.
- User management.
- Turf management.
- Booking management.
- Banner management.
- Category management.
- Offers management.
- Payment management.
- Reports and analytics.
- Role-based permissions.

Verify that unauthorized users cannot access protected admin APIs or pages.

Do not rely solely on frontend email checks for admin authorization.

### J. Email and notifications

Test existing integrations for:

- Welcome emails.
- Email verification.
- OTP emails.
- Booking confirmation.
- Payment confirmation.
- Cancellation emails.
- Invoice emails.
- Owner notifications.
- WhatsApp and SMS notifications, if implemented.

Use test recipients only. Do not send notifications to real customers.

## 6. Phase 4 — Infrastructure and integration audit

Inspect the existing configuration of each service independently.

### Cloudflare

- DNS configuration.
- SSL and HTTPS.
- Redirect rules.
- Caching behavior.
- Stale content.
- Security headers.
- Blocked legitimate requests.
- Domain configuration.
- Static asset delivery.

### Vercel or existing hosting provider

- Deployment configuration.
- Build output.
- Environment variables.
- SPA routing.
- API routes.
- Server-side functions.
- Production versus preview configuration.
- Missing static assets.
- Deployment inconsistencies.

### Supabase

- Database connectivity.
- Authentication.
- Session management.
- Row Level Security.
- Database queries.
- Missing tables or columns.
- Incorrect relationships.
- Storage permissions.
- Realtime subscriptions.
- Failed database operations.
- Booking transaction consistency.

### Resend

- Email API integration.
- Sender domain configuration.
- Email template rendering.
- Failed email requests.
- Delivery status handling.

### Redis / Upstash / QStash

If implemented, inspect:

- Cache connectivity.
- Cache invalidation.
- Rate limiting.
- Background jobs.
- Retry mechanisms.
- Duplicate job prevention.
- Failure handling.

Do not add any service that is not already required by the application.

## 7. Phase 5 — Responsive design testing

Use Chrome DevTools MCP to test the application at:

- 320 × 568 — Small mobile.
- 375 × 667 — Mobile.
- 390 × 844 — Modern mobile.
- 768 × 1024 — Tablet.
- 1024 × 768 — Small laptop.
- 1366 × 768 — Laptop.
- 1920 × 1080 — Desktop.

Test all existing themes.

Identify:

- Horizontal scrolling.
- Overlapping components.
- Cut-off text.
- Broken layouts.
- Incorrect spacing.
- Unusable buttons.
- Broken modals.
- Navigation issues.
- Incorrect image scaling.
- Mobile keyboard issues.
- Theme inconsistencies.

Do not redesign the UI. Fix only confirmed rendering or usability issues.

## 8. Phase 6 — Performance audit

Use Chrome DevTools performance traces to identify:

- Slow page loading.
- Largest Contentful Paint.
- Cumulative Layout Shift.
- Interaction responsiveness.
- Long-running JavaScript tasks.
- Unnecessary API calls.
- Duplicate network requests.
- Excessive component re-rendering.
- Large JavaScript bundles.
- Unoptimized images.
- Memory leaks.
- Unnecessary third-party scripts.
- Inefficient caching.
- Slow database responses.

Target Core Web Vitals:

- LCP: 2.5 seconds or less.
- CLS: 0.1 or less.
- INP: 200 milliseconds or less.

Distinguish laboratory measurements from real-user field measurements. Do not fabricate performance scores.

## 9. Phase 7 — SEO and discoverability

Validate:

- Page titles.
- Meta descriptions.
- Canonical URLs.
- robots.txt.
- sitemap.xml.
- Open Graph metadata.
- og:image.
- Structured data.
- Turf listing indexability.
- Location-based landing pages.
- Internal linking.
- Broken links.
- Duplicate content.
- Incorrect domain references.
- Preview deployment URLs appearing in production metadata.
- HTTP status codes.
- Rendered content visibility to crawlers.

Verify that private account, booking and admin pages are not unintentionally exposed.

## 10. Phase 8 — Code quality and security review

Inspect the existing code for:

- Duplicate components.
- Duplicate functions.
- Dead code.
- Unused imports.
- Circular dependencies.
- Incorrect TypeScript types.
- Missing error handling.
- Race conditions.
- Unhandled promises.
- Incorrect state management.
- Hardcoded credentials.
- Exposed private API keys.
- Insecure authorization.
- Unsafe database queries.
- Missing input validation.
- Booking concurrency issues.
- Payment inconsistencies.
- Unnecessary dependencies.

Do not delete code simply because it appears unused. Verify all references and runtime dependencies first.

Perform non-destructive checks on production. Perform invasive security and concurrency tests only in an authorized staging environment.

## 11. Mandatory bug reporting format

For every issue, provide:

| Field | Details |
|---|---|
| Bug ID | Unique identifier |
| Module | Affected feature |
| Page URL | Exact affected URL |
| Environment | Production, staging or local |
| Severity | Critical, High, Medium or Low |
| Status | Confirmed, Suspected, Blocked or Not Implemented |
| Expected behavior | What should happen |
| Actual behavior | What currently happens |
| Reproduction steps | Exact steps to reproduce |
| Console evidence | Relevant error messages |
| Network evidence | Failed request and response |
| Screenshot | Evidence reference |
| Root cause | Confirmed technical explanation or clearly labelled hypothesis |
| Source file | Exact affected file and line number, if available |
| Proposed fix | Minimum necessary change |
| Regression risk | Existing functionality that could be affected |
| Verification | Required tests after fixing |

Redact credentials, tokens and customer information from all evidence.

## 12. Phase 9 — Controlled bug fixing

Follow this workflow for every individual issue:

1. Reproduce the issue.
2. Capture browser evidence.
3. Identify the root cause.
4. Inspect the affected source code.
5. Identify related dependencies.
6. Propose the smallest safe fix.
7. Request my approval.
8. Create a Git checkpoint.
9. Implement only the approved fix.
10. Run existing build, lint, type and automated tests.
11. Reopen the application using Chrome DevTools MCP.
12. Repeat the original reproduction steps.
13. Test related existing functionality.
14. Compare before-and-after results.
15. Confirm whether the fix is successful.
16. Document the changed files.
17. Stop and request approval before moving to the next issue.

If the fix introduces another issue, revert the isolated change and investigate again.

Do not automatically deploy changes to production.

## 13. Final audit dashboard

Provide a complete summary containing:

- Total discovered features.
- Total tested features.
- Fully working features.
- Partially working features.
- Broken features.
- Missing or unimplemented features.
- Features blocked from testing.
- Critical bugs.
- High-priority bugs.
- Medium-priority bugs.
- Low-priority bugs.
- Confirmed root causes.
- Fixed and verified issues.
- Pending issues.
- Regression test results.
- Performance findings.
- Security findings.
- Production readiness assessment.

Calculate the functional pass rate using actually executed tests. Report blocked and untested features separately.

## 14. Execution priority

Proceed in this order:

1. Domain, Cloudflare and hosting.
2. Application loading and routing.
3. Supabase connectivity.
4. Authentication and authorization.
5. Turf discovery and listing.
6. Booking system.
7. Payment system.
8. Owner dashboard.
9. Admin panel.
10. Open Game and community features.
11. Email and notifications.
12. Responsive design.
13. Performance.
14. SEO.
15. Code quality.

## 15. Start now

First, verify that Chrome DevTools MCP is connected and operational.

Open https://playturf.in and record the initial browser state.

Begin with Phase 1: application discovery, followed by non-destructive Cloudflare, hosting and application-loading checks.

Produce the initial feature inventory and evidence-based bug report.

Do not modify any code until I review and approve the first proposed fix.

Never claim that a feature is working unless it has been tested successfully.

Never claim that the entire application is bug-free.