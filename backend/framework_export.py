"""Vue, Svelte and Next.js projects built from the same layout, structure and CSS as the other exports."""
import json

from app.fonts import google_fonts_link
from app.semantics import structure

FRAMEWORKS = ('vue', 'svelte', 'next')
LABELS = {'vue': 'Vue 3', 'svelte': 'Svelte 5', 'next': 'Next.js'}

TYPES = '''export type TextTag = 'h1' | 'h2' | 'h3' | 'p' | 'a' | 'div';
export type ElementData = { id: string; type: string; text?: string | null; src?: string | null; placeholder?: string | null };
export type Node = { id?: string; group?: 'nav' | 'list'; items?: string[][] };
'''

# Loads the layout and the inferred structure once, typed, for the page component.
DATA = '''import layout from './layout.json';
import structure from './structure.json';
import type { ElementData, Node, TextTag } from './types';

export const elements: Record<string, ElementData> = Object.fromEntries(
  (layout.elements as unknown as ElementData[]).map(element => [element.id, element]),
);
export const tags = structure.tags as Record<string, TextTag>;
export const nodes = structure.nodes as Node[];
'''

VITE_TSCONFIG = {'compilerOptions': {'target': 'ES2022', 'lib': ['ES2022', 'DOM', 'DOM.Iterable'], 'module': 'ESNext',
                                     'moduleResolution': 'Bundler', 'strict': True, 'skipLibCheck': True,
                                     'resolveJsonModule': True, 'isolatedModules': True, 'verbatimModuleSyntax': True,
                                     'noEmit': True}}


def _index(layout, entry, root):
    return ('<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">'
            '<title>ScreenWeave export</title>' + google_fonts_link(layout) + f'</head><body><div id="{root}"></div>'
            f'<script type="module" src="/src/{entry}"></script></body></html>')


def _package(scripts, dependencies, dev):
    return json.dumps({'name': 'screenweave-export', 'version': '0.1.0', 'private': True, 'type': 'module',
                       'scripts': scripts, 'dependencies': dependencies, 'devDependencies': dev,
                       'engines': {'node': '^20.19.0 || >=22.12.0'}}, indent=2)


def _readme(name, run, edit):
    return (f'# ScreenWeave {name} export\n\nRequires Node.js 20.19+ or 22.12+. Run `npm install`, then `{run}`. '
            'Run `npm run build` for a production build.\n\n'
            f'Edit {edit}. Positions and sizes live in `styles.css`; text and images in `layout.json`; '
            'headings, menus and lists in `structure.json` (they use `display: contents`, so they never move anything). '
            'This is a static reconstruction at the original viewport size, without application logic.\n')


def vue(layout):
    return {
        'package.json': _package({'dev': 'vite', 'build': 'vue-tsc --noEmit && vite build', 'preview': 'vite preview'},
                                 {'vue': '^3.5.0'},
                                 {'@vitejs/plugin-vue': '^6.0.0', 'typescript': '~5.9.0', 'vite': '^7.0.0', 'vue-tsc': '^3.0.0'}),
        'tsconfig.json': json.dumps({**VITE_TSCONFIG, 'compilerOptions': {**VITE_TSCONFIG['compilerOptions'], 'jsx': 'preserve'},
                                     'include': ['src/**/*.ts', 'src/**/*.vue']}, indent=2),
        'vite.config.ts': "import { defineConfig } from 'vite';\nimport vue from '@vitejs/plugin-vue';\n\nexport default defineConfig({ plugins: [vue()] });\n",
        'index.html': _index(layout, 'main.ts', 'app'),
        'src/env.d.ts': '/// <reference types="vite/client" />\n',
        'src/main.ts': "import { createApp } from 'vue';\nimport App from './App.vue';\nimport './styles.css';\n\ncreateApp(App).mount('#app');\n",
        'src/App.vue': '''<script setup lang="ts">
import ReconstructedElement from './ReconstructedElement.vue';
import { elements, nodes, tags } from './data';
</script>

<template>
  <!-- Elements keep their absolute positions; <nav>, <ul> and <li> only add meaning. -->
  <main class="page">
    <template v-for="(node, i) in nodes" :key="node.id ?? i">
      <ReconstructedElement v-if="node.id" :element="elements[node.id]!" :tag="tags[node.id]" />
      <component :is="node.group === 'nav' ? 'nav' : 'div'" v-else class="sw-group" :aria-label="node.group === 'nav' ? 'Main' : undefined">
        <ul class="sw-group">
          <li v-for="(ids, j) in node.items" :key="j">
            <ReconstructedElement v-for="id in ids" :key="id" :element="elements[id]!" :tag="tags[id]" />
          </li>
        </ul>
      </component>
    </template>
  </main>
</template>
''',
        'src/ReconstructedElement.vue': '''<script setup lang="ts">
import type { ElementData, TextTag } from './types';

defineProps<{ element: ElementData; tag?: TextTag }>();
</script>

<template>
  <button v-if="element.type === 'button'" :id="element.id" type="button">{{ element.text ?? '' }}</button>
  <input v-else-if="element.type === 'input'" :id="element.id" :placeholder="element.placeholder ?? undefined" :aria-label="element.placeholder || element.text || 'Input'" autocomplete="off">
  <img v-else-if="element.type === 'image'" :id="element.id" :src="element.src ?? undefined" :alt="element.text || ''">
  <a v-else-if="element.type === 'text' && tag === 'a'" :id="element.id" href="#">{{ element.text ?? '' }}</a>
  <component :is="tag || 'div'" v-else-if="element.type === 'text'" :id="element.id">{{ element.text ?? '' }}</component>
  <div v-else :id="element.id" aria-hidden="true"></div>
</template>
''',
        'README.md': _readme('Vue', 'npm run dev', '`src/App.vue` and `src/ReconstructedElement.vue`'),
    }


