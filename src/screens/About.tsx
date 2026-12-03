/**
 * About: who made POCKET, how it was built, and where to find it.
 * Links open in the system browser (Tauri opener, scoped to exactly these URLs in
 * src-tauri/capabilities/default.json) or a new tab in the web build.
 */
import { useEffect, useState } from 'react';
import { isTauri } from '../data/tauriRepo';
import { appVersion } from '../lib/update';
import { Symbol } from '../ui/brand';
import { Icon, type IconName } from '../ui/icons';
import { Card, PageHeader } from '../ui/primitives';

const REPO_URL = 'https://github.com/fr4gout/Pocket';

const SOCIAL: { label: string; handle: string; url: string; icon: IconName }[] = [
  { label: 'GitHub', handle: '@fr4gout', url: 'https://github.com/fr4gout', icon: 'github' },
  { label: 'Facebook', handle: 'naimur.nabil2001', url: 'https://www.facebook.com/naimur.nabil2001', icon: 'facebook' },
  { label: 'Instagram', handle: '@nabi.whyy_', url: 'https://www.instagram.com/nabi.whyy_/', icon: 'instagram' },
  { label: 'Discord', handle: 'Join the community', url: 'https://discord.gg/e2sGQXYZTy', icon: 'discord' },
];

export async function openLink(url: string) {
  if (isTauri()) {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

/** The maker's photo (public/maker.jpg) with initials as the fallback when it isn't there. */
function Avatar() {
  const [failed, setFailed] = useState(false);
  return (
    <span className="about-avatar" aria-hidden>
      {failed ? 'NN' : <img src="maker.jpg" alt="" onError={() => setFailed(true)} />}
    </span>
  );
}

/** A radial starburst in Claude's terracotta, standing in for the official mark. */
function ClaudeBurst() {
  const rays = Array.from({ length: 12 }, (_, i) => i * 30);
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      {rays.map((deg, i) => (
        <rect key={deg} x="11" y={i % 2 ? 3.5 : 2} width="2" height={i % 2 ? 7.5 : 9} rx="1" transform={`rotate(${deg} 12 12)`} />
      ))}
    </svg>
  );
}

function LinkRow({ icon, title, sub, url }: { icon: IconName; title: string; sub: string; url: string }) {
  return (
    <button type="button" className="list-row about-link" onClick={() => void openLink(url)}>
      <span className="glyph glyph-sm">
        <Icon name={icon} size={16} />
      </span>
      <span className="list-main">
        <span className="list-title">{title}</span>
        <small className="about-sub">{sub}</small>
      </span>
      <Icon name="external" size={15} className="muted" />
    </button>
  );
}

export function About() {
  const [version, setVersion] = useState('');
  useEffect(() => void appVersion().then(setVersion), []);
  return (
    <div className="page narrow about-page">
      <PageHeader title="About" />

      <section className="about-hero card mat-solid tex-grain" aria-label="POCKET">
        <div className="about-mark">
          <Symbol size={34} />
        </div>
        <h2 className="about-name">POCKET</h2>
        <p className="about-tag">Private, offline personal finance for Windows and Android</p>
        {version && <span className="about-version">Version {version}</span>}
      </section>

      <Card className="about-maker">
        <div className="about-person">
          <Avatar />
          <span className="about-person-text">
            <small className="about-k">Made by</small>
            <strong>
              Naimur Nabil <span className="about-handle">@fr4gout</span>
            </strong>
            <span className="about-roles">
              <span>Founder</span>
              <span>UI/UX Designer</span>
              <span>Developer</span>
            </span>
            <small className="about-sub">POCKET began as a monthly budget sheet.</small>
          </span>
        </div>
        <div className="list about-links">
          {SOCIAL.map((s) => (
            <LinkRow key={s.url} icon={s.icon} title={s.label} sub={s.handle} url={s.url} />
          ))}
        </div>
      </Card>

      <Card className="about-built">
        <div className="about-built-head">
          <span className="claude-mark" aria-hidden>
            <ClaudeBurst />
          </span>
          <span>
            <small className="about-k">Built with</small>
            <strong>Claude Code</strong>
          </span>
        </div>
        <p className="about-text">POCKET is written together with Claude Code, Anthropic's AI coding agent: the finance engine, the encrypted storage, the screens and the tests behind every release.</p>
        <div className="list about-links">
          <LinkRow icon="external" title="Claude Code" sub="claude.com/claude-code" url="https://claude.com/claude-code" />
        </div>
      </Card>

      <Card className="about-source">
        <div className="list about-links">
          <LinkRow icon="github" title="Source code & releases" sub="github.com/fr4gout/Pocket" url={REPO_URL} />
        </div>
        <p className="about-text about-privacy">
          <Icon name="shield" size={14} /> Your data stays on this device, encrypted. POCKET has no account, no server and no tracking.
        </p>
      </Card>
    </div>
  );
}
