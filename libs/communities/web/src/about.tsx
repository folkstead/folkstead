import { Link, createRoute, notFound } from "@tanstack/react-router";
import type { Community } from "@folkstead/contracts/community";
import { communityPageIdSchema, communityPageListSchema, communityPageSchema } from "@folkstead/contracts/community-pages";
import { BackLink, ChevronIcon, PageHeader } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { accessDenied, api, communityPath } from "#platform/web";
import type { CommunityParent, OwnRouter } from "#platform/web";

export function CommunityBasics({ community }: { community: Community }) {
  return <>
    <section>
      <PanelHeading icon="compass"><h2>Our Purpose</h2></PanelHeading>
      <p className="reading-text">{community.purpose}</p>
    </section>
    <section>
      <PanelHeading icon="scroll"><h2>Our Guidelines</h2></PanelHeading>
      <p className="reading-text">{community.guidelines}</p>
    </section>
  </>;
}

function pageAccessError(error: unknown): never {
  if (accessDenied(error)) notFound({ throw: true });
  throw error;
}

export function communityAboutRoutes(community: CommunityParent) {
  const about = createRoute({
    getParentRoute: () => community,
    path: "/about",
    loader: ({ context, abortController }) => api(communityPath(context.community.id) + "/pages", communityPageListSchema, {
      signal: abortController.signal, cache: "no-store",
    }).catch(pageAccessError),
    component: function About() {
      const { community: current } = about.useRouteContext<OwnRouter<typeof about>>();
      const { pages } = about.useLoaderData<OwnRouter<typeof about>>();
      return <>
        <BackLink><Link to="/c/$slug/home" params={{ slug: current.slug }}>Back to Home</Link></BackLink>
        <PageHeader eyebrow={current.name} title="About" ancestors={[
          { label: "Home", link: <Link to="/c/$slug/home" params={{ slug: current.slug }} /> },
        ]} />
        <div className="layout">
          <div className="panel stack panel-groups"><CommunityBasics community={current} /></div>
          <section className="panel">
            <PanelHeading icon="list"><h2>Community Pages</h2></PanelHeading>
            {pages.length === 0 ? <p className="hint">No community pages yet.</p> : <>
              <p className="hint">Only members of {current.name} can read these pages.</p>
              <div className="settings-list">
                <ul className="item-rows" aria-label="Community pages">
                  {pages.map(({ id, title }) => <li key={id}>
                    <Link to="/c/$slug/about/$pageId" params={{ slug: current.slug, pageId: id }}>
                      <span className="item-title">{title}</span><ChevronIcon />
                    </Link>
                  </li>)}
                </ul>
              </div>
            </>}
          </section>
        </div>
      </>;
    },
  });

  const detail = createRoute({
    getParentRoute: () => community,
    path: "/about/$pageId",
    beforeLoad: ({ params }) => {
      if (!communityPageIdSchema.safeParse(params.pageId).success) notFound({ throw: true });
    },
    loader: ({ context, params, abortController }) => api(
      communityPath(context.community.id) + "/pages/" + params.pageId, communityPageSchema,
      { signal: abortController.signal, cache: "no-store" },
    ).catch(pageAccessError),
    component: function AboutPage() {
      const { community: current } = detail.useRouteContext<OwnRouter<typeof detail>>();
      const { title, body } = detail.useLoaderData<OwnRouter<typeof detail>>();
      return <>
        <BackLink><Link to="/c/$slug/about" params={{ slug: current.slug }} activeOptions={{ exact: true }}>Back to About</Link></BackLink>
        <PageHeader eyebrow={current.name} title={title} ancestors={[
          { label: "About", link: <Link to="/c/$slug/about" params={{ slug: current.slug }} /> },
        ]} />
        <article className="panel max-w-2xl"><p className="reading-text">{body}</p></article>
      </>;
    },
  });

  return [about, detail] as const;
}
