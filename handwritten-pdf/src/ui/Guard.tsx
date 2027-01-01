import { Component, type ReactNode } from 'react';
import { loadLang } from '../hand/store';
import { texts } from '../i18n';

/** Beklenmedik bir hatada boş sayfa yerine ne yapılacağını söyler. */
export class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError = () => ({ broken: true });

  override render() {
    if (!this.state.broken) return this.props.children;
    const t = texts[loadLang()];
    return (
      <div className="loading">
        <h1>{t.title}</h1>
        <p className="warn">{t.broken}</p>
        <div className="row">
          <button className="button" onClick={() => location.reload()}>
            {t.reload}
          </button>
        </div>
      </div>
    );
  }
}
