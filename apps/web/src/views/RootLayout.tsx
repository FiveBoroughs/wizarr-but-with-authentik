import { Outlet } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { apiFetch, apiPost } from '../lib/api';

export const RootLayout = () => {
  const { data } = useQuery({
    queryKey: ['config'],
    queryFn: () =>
      apiFetch<{ jellyfinBaseUrl: string | null }>(
        '/api/config'
      )
  });
  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: () => apiFetch<{ user: { username?: string } | null }>('/api/me')
  });

  return (
    <div className="page">
      <div className="backdrop" />
      <div className="glow" />
      <header className="topbar">
        <div>
          <p className="eyebrow">Invite Portal</p>
          <h1>Jellyfin Access</h1>
        </div>
        <div className="topbar-meta">
          <span>{data?.jellyfinBaseUrl ? 'Jellyfin linked' : 'Jellyfin not linked'}</span>
        </div>
        {me?.user && (
          <button
            className="button ghost"
            onClick={async () => {
              await apiPost('/auth/logout');
              window.location.reload();
            }}
          >
            Sign out
          </button>
        )}
      </header>
      <main className="content">
        <Outlet />
      </main>
      <footer className="footer">
        <span>Powered by Authentik + Jellyfin</span>
      </footer>
    </div>
  );
};
