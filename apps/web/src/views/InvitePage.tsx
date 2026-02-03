import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { apiFetch, apiPost } from '../lib/api';
import { evaluate } from '@mdx-js/mdx';
import * as runtime from 'react/jsx-runtime';
import * as provider from '@mdx-js/react';
import remarkGfm from 'remark-gfm';

const API_URL = import.meta.env.VITE_API_URL ?? '';
const loginUrl = (returnTo: string) => `${API_URL}/auth/login?returnTo=${encodeURIComponent(returnTo)}`;

const allowedFonts = new Set(['Fraunces', 'Space Grotesk', 'serif', 'sans-serif', 'monospace']);

const isSafeUrl = (value?: string) => {
  if (!value) return false;
  if (value.startsWith('/')) return true;
  try {
    const parsed = new URL(value, window.location.origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const SafeLink = ({ href, children, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => {
  if (!href || !isSafeUrl(href)) {
    return <span>{children}</span>;
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" {...rest}>
      {children}
    </a>
  );
};

const SafeImage = ({ src, alt, ...rest }: React.ImgHTMLAttributes<HTMLImageElement>) => {
  if (!src || !isSafeUrl(src)) {
    return null;
  }
  return <img src={src} alt={alt ?? ''} loading="lazy" {...rest} />;
};

type FlowStep = {
  id: number;
  title: string;
  content: string;
};

type WidgetContext = {
  serverUrl?: string;
  inviteCode?: string;
  username?: string;
};

const processWidgets = (source: string, context: WidgetContext): string => {
  let result = source;
  
  if (context.serverUrl) {
    result = result.replace(/\[@server_url\]/g, context.serverUrl);
  } else {
    result = result.replace(/\[@server_url\]/g, '');
  }
  
  if (context.inviteCode) {
    result = result.replace(/`@invite_code`/g, context.inviteCode);
  } else {
    result = result.replace(/`@invite_code`/g, '');
  }
  
  if (context.username) {
    result = result.replace(/@username/g, context.username);
  } else {
    result = result.replace(/@username/g, '');
  }
  
  return result;
};

export const InvitePage = () => {
  const { code } = useParams({ from: '/invite/$code' });
  const [enrollUrl, setEnrollUrl] = useState<string | null>(null);
  const [claimResult, setClaimResult] = useState<string | null>(null);
  const [mdxError, setMdxError] = useState<string | null>(null);
  const [MdxContent, setMdxContent] = useState<React.ComponentType<{ components?: Record<string, React.ComponentType> }> | null>(null);
  const [currentStep, setCurrentStep] = useState(0);

  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: () => apiFetch<{ user: { isAdmin: boolean; username?: string } | null }>('/api/me')
  });

  const { data: config } = useQuery({
    queryKey: ['config'],
    queryFn: () => apiFetch<{ jellyfinBaseUrl: string | null; canonicalIdentityKey: 'email' | 'username' }>('/api/config')
  });

  const { data: invite } = useQuery({
    queryKey: ['invite', code],
    queryFn: () => apiFetch<{
      code: string;
      name: string;
      description: string | null;
      flowId: number | null;
      flowName: string | null;
      backgroundImageUrl: string;
      steps: FlowStep[];
    }>(`/api/invites/${code}`)
  });

  const steps = invite?.steps ?? [];
  const currentStepData = steps[currentStep];

  const mdxComponents = useMemo(
    () => ({
      a: SafeLink,
      img: SafeImage,
      span: ({ style, ...rest }: React.HTMLAttributes<HTMLSpanElement>) => {
        const nextStyle: React.CSSProperties = {};
        if (style?.color) {
          nextStyle.color = style.color;
        }
        if (style?.fontFamily && allowedFonts.has(style.fontFamily)) {
          nextStyle.fontFamily = style.fontFamily;
        }
        return <span style={nextStyle} {...rest} />;
      }
    }),
    []
  );

  // Widget context for processing
  const widgetContext: WidgetContext = useMemo(() => ({
    serverUrl: config?.jellyfinBaseUrl ?? undefined,
    inviteCode: invite?.code,
    username: me?.user?.username
  }), [config?.jellyfinBaseUrl, invite?.code, me?.user?.username]);

  // Process and render current step content
  useEffect(() => {
    let cancelled = false;
    const source = currentStepData?.content ?? '';
    if (!source) {
      setMdxContent(null);
      return;
    }

    (async () => {
      try {
        const processed = processWidgets(source, widgetContext);
        const mod = await evaluate(processed, {
          ...runtime,
          ...provider,
          baseUrl: import.meta.url,
          remarkPlugins: [remarkGfm]
        });
        if (cancelled) return;
        setMdxError(null);
        setMdxContent(() => mod.default);
      } catch (err) {
        console.error('MDX rendering error:', err);
        if (cancelled) return;
        setMdxError(`Unable to render step content: ${err instanceof Error ? err.message : String(err)}`);
        setMdxContent(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentStepData?.content, widgetContext]);

  const handleCreateAccount = async () => {
    const res = await apiPost<{ enrollUrl: string }>(`/api/invites/${code}/create-authentik-invite`);
    setEnrollUrl(res.enrollUrl);
  };

  const handleClaim = async () => {
    try {
      const res = await apiPost<{ ok: boolean }>(`/api/invites/${code}/claim`);
      if (res.ok) {
        setClaimResult('Access granted. You can now sign in to Jellyfin.');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      try {
        const parsed = JSON.parse(message) as { error?: string; identityKey?: string };
        if (parsed?.error === 'missing_canonical_identity') {
          const key = parsed.identityKey ?? config?.canonicalIdentityKey ?? 'email';
          setClaimResult(`Missing ${key} in your Authentik profile. Please ensure your Plex ${key} matches and try again.`);
          return;
        }
      } catch {
        // ignore JSON parsing errors
      }
      setClaimResult('Unable to claim invite. Please try again or contact the admin.');
    }
  };

  const goToPrevStep = () => setCurrentStep((prev) => Math.max(0, prev - 1));
  const goToNextStep = () => setCurrentStep((prev) => Math.min(steps.length - 1, prev + 1));

  const backgroundStyle = invite?.backgroundImageUrl
    ? {
        backgroundImage: `linear-gradient(120deg, rgba(249, 241, 231, 0.85), rgba(243, 234, 220, 0.85)), url(${invite.backgroundImageUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center'
      }
    : undefined;

  return (
    <>
      {backgroundStyle && <div className="backdrop" style={backgroundStyle} />}
      <div className="invite-grid">
        <section className="card hero">
          <p className="eyebrow">You are invited</p>
          <h2>{invite?.name ?? 'Loading invite...'}</h2>
          <p className="lead">{invite?.description ?? 'Use this invite to get access to the Jellyfin server.'}</p>
          <p className="muted">
            Sign in with Authentik (local or Plex). Make sure your {config?.canonicalIdentityKey ?? 'email'} matches between accounts.
          </p>

          <div className="cta-stack">
            <button className="button" onClick={handleCreateAccount}>
              Create Authentik account
            </button>
            {enrollUrl && (
              <a className="button secondary" href={enrollUrl} target="_blank" rel="noreferrer">
                Open signup flow
              </a>
            )}
            <a className="button ghost" href={loginUrl(`${window.location.origin}/invite/${code}`)}>
              Sign in to claim invite
            </a>
            {me?.user && (
              <button className="button" onClick={handleClaim}>
                Claim invite
              </button>
            )}
            {claimResult && <p className="success">{claimResult}</p>}
          </div>
        </section>

        {steps.length > 0 && (
          <section className="card step-carousel">
            <span className="step-counter">{currentStep + 1} of {steps.length}</span>
            <h3>{currentStepData?.title || 'Step'}</h3>
            <div className="step-content markdown">
              {mdxError && <p className="muted">{mdxError}</p>}
              {!mdxError && MdxContent && <MdxContent components={mdxComponents} />}
            </div>
            {steps.length > 1 && (
              <div className="step-navigation">
                <button
                  className="nav-button"
                  onClick={goToPrevStep}
                  disabled={currentStep === 0}
                >
                  Previous
                </button>
                <div className="step-dots">
                  {steps.map((_, index) => (
                    <button
                      key={index}
                      className={`step-dot ${index === currentStep ? 'active' : ''}`}
                      onClick={() => setCurrentStep(index)}
                      aria-label={`Go to step ${index + 1}`}
                    />
                  ))}
                </div>
                <button
                  className="nav-button"
                  onClick={goToNextStep}
                  disabled={currentStep === steps.length - 1}
                >
                  Next
                </button>
              </div>
            )}
          </section>
        )}

        {steps.length === 0 && config?.jellyfinBaseUrl && (
          <section className="card">
            <h3>Access Jellyfin</h3>
            <p className="muted">After claiming your invite, you can access the media server.</p>
            <a className="button secondary" href={config.jellyfinBaseUrl} target="_blank" rel="noreferrer">
              Open Jellyfin
            </a>
          </section>
        )}

        <section className="card">
          <h3>Invite details</h3>
          <ul>
            <li>Code: {invite?.code}</li>
            <li>Access granted after account creation.</li>
          </ul>
        </section>
      </div>
    </>
  );
};