def svelte(layout):
    return {
        'package.json': _package({'dev': 'vite', 'build': 'svelte-check --tsconfig ./tsconfig.json && vite build', 'preview': 'vite preview'},
                                 {},
                                 {'@sveltejs/vite-plugin-svelte': '^6.0.0', 'svelte': '^5.0.0', 'svelte-check': '^4.0.0',
                                  'typescript': '~5.9.0', 'vite': '^7.0.0'}),
        'tsconfig.json': json.dumps({**VITE_TSCONFIG, 'include': ['src/**/*.ts', 'src/**/*.svelte']}, indent=2),
        'svelte.config.js': "import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';\n\nexport default { preprocess: vitePreprocess() };\n",
        'vite.config.ts': "import { defineConfig } from 'vite';\nimport { svelte } from '@sveltejs/vite-plugin-svelte';\n\nexport default defineConfig({ plugins: [svelte()] });\n",
        'index.html': _index(layout, 'main.ts', 'app'),
        'src/env.d.ts': '/// <reference types="svelte" />\n/// <reference types="vite/client" />\n',
        'src/main.ts': "import { mount } from 'svelte';\nimport App from './App.svelte';\nimport './styles.css';\n\nmount(App, { target: document.getElementById('app')! });\n",
        'src/App.svelte': '''<script lang="ts">
  import ReconstructedElement from './ReconstructedElement.svelte';
  import { elements, nodes, tags } from './data';
</script>

<!-- Elements keep their absolute positions; <nav>, <ul> and <li> only add meaning. -->
<main class="page">
  {#each nodes as node, i (node.id ?? i)}
    {#if node.id}
      <ReconstructedElement element={elements[node.id]!} tag={tags[node.id]} />
    {:else}
      <svelte:element this={node.group === 'nav' ? 'nav' : 'div'} class="sw-group" aria-label={node.group === 'nav' ? 'Main' : undefined}>
        <ul class="sw-group">
          {#each node.items ?? [] as ids, j (j)}
            <li>{#each ids as id (id)}<ReconstructedElement element={elements[id]!} tag={tags[id]} />{/each}</li>
          {/each}
        </ul>
      </svelte:element>
    {/if}
  {/each}
</main>
''',
        'src/ReconstructedElement.svelte': '''<script lang="ts">
  import type { ElementData, TextTag } from './types';

  let { element, tag = 'div' }: { element: ElementData; tag?: TextTag } = $props();
</script>

{#if element.type === 'button'}
  <button id={element.id} type="button">{element.text ?? ''}</button>
{:else if element.type === 'input'}
  <input id={element.id} placeholder={element.placeholder ?? undefined} aria-label={element.placeholder || element.text || 'Input'} autocomplete="off" />
{:else if element.type === 'image'}
  <img id={element.id} src={element.src ?? undefined} alt={element.text || ''} />
{:else if element.type === 'text' && tag === 'a'}
  <!-- svelte-ignore a11y_invalid_attribute -->
  <a id={element.id} href="#">{element.text ?? ''}</a>
{:else if element.type === 'text'}
  <svelte:element this={tag} id={element.id}>{element.text ?? ''}</svelte:element>
{:else}
  <div id={element.id} aria-hidden="true"></div>
{/if}
''',
        'README.md': _readme('Svelte', 'npm run dev', '`src/App.svelte` and `src/ReconstructedElement.svelte`'),
    }


