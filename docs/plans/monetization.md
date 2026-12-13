# Monetization

**Status:** proposed

The pilot and test price were approved on Dec 11, 2026. Billing and later
revenue options remain proposed.

[Planning index](../plans.md) · [Product scope](product-scope.md) ·
[Accounts and owner access](accounts-and-owner-access.md)

## First offer

Test a hosted subscription at **US$19 per community per month**, paid by the
organizer. Invited members participate free. Start with established clubs that
meet at least twice a month and already have a roster. Test whether organizers
will pay to manage RSVPs, changes, and conversations in one place.

## Pilot and decision

1. Recruit 5–10 organizers for a 30-day pilot. Disclose the proposed price up
   front, help each organizer invite members, and ask them to run two real
   Meetups. The first pilot uses the existing product.
2. Track which clubs run a second Meetup, what work organizers still do outside
   Folkstead, and how much support they need. Ask what would prevent them from
   continuing, including missing recurring events, reminders, or waitlists.
   Also run the [Discussions check](discussions.md#pilot-and-follow-up-slices)
   with these clubs.
3. Offer a paid month at the stated price using manual invoices and track
   renewals. Use three paying clubs that renew once as a provisional signal to
   scope self-serve billing. Review support and hosting
   costs at that price before proceeding. If clubs use Folkstead repeatedly but
   decline to pay, test the offer or price. If clubs stop scheduling Meetups,
   investigate that before changing pricing.

## Proposed billing after the pilot

- **Subscription.** Start with one monthly subscription per community. Give the
  owner a Billing page showing the plan, next charge, and subscription status.
  Use [Stripe Checkout](https://docs.stripe.com/payments/checkout) for signup and
  the [Stripe customer portal](https://docs.stripe.com/customer-management) for
  payment methods, invoices, and cancellation. Keep card details with Stripe.
  Update community subscription status from verified
  [Stripe events](https://docs.stripe.com/billing/subscriptions/webhooks).
- **Failed payment and cancellation.** Notify the payer privately and keep the
  community active during a short grace period for failed payments. Honor the
  paid term when a payer cancels. After either period ends, give existing members
  a clearly communicated read-only window and let the owner export the data they
  are authorized to access. Set the grace period, export scope, and retention
  window before taking self-serve payments. Keep privacy and basic moderation
  available on every plan.
- **Payer handoff.** Treat ownership transfer and billing handoff as separate
  actions. The incoming payer accepts the price and adds their own payment method.
  The outgoing payer keeps access to their past receipts and loses the ability
  to manage future charges. Preserve community history and member access through
  the handoff.

## Later revenue options

- **Chapter billing.** Offer one invoice for multiple communities when an
  organization wants to pay on behalf of its chapters. Preserve independent
  memberships and profiles.
- **Dues and tickets.** Test optional collection if pilot clubs already collect
  money elsewhere. Members pay the club through a separate payment flow. Validate
  demand and define fees, payouts, refunds, and dispute handling before building
  it. Evaluate [Stripe Connect](https://docs.stripe.com/connect) at that point.
- **Organizer-approved sponsorships.** Launch ad-free. If organizers ask for help
  funding their clubs, test a clearly labeled placement on an eligible Meetup
  page, approved by the organizer. A local business could help cover the club's
  subscription, with Folkstead earning a fee for arranging the sponsorship. Keep
  sponsorships out of chat, profiles, and sensitive communities. Keep memberships,
  attendance, and profile information out of ad targeting.
