/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {githubSlugifier} from '../../vendor/vscode/extensions/markdown-language-features/src/slugify';
import {allowedMarkdownHtmlAttributes, renderMarkdown} from '../../vendor/vscode/src/vs/base/browser/markdownRenderer';
import {URI} from '../../vendor/vscode/src/vs/base/common/uri';
import {parse, type YamlNode} from '../../vendor/vscode/src/vs/base/common/yaml';

type Page = {
  brcodeRender: (text: string) => void;
  brcodePreview: (text: string, file: string, root: string) => void;
  ReactNativeWebView: {postMessage: (message: string) => void};
};
const page = window as unknown as Page;

// A link click assigns location, so the app's onShouldStartLoadWithRequest decides what opens.
page.brcodeRender = text => {
  const {element} = renderMarkdown({value: text}, {
    actionHandler: href => {
      window.location.href = href;
    },
  });
  document.body.appendChild(element);
};

const FRONT_MATTER = /^---[ \t]*\r?\n([\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;
/** Where VS Code's renderer cuts a text. */
const MAX_CHARS = 100_000;

const create = (tag: string, ...content: (Node | string)[]) => {
  const el = document.createElement(tag);
  el.append(...content);
  return el;
};

function valueOf(node: YamlNode): Node | string {
  switch (node.type) {
    case 'scalar':
      return node.value;
    case 'sequence':
      return create('ul', ...node.items.map(item => create('li', valueOf(item))));
    case 'map':
      return create('ul', ...node.properties.map(({key, value}) => create('li', `${key.value}: `, valueOf(value))));
  }
}

/** VS Code's default for front matter: a table of names and values (markdown-language-features, yamlPreamble.ts). */
function frontMatterTable(yaml: string): HTMLElement {
  const node = parse(yaml);
  const rows = node?.type === 'map' ? node.properties.map(({key, value}) => create('tr', create('th', key.value), create('td', valueOf(value)))) : [];
  const table = create('table', create('tbody', ...rows));
  table.className = 'frontmatter';
  return table;
}

/** The decoded path; none for an escaped separator, which the check and the loader could read differently. */
const pathOf = (uri: string) => {
  try {
    return /%2f|%5c/i.test(uri) ? '' : URI.parse(uri).path;
  } catch {
    return '';
  }
};

page.brcodePreview = (text, file, root) => {
  const here = URI.file(file);
  // Relative links and pictures, in Markdown and in HTML; the renderer's own base folder does not work in older WebViews.
  const absolute = (value: string) => {
    if (value.startsWith('#')) {
      return value;
    }
    try {
      return new URL(/^\/(?!\/)/.test(value) ? `${URI.file(root)}${value}` : value, here.toString()).href;
    } catch {
      return value;
    }
  };
  const rules = ['href', 'src'].map(attributeName => ({
    attributeName,
    shouldKeep: (_node: Element, {attrValue}: {attrValue: string}) => {
      const uri = absolute(attrValue);
      return attributeName === 'href' || !uri.startsWith('file:') || (root && pathOf(uri).startsWith(`${root}/`)) ? uri : false;
    },
  }));
  const matter = FRONT_MATTER.exec(text);
  const body = matter ? text.slice(matter[0].length) : text;
  const {element} = renderMarkdown({value: body, supportHtml: true}, {
    sanitizerConfig: {allowedAttributes: {override: [...allowedMarkdownHtmlAttributes, ...rules]}},
    actionHandler: href => {
      const [target, fragment] = href.split('#');
      if (fragment && (!target || pathOf(target) === here.path)) {
        document.getElementById(githubSlugifier.fromFragment(decodeURIComponent(fragment)).value)?.scrollIntoView();
      } else {
        page.ReactNativeWebView.postMessage(JSON.stringify({link: target.startsWith('file:') ? target : href}));
      }
    },
  });
  const ids = githubSlugifier.createBuilder();
  for (const heading of element.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    heading.id = ids.add(heading.textContent ?? '').value;
  }
  document.body.replaceChildren(
    ...(matter?.[1] ? [frontMatterTable(matter[1])] : []),
    element,
    ...(body.length > MAX_CHARS ? [create('p', 'This file is long. Only its first 100,000 characters are shown.')] : []),
  );
};
