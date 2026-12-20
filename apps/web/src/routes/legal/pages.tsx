import { Link } from "@tanstack/react-router";
import Markdown from "react-markdown";
import { legalDetails, legalPages } from "@folkstead/contracts/legal";
import { PageHeader } from "@folkstead/ui/controls";
import terms from "./terms";
import privacy from "./privacy";
import deletion from "./deletion";

const content = { terms, privacy, deletion };

function LegalPage({ document }: { document: keyof typeof legalPages }) {
  const { title } = legalPages[document];
  const body = content[document]
    .replaceAll("[Operator legal name]", () => legalDetails.operatorLegalName)
    .replaceAll("[Governing law]", () => legalDetails.governingLaw)
    .replaceAll("[Effective date]", () => legalDetails.effectiveDate)
    .replaceAll("privacy@folkstead.app", () => `[${legalDetails.privacyEmail}](mailto:${legalDetails.privacyEmail})`);

  return <div className="legal-page">
    <PageHeader title={title} plain />
    <article className="legal-document">
      <Markdown components={{ a: ({ href, children }) => {
        if (href === "#privacy-policy") return <Link to={legalPages.privacy.path}>{children}</Link>;
        if (href === "#how-to-delete-your-account") return <Link to={legalPages.deletion.path}>{children}</Link>;
        return <a href={href}>{children}</a>;
      } }}>{body}</Markdown>
    </article>
  </div>;
}

export function TermsPage() { return <LegalPage document="terms" />; }
export function PrivacyPage() { return <LegalPage document="privacy" />; }
export function DeletionPage() { return <LegalPage document="deletion" />; }
