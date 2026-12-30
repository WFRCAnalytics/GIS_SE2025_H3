<script lang="ts">
  import logo from '../assets/wfrc-white.png';
  import { BookOpen, Download, Moon, Sun } from '@lucide/svelte';
  import { app } from '../lib/state.svelte';
  import { REPO } from '../lib/links';
  import { showDraft } from '../lib/release';
  import GitHub from './GitHub.svelte';
  import Search from './Search.svelte';

  function toggleTheme() {
    app.dark = !app.dark;
    try {
      localStorage.setItem('theme', app.dark ? 'dark' : 'light');
    } catch {
      // Storage is blocked or full, so the choice lasts until the page closes
    }
  }
</script>

<header>
  <div class="brand">
    <a href="https://wfrc.utah.gov" aria-label="Wasatch Front Regional Council website" title="Wasatch Front Regional Council"><img src={logo} alt="" width="58" height="28" /></a>
    <a class="name" href="#map" onclick={(e) => { e.preventDefault(); app.page = 'map'; }}>Urban Form Explorer</a>
  </div>
  {#if showDraft}<span class="draft" title="Not every number has been checked yet">Draft</span>{/if}
  <Search />
  <nav aria-label="Pages">
    <a class="download" href="#download" aria-current={app.page === 'download' ? 'page' : undefined}><Download size={18} />Download</a>
  </nav>
  <span class="divider"></span>
  <div class="tools">
    <a class="docs" href="#methods/start" aria-label="Documentation" title="Documentation" aria-current={app.page === 'methods' ? 'page' : undefined}><BookOpen size={19} /></a>
    <button onclick={toggleTheme} aria-label={app.dark ? 'Switch to light mode' : 'Switch to dark mode'} title={app.dark ? 'Light mode' : 'Dark mode'}>
      {#if app.dark}<Sun size={19} />{:else}<Moon size={19} />{/if}
    </button>
    <a href={REPO} target="_blank" rel="noopener" aria-label="Open the GitHub repository" title="GitHub"><GitHub /></a>
  </div>
</header>

<style>
  header { height: 64px; flex: none; display: flex; align-items: center; gap: 14px; padding: 0 16px 0 18px; color: #fff; --accent: #fff; }
  .brand { display: flex; align-items: center; font-weight: 800; white-space: nowrap; }
  .brand a { color: #fff; text-decoration: none; }
  .brand img { display: block; }
  .draft { flex: none; margin-left: -4px; padding: 4px 9px; border-radius: 99px; background: #febc46; color: #1a1a1a; font-size: 13px; font-weight: 600; line-height: 1; }
  .name { font-size: 18px; margin-left: 14px; padding-left: 14px; border-left: 1px solid var(--frame-line); }
  nav, .tools { display: flex; align-items: center; gap: 8px; }
  .download { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; border-radius: 10px; padding: 0 14px; text-decoration: none; }
  .tools > :hover, .docs[aria-current] { background: var(--frame-on); }
  .download { background: #fff; color: #10313f; font-weight: 700; }
  .download:hover { background: #dfeaec; }
  .divider { width: 1px; height: 26px; background: var(--frame-line); }
  .tools { gap: 2px; }
  .tools > * { display: grid; place-items: center; width: 40px; height: 40px; border: 0; border-radius: 10px; background: none; color: #fff; }
  @media (max-width: 1000px) {
    .divider, .tools > a:not(.docs) { display: none; }
  }
  @media (max-width: 760px) {
    header { height: 56px; padding: 0 8px 0 16px; gap: 6px; }
    nav, .tools > .docs { display: none; }
    .brand img { width: 50px; height: 24px; }
    .draft { margin-left: 2px; padding: 3px 7px; font-size: 12px; }
    .name { font-size: 15px; border: 0; margin-left: 8px; padding: 0; }
  }
</style>
