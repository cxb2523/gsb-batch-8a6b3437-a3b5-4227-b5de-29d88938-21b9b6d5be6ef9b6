// Opens an export in StackBlitz with its documented POST API: a form posted to /run creates a
// temporary project that runs in the browser (WebContainers). Nothing is saved to an account.
import type {ExportKind} from './ExportMenu';

const ENTRY: Record<ExportKind, string> = {
  html: 'index.html', react: 'src/App.tsx', tailwind: 'src/App.tsx', vue: 'src/App.vue', svelte: 'src/App.svelte', next: 'src/App.tsx',
};

export const STACKBLITZ_WINDOW = 'screenweave-stackblitz';

/** Open the target window during the click, so the browser does not block it as a pop-up. */
export function openStackBlitzWindow(): Window | null {
  const win = window.open('about:blank', STACKBLITZ_WINDOW);
  if (win) {
    win.opener = null;
    win.document.title = 'Opening StackBlitz…';
    win.document.body.style.font = '15px system-ui,sans-serif';
    win.document.body.style.padding = '40px';
    win.document.body.textContent = 'Preparing your project for StackBlitz…';
  }
  return win;
}

export function postToStackBlitz(kind: ExportKind, title: string, files: Record<string, string>) {
  const project = {...files};
  // StackBlitz runs Node in the browser (WebContainers), where Next.js 16's default bundler,
  // Turbopack, has no native build; webpack works there. Downloads keep the normal `npm run dev`.
  const start = kind === 'next' ? 'npx next dev --webpack' : 'npm run dev';
  if (kind !== 'html') project['.stackblitzrc'] = JSON.stringify({installDependencies: true, startCommand: start});
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = 'https://stackblitz.com/run?file=' + encodeURIComponent(ENTRY[kind]);
  form.target = STACKBLITZ_WINDOW;
  form.style.display = 'none';
  const field = (name: string, value: string) => {
    const input = document.createElement('input');
    input.type = 'hidden'; input.name = name; input.value = value;
    form.appendChild(input);
  };
  field('project[title]', title || 'ScreenWeave export');
  field('project[description]', 'Made with ScreenWeave');
  field('project[template]', kind === 'html' ? 'html' : 'node');
  for (const [path, content] of Object.entries(project)) field(`project[files][${path}]`, content);
  document.body.appendChild(form);
  form.submit();
  form.remove();
}
