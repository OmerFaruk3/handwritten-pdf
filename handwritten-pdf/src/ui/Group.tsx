import type { ReactNode } from 'react';

/** Ayarların bölümleri. Geniş ekranda hepsi yan panelde alt alta, telefonda altta birer sekmedir. */
export type Tab = 'scan' | 'letters' | 'layout' | 'pen' | 'output';

export const Group = ({ tab, title, children }: { tab: Tab; title: string; children: ReactNode }) => (
  <section className={`group ${tab}`} data-tab={tab}>
    <h2>{title}</h2>
    {children}
  </section>
);
