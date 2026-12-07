import 'material-symbols/outlined.css';

let mermaidInstance = null;

/**
 * Charge Mermaid.js localement (build modulaire / desktop) ou via window.mermaid (single-file).
 * @param {'default'|'dark'} [theme='default']
 * @returns {Promise<any|null>}
 */
export async function loadMermaid(theme = 'default') {
  const isOffline = typeof __OFFLINE_BUNDLE__ !== 'undefined' && __OFFLINE_BUNDLE__;
  if (!isOffline) {
    const winMermaid = typeof window !== 'undefined' ? window.mermaid || null : null;
    if (winMermaid && typeof winMermaid.initialize === 'function') {
      winMermaid.initialize({ startOnLoad: false, theme });
    }
    return winMermaid;
  }

  if (!mermaidInstance) {
    const mod = await import('mermaid');
    mermaidInstance = mod?.default || mod;
  }

  if (mermaidInstance && typeof mermaidInstance.initialize === 'function') {
    mermaidInstance.initialize({ startOnLoad: false, theme });
  }

  return mermaidInstance;
}