def next_app(layout):
    title = 'ScreenWeave export'
    head = google_fonts_link(layout).replace('crossorigin>', 'crossOrigin="anonymous"/>').replace('swap">', 'swap"/>')
    return {
        'package.json': json.dumps({'name': 'screenweave-export', 'version': '0.1.0', 'private': True,
                                    'scripts': {'dev': 'next dev', 'build': 'next build'},
                                    'dependencies': {'next': '^16.0.0', 'react': '^19.0.0', 'react-dom': '^19.0.0'},
                                    'devDependencies': {'@types/node': '^22.0.0', '@types/react': '^19.0.0',
                                                        '@types/react-dom': '^19.0.0', 'typescript': '~5.9.0'},
                                    'engines': {'node': '>=20.9.0'}}, indent=2),
        'tsconfig.json': json.dumps({'compilerOptions': {'target': 'ES2022', 'lib': ['dom', 'dom.iterable', 'esnext'], 'allowJs': False,
                                                         'skipLibCheck': True, 'strict': True, 'noEmit': True, 'esModuleInterop': True,
                                                         'module': 'esnext', 'moduleResolution': 'bundler', 'resolveJsonModule': True,
                                                         'isolatedModules': True, 'jsx': 'react-jsx', 'incremental': True,
                                                         'plugins': [{'name': 'next'}]},
                                     'include': ['next-env.d.ts', '**/*.ts', '**/*.tsx', '.next/types/**/*.ts', '.next/dev/types/**/*.ts'],
                                     'exclude': ['node_modules']}, indent=2),
        # A static site: `next build` writes plain HTML to out/, ready for any host.
        'next.config.mjs': "/** @type {import('next').NextConfig} */\nexport default { output: 'export', images: { unoptimized: true } };\n",
        # A plain <title> rather than `export const metadata`: the metadata API crashes `next dev`
        # inside StackBlitz (WebContainers), and the static output is the same.
        'src/app/layout.tsx': f'''import type {{ ReactNode }} from 'react';
import '../styles.css';

export default function RootLayout({{ children }}: {{ children: ReactNode }}) {{
  return <html lang="en"><head><title>{title}</title>{head}</head><body>{{children}}</body></html>;
}}
''',
        'src/app/page.tsx': "import App from '../App';\n\nexport default function Page() {\n  return <App />;\n}\n",
        'README.md': ('# ScreenWeave Next.js export\n\nRequires Node.js 20.9+. Run `npm install`, then `npm run dev`. '
                      '`npm run build` writes a static site to `out/` that any host can serve.\n\n'
                      'Edit `src/App.tsx` and `src/components.tsx`. Positions and sizes live in `src/styles.css`; text and images in '
                      '`src/layout.json`; headings, menus and lists in `src/structure.json` (they use `display: contents`, so they '
                      'never move anything). This is a static reconstruction at the original viewport size, without application logic.\n'),
        '.gitignore': 'node_modules/\n.next/\nout/\nnext-env.d.ts\n',
    }


def project_files(kind, layout, css):
    """All files of one framework project, keyed by their path in the zip."""
    tags, nodes = structure(layout)
    if kind == 'next':
        from app.components import componentize
        files = next_app(layout)
        files.update({'src/styles.css': css, 'src/layout.json': json.dumps(layout, indent=2), 'README.md': files['README.md']})
        componentize(layout, files, False)  # The same server-rendered components as the React export.
        files['README.md'] = next_app(layout)['README.md']
        return files
    files = {'vue': vue, 'svelte': svelte}[kind](layout)
    files.update({'src/types.ts': TYPES, 'src/data.ts': DATA, 'src/styles.css': css,
                  'src/layout.json': json.dumps(layout, indent=2),
                  'src/structure.json': json.dumps({'tags': tags, 'nodes': nodes}, indent=1),
                  '.gitignore': 'node_modules/\ndist/\n'})
    return files

