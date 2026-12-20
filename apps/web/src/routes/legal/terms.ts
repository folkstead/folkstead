import { legalDetails } from "@folkstead/contracts/legal";

const { operatorLegalName, governingLaw } = legalDetails;

export default `Folkstead is a hosted service for independent communities.
${operatorLegalName === null ? "" : `${operatorLegalName} operates Folkstead. `}In these terms, “we” means the operator of Folkstead.

## Your Account and Communities

You must be at least 18 to use Folkstead. When you create an account, you
confirm that you are 18 or older.

You use one Folkstead account to sign in. Each community requires its own
invitation and gives you a separate membership and profile. Your display name,
role, and settings can differ in each community. Folkstead keeps the links
between your community identities private from other members and community
administrators.

Community owners set their community’s guidelines, choose its features, and can
appoint administrators or transfer ownership. Owners and the administrators
they authorize can manage invitations and member access, review reports, and
moderate content in that community. Follow each community’s guidelines when you
join and while you participate.

Keep your sign-in methods secure. Use only accounts and communities you have
permission to access. If you think someone has accessed your account, contact
privacy@folkstead.app.

## How to Use Folkstead

- Treat other members with respect. Harassment, threats, discrimination, spam,
  impersonation, and unlawful content are prohibited.
- Share only what you have permission to share. Ask before passing along someone
  else’s messages, screenshots, contact details, or membership in a community.
- Respect access restrictions and the security of the service. Do not interfere
  with its operation.

You keep your rights to what you share. You give us permission to store, process,
and display it as needed to operate Folkstead, subject to your sharing settings
and the retention described in the [Privacy Policy](#privacy-policy). Other
members may make copies of information they can see.

## Reports and Restrictions

Use the report option on a message or photo to raise a concern. Authorized
community reviewers can review the report and remove content or restrict access
when appropriate. A report about a community’s only owner goes to Folkstead
staff. Staff can review that report and apply a suspension when warranted.

A community suspension or membership removal affects access to that community.
A platform suspension blocks your Folkstead sign-in and access to all
communities. Suspension leaves your data in place.

## Accepting These Terms and Updates

When you create an account, you accept the current version of these Terms and
the Privacy Policy. We record the version and when you accepted it. When the
version changes, we show you the updated documents and a summary of the changes
after you sign in. You need to accept them before continuing. If you decline,
we sign you out. You can accept later or delete your account.

If your account was brought over from another service, you must accept before
seeing your imported data. Declining at your first sign-in deletes the migrated
account. If you never claim it, it stays locked for 90 days and is then deleted.
Shared posts remain without your name, and direct messages you sent remain
available to the other person.

## Leaving or Deleting Your Account

Leaving a community ends your access to that community immediately. Your
profile and profile links are removed, and existing posts keep the display name
you used there. Your other memberships continue.

Deleting your Folkstead account ends access everywhere. Shared conversations
remain readable with your posts attributed to “Deleted member,” and the other
person keeps their copy of a direct conversation. If you are a community’s only
owner, transfer ownership or close the community before leaving or deleting your
account. See [How to Delete Your Account](#how-to-delete-your-account).

## Availability and Liability

To the extent allowed by law, Folkstead is provided as is and as available,
without warranties. We do not guarantee uninterrupted service, error-free
operation, or the conduct of other members. To the extent allowed by law, we
are not liable for indirect or consequential losses arising from use of the
service. Any rights and liabilities that the law protects still apply.

${governingLaw === null ? "" : `These terms are governed by ${governingLaw}, subject to any mandatory protections
that apply to you. `}Send questions about these terms to privacy@folkstead.app.`;
