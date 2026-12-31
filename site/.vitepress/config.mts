/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {readdirSync, readFileSync} from 'node:fs';
import {defineConfig} from 'vitepress';

const REPO = 'https://github.com/joaovcoelho/BRcode';
const PHONE = new URL('../phone/', import.meta.url);

/** The pages that scripts/build-guide.js makes from the agents' guide, in the guide's order. */
const phonePages = () => {
  const order = readFileSync(new URL('_Sidebar.md', PHONE), 'utf8');
  return readdirSync(PHONE)
    .filter(file => file.endsWith('.md') && !file.startsWith('_'))
    .map(file => file.slice(0, -3))
    .sort((a, b) => order.indexOf(`(${a})`) - order.indexOf(`(${b})`))
    .map(name => ({text: name.replaceAll('-', ' '), link: `/phone/${name}`}));
};

export default defineConfig({
  title: 'BRcode',
  description: "BRcode brings VS Code's extension host and Monaco to Android, with a native interface, terminal and coding agents on your phone or tablet.",
  lang: 'en',
  base: '/BRcode/',
  sitemap: {hostname: 'https://joaovcoelho.github.io/BRcode/'},
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: ['phone/_Sidebar.md', 'README.md'],
  head: [['link', {rel: 'icon', type: 'image/svg+xml', href: '/BRcode/logo.svg'}]],
  transformHead({pageData}) {
    if (pageData.relativePath !== 'index.md') return [];
    return [['script', {type: 'application/ld+json'}, JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'BRcode',
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Android',
      url: 'https://joaovcoelho.github.io/BRcode/',
      sameAs: REPO,
      description: "An Android development environment with VS Code's extension host, Monaco, a terminal and coding agents.",
    })]];
  },
  themeConfig: {
    logo: '/logo.svg',
    search: {provider: 'local'},
    outline: {level: [2, 3], label: 'On this page'},
    nav: [
      {text: 'Get started', link: '/start/install', activeMatch: '/start/'},
      {text: 'Use it', link: '/use/editor', activeMatch: '/use/'},
      {text: 'Agents', link: '/agents/overview', activeMatch: '/agents/'},
      {text: 'Why BRcode', link: '/why'},
      {text: 'Releases', link: `${REPO}/releases`},
    ],
    sidebar: [
      {
        text: 'Get started',
        items: [
          {text: 'Install', link: '/start/install'},
          {text: 'Quick start', link: '/start/quick-start'},
          {text: 'The screen', link: '/start/screen'},
          {text: 'Why BRcode', link: '/why'},
        ],
      },
      {
        text: 'Use it',
        items: [
          {text: 'Editor', link: '/use/editor'},
          {text: 'Search and replace', link: '/use/search'},
          {text: 'Touch and keys', link: '/use/touch'},
          {text: 'Terminal', link: '/use/terminal'},
          {text: 'SSH', link: '/use/ssh'},
          {text: 'Git', link: '/use/git'},
          {text: 'Previews', link: '/use/previews'},
          {text: 'Extensions', link: '/use/extensions'},
          {text: 'Themes and settings', link: '/use/themes-settings'},
        ],
      },
      {
        text: 'Agents',
        items: [
          {text: 'Overview', link: '/agents/overview'},
          {text: 'A model on your computer', link: '/agents/local-model'},
          {text: 'What agents know', link: '/agents/guide-line'},
        ],
      },
      {text: 'What works on a phone', collapsed: true, items: phonePages()},
      {
        text: 'Help',
        items: [
          {text: 'FAQ', link: '/help/faq'},
          {text: 'Safety', link: '/help/safety'},
          {text: 'Privacy Policy', link: '/help/privacy'},
          {text: 'Known limits', link: '/help/known-limits'},
          {text: 'Contribute', link: '/help/contribute'},
        ],
      },
    ],
    socialLinks: [{icon: 'github', link: REPO}],
    editLink: {pattern: `${REPO}/edit/main/site/:path`, text: 'Edit this page on GitHub'},
    footer: {message: 'The source is open, under the Business Source License 1.1', copyright: 'Copyright 2025-present João Vitor Coelho'},
  },
});
