import { useState } from "react";
import { apiAction, flushSession, forgetAccount, jsonPost, useAction } from "#platform/web";
import { Link, getRouteApi } from "@tanstack/react-router";
import Markdown from "react-markdown";
import { legalDetails, legalPages, reviewTermsPath } from "@folkstead/contracts/legal";
import { Button, InlineError, PageHeader } from "@folkstead/ui/controls";
import terms from "@folkstead/contracts/terms";
import privacy from "@folkstead/contracts/privacy";
import deletion from "./deletion";

const content = { terms, privacy, deletion };

function LegalPage({ document }: { document: keyof typeof legalPages }) {
  const { title } = legalPages[document];
  return <div className="legal-page">
    <PageHeader title={title} plain />
    <DocumentBody text={content[document]} />
  </div>;
}

function DocumentBody({ text }: { text: string }) {
  const body = text
    .replaceAll("[Operator legal name]", () => legalDetails.operatorLegalName)
    .replaceAll("[Governing law]", () => legalDetails.governingLaw)
    .replaceAll("[Effective date]", () => legalDetails.effectiveDate)
    .replaceAll("privacy@folkstead.app", () => `[${legalDetails.privacyEmail}](mailto:${legalDetails.privacyEmail})`);

  return <article className="legal-document">
    <Markdown components={{ a: ({ href, children }) => {
      if (href === "#privacy-policy") return <Link to={legalPages.privacy.path}>{children}</Link>;
      if (href === "#how-to-delete-your-account") return <Link to={legalPages.deletion.path}>{children}</Link>;
      return <a href={href}>{children}</a>;
    } }}>{body}</Markdown>
  </article>;
}

export function TermsPage() { return <LegalPage document="terms" />; }
export function PrivacyPage() { return <LegalPage document="privacy" />; }
export function DeletionPage() { return <LegalPage document="deletion" />; }

const reviewRoute = getRouteApi(reviewTermsPath);

export function ReviewTerms() {
  const review = reviewRoute.useLoaderData();
  const { next } = reviewRoute.useSearch();
  const { run, pending, status } = useAction();
  const [declining, setDeclining] = useState(false);

  function decide(decline: boolean) {
    setDeclining(decline);
    void run(async () => {
      if (decline) {
        await apiAction("/api/terms/decline", jsonPost({ deleteAccount: review.deletesOnDecline }));
        forgetAccount();
        await flushSession();
        location.replace("/sign-in");
      } else {
        await apiAction("/api/terms/accept", jsonPost({ version: review.version }));
        location.replace(next ?? "/");
      }
    }, "We couldn’t save your choice. Reload the page and try again.");
  }

  return <div className="legal-page">
    <PageHeader plain title="Review the Terms">{review.summary}</PageHeader>
    <div className="panel form-stack" aria-busy={pending}>
      <details><summary>Terms of Service</summary><DocumentBody text={review.terms} /></details>
      <details><summary>Privacy Policy</summary><DocumentBody text={review.privacy} /></details>
      <p>To continue, accept the Terms of Service and Privacy Policy.</p>
      {review.deletesOnDecline
        ? <p>Declining permanently deletes your imported account. You can’t undo this.</p>
        : <p>Declining signs you out. You can sign in later to accept or <Link to={legalPages.deletion.path}>delete your account</Link>.</p>}
      <InlineError>{status.message}</InlineError>
      <Button type="button" disabled={pending} pending={pending && !declining} onClick={() => decide(false)}>Accept and continue</Button>
      <Button type="button" variant="secondary" disabled={pending} pending={pending && declining} onClick={() => decide(true)}>
        {review.deletesOnDecline ? "Decline and delete my account" : "Decline and sign out"}
      </Button>
    </div>
  </div>;
}
