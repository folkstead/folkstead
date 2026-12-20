import { Link } from "@tanstack/react-router";
import Markdown from "react-markdown";
import { legalDetails, legalPages } from "@folkstead/contracts/legal";
import { Notice, PageHeader } from "@folkstead/ui/controls";
import terms from "./terms";
import privacy from "./privacy";
import deletion from "./deletion";

const content = { terms, privacy, deletion };
const { operatorLegalName, governingLaw, effectiveDate, privacyEmail } = legalDetails;
const isDraft = operatorLegalName === null || governingLaw === null || effectiveDate === null;

function LegalPage({ document }: { document: keyof typeof legalPages }) {
  const { title } = legalPages[document];
  const body = content[document]
    .replaceAll("privacy@folkstead.app", () => `[${privacyEmail}](mailto:${privacyEmail})`);

  return <div className="legal-page">
    <PageHeader title={title} plain />
    <article className="legal-document">
      {isDraft && <Notice label="Draft"><p>This is a draft for an early development preview.</p></Notice>}
      {document !== "deletion" && effectiveDate !== null && <p>Effective {effectiveDate}</p>}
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
