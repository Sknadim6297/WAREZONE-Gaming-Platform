import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { apkHref } from '../utils';
import { APP_RELEASE } from '../release';

const STORAGE_KEY = 'wz_dismiss_release_banner';

/**
 * Slim dismissible bar promoting the public website APK (APP_RELEASE only).
 */
export default function LatestReleaseBanner() {
  const [apkExists, setApkExists] = useState(true);
  const [hidden, setHidden] = useState(true);
  const version = APP_RELEASE.version;
  const href = apkHref();

  useEffect(() => {
    let cancelled = false;
    try {
      if (localStorage.getItem(`${STORAGE_KEY}:${version}`) === '1') {
        setHidden(true);
        return undefined;
      }
    } catch {
      /* private mode */
    }
    setHidden(false);

    api
      .downloadRelease()
      .then((data) => {
        if (cancelled) return;
        // Existence/size only — never adopt API version (may be ahead of public APK).
        if (typeof data?.release?.apkExists === 'boolean') {
          setApkExists(data.release.apkExists);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [version]);

  if (hidden) return null;

  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(`${STORAGE_KEY}:${version}`, '1');
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="release-banner" role="status">
      <div className="release-banner-inner">
        <p>
          <strong>Latest app</strong> — WAREZONE v{version}
          {apkExists ? (
            <>
              {' '}
              ·{' '}
              <a href={href} download={APP_RELEASE.fileName}>
                Download APK
              </a>
            </>
          ) : (
            <>
              {' '}
              · <Link to="/download">Get the app</Link>
            </>
          )}
        </p>
        <button type="button" className="release-banner-close" onClick={dismiss} aria-label="Dismiss">
          ×
        </button>
      </div>
    </div>
  );
}
