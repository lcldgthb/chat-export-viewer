import { createRequire } from 'node:module';
import * as acorn from 'acorn';
const require = createRequire(import.meta.url);
const { parse } = require('./vendor/intelligent-ui/parser.cjs');

export function expression(code) {
  try {
    const wrapped = acorn.parse('(' + code + '\n)', { ecmaVersion: 'latest' });
    if (wrapped.body.length !== 1 || wrapped.body[0].type !== 'ExpressionStatement') throw Error('不是单个表达式');
    return wrapped.body[0].expression;
  } catch (e) {
    // A few exported widgets put a JSX self-closing component inside an expression (e.g. list marker).
    if (/^<[A-Za-z][\w-]*(?:\s[\s\S]*)?\/>$/.test(code.trim())) return { type: 'Literal', value: '' };
    throw Error(`表达式未完整解析：${code.slice(0, 70)}（${e.message}）`);
  }
}

const DIL_TAGS = new Set([
  'card', 'box', 'row', 'col', 'grid', 'grid-item', 'spacer', 'text', 'caption', 'badge', 'title', 'button', 'textarea',
  'label', 'input', 'radio-group', 'radio', 'checkbox', 'slider', 'segmented-control', 'form', 'pressable', 'list', 'list-item',
  'table', 'table-row', 'table-cell', 'divider', 'icon', 'math', 'CodeBlock', 'WritingBlock', 'Cite', 'FileCite', 'Link',
  'Entity', 'MemoryCite', 'AsyncImage', 'AsyncImageGroup', 'favicon', 'Chart', 'LearningQuiz', 'LearningViz',
  'DisplayAutomation', 'MapWidgetV2', 'svg', 'g', 'rect', 'line', 'path', 'text', 'tspan', 'circle', 'ellipse', 'polygon',
  'polyline', 'defs', 'marker', 'use',
]);
// Raw HTML / C++ template examples that appear in prose but are not DIL components.
const NOISE_TAGS = new Set(`
b i u s em strong span font center div p br hr img a ul ol li dl dt dd table thead tbody tfoot tr th td h1 h2 h3 h4 h5 h6
code pre blockquote q html head body meta style script link section article header footer nav main aside details summary sub sup
kbd mark figure figcaption small big var samp abbr address time del ins wbr video audio source canvas iframe object embed noscript
template slot base area map
int char bool void long short float double unsigned signed size_t ssize_t ptrdiff_t char16_t char32_t wchar_t string vector map set
unordered_map unordered_set multimap multiset pair tuple queue stack deque priority_queue shared_ptr unique_ptr weak_ptr function
thread mutex atomic optional variant typename class template auto const static struct enum union key value iterator allocator
iostream fstream sstream cstdio cstdlib cstring ctime cmath climits cstdint cassert cctype cwchar cstddef algorithm numeric
utility memory functional threading future chrono regex bits std
`.trim().split(/\s+/));
const isNoiseTag = name => !DIL_TAGS.has(name) && (NOISE_TAGS.has(name) || /^[A-Z]/.test(name) || name.includes('.'));

/** Replace complete Markdown code fences (and unclosed trailing fences) with tokens. */
function protectFences(source, stash, counts) {
  const lines = source.split('\n');
  const out = [];
  const stack = [];
  let block = [], blockOpen = false;
  const prefix = '(?:[ \\t]*>[ \\t]?)*[ \\t]*';
  const openRe = new RegExp('^' + prefix + '(`{3,}|~{3,})(.*)$');
  const closeRe = open => new RegExp('^' + prefix + (open.ch === '`' ? '`' : '~') + '{' + open.len + ',}[ \\t]*$');
  const flushBlock = () => {
    counts.codeBlocks++;
    out.push(stash('code', block.map(l => l.replace(/^(?:[ \t]*>[ \t]?)+/, '')).join('\n')));
    block = []; blockOpen = false; stack.length = 0;
  };
  for (const line of lines) {
    const top = stack[stack.length - 1];
    if (!top) {
      const m = openRe.exec(line);
      if (m && !(m[1][0] === '`' && m[2].includes('`'))) {
        const info = m[2].trim();
        stack.push({ ch: m[1][0], len: m[1].length, allowNested: m[1][0] === '`' && m[1].length === 3 && /^(markdown|md)\b/i.test(info), close: closeRe({ ch: m[1][0], len: m[1].length }) });
        block = [line]; blockOpen = true;
        continue;
      }
      out.push(line);
    } else {
      block.push(line);
      if (top.allowNested) {
        const inner = openRe.exec(line);
        if (inner && inner[2].trim() && !(inner[1][0] === '`' && inner[2].includes('`'))) {
          stack.push({ ch: inner[1][0], len: inner[1].length, allowNested: false, close: closeRe({ ch: inner[1][0], len: inner[1].length }) });
          continue;
        }
      }
      if (top.close.test(line)) stack.pop();
      if (!stack.length) flushBlock();
    }
  }
  if (blockOpen) flushBlock();
  return out.join('\n');
}

/**
 * Protect Markdown code, inline code, TeX math and exported citation markers before
 * the DIL parser runs. Without this, braces in LaTeX or C++ and `<` in prose are
 * mistaken for DIL expressions/elements.
 */
export function compileDIL(source, options = {}) {
  const replaced = []; // restored inside text nodes before Markdown rendering
  const post = [];     // restored after Markdown rendering (math, citation HTML)
  const stashReplaced = (kind, value) => `\uE000A${replaced.push({ kind, value }) - 1}\uE001`;
  const stashPost = (kind, value) => `\uE000P${post.push({ kind, value }) - 1}\uE001`;
  const counts = { codeBlocks: 0 };
  let s = String(source).replace(/\r\n?/g, '\n');
  // 1. Markdown code fences (kept intact through DIL parsing).
  s = protectFences(s, stashReplaced, counts);
  // 2. <CodeBlock language="…">…</CodeBlock> becomes a normal highlighted code fence.
  s = s.replace(/<CodeBlock\b([^>\n]*)>([\s\S]*?)<\/CodeBlock>/g, (_, attrs, body) => {
    const langMatch = /language\s*=\s*"([^"]*)"/.exec(attrs) || /language\s*=\s*'([^']*)'/.exec(attrs);
    const lang = langMatch ? langMatch[1] : '';
    const content = body.replace(/^\n/, '').replace(/\n$/, '');
    const runs = content.match(/`+/g) || [];
    const maxRun = runs.reduce((m, r) => Math.max(m, r.length), 0);
    const fence = '`'.repeat(Math.max(3, maxRun + 1));
    counts.codeBlocks++;
    return stashReplaced('code', `${fence}${lang}\n${content}\n${fence}`);
  });
  // 3. :::writing{...} … ::: directives are the Markdown form of WritingBlock.
  s = s.replace(/^[ \t]*:::\s*writing\{([^}\n]*)\}[ \t]*$/gm, (_, attrs) => `<WritingBlock ${attrs}>`);
  s = s.replace(/^[ \t]*:::[ \t]*$/gm, () => '</WritingBlock>');
  // 4. Inline code spans (restored before Markdown, but hidden from DIL parser).
  s = s.replace(/(`+)(?!`)([^\n]*?[^`])\1(?!`)/g, value => stashReplaced('inline', value));
  s = s.replace(/(`{2,})([^\n]+?)\1/g, value => stashReplaced('inline', value));
  // 5. TeX math regions; backslashes must survive Markdown parsing.
  s = s.replace(/\\\[[\s\S]*?\\\]/g, value => stashPost('math', value));
  s = s.replace(/\$\$[\s\S]*?\$\$/g, value => stashPost('math', value));
  s = s.replace(/\\\([\s\S]*?\\\)/g, value => stashPost('math', value));
  // 6. Exported private-use citation wrappers (\uE200...\uE201), including any that
  // sit inside protected code tokens (some exports wrap whole articles in ```markdown).
  const replaceReferences = text => String(text)
    .replace(/\uE200([\s\S]*?)\uE201/g, (value, inner) => {
      const html = typeof options.onReference === 'function' ? options.onReference(inner) : '';
      return stashPost('html', html || '');
    })
    .replace(/[\uE200-\uE202]/g, '');
  s = replaceReferences(s);
  for (const item of replaced) if (item.kind === 'code' || item.kind === 'inline') item.value = replaceReferences(item.value);

  const result = parse(s, { nonElement: isNoiseTag });
  const blocking = result.diagnostics.filter(d => !((d.code === 'unclosed_block' && (d.directive === 'WritingBlock' || d.directive === 'CodeBlock')) || (d.code === 'unclosed_tag' && (d.tag === 'WritingBlock' || d.tag === 'CodeBlock'))));
  const truncatedBlocks = result.diagnostics.length - blocking.length;
  if (blocking.length) {
    const first = blocking[0];
    const diagLines = s.split('\n');
    const around = diagLines.slice(Math.max(0, (first.line || 1) - 2), (first.line || 1) + 1).map(l => l.slice(0, 240)).join(' ⏎ ');
    const error = Error(`图示解析不完整：${JSON.stringify(first)}（共 ${blocking.length} 处）上下文：${around}`);
    error.protectedSource = s;
    throw error;
  }
  const restoreReplaced = value => value.replace(/\uE000A(\d+)\uE001/g, (_, i) => replaced[Number(i)].value);
  const restorePostRaw = value => typeof value === 'string' ? value.replace(/\uE000P(\d+)\uE001/g, (_, i) => post[Number(i)].kind === 'math' ? post[Number(i)].value : '') : value;
  function visit(nodes) {
    return nodes.map(n => {
      if (n.type === 'text') return { type: 'text', value: restoreReplaced(n.value) };
      if (n.type === 'expr') return { type: 'expr', expression: expression(restoreReplaced(n.code)) };
      if (n.type === 'stmt') {
        const code = restoreReplaced(n.code);
        const program = acorn.parse(code, { ecmaVersion: 'latest' });
        const isUseState = node => node?.type === 'CallExpression' && node.callee?.type === 'MemberExpression' && node.callee.object?.name === 'DIL' && node.callee.property?.name === 'useState';
        const states = program.body.flatMap(x => {
          if (x.type === 'VariableDeclaration') return x.declarations.filter(d => d.id.type === 'ArrayPattern' && isUseState(d.init)).map(d => ({ value: d.id.elements[0].name, setter: d.id.elements[1].name, initial: d.init.arguments[0] }));
          if (x.type === 'ExpressionStatement' && x.expression.type === 'AssignmentExpression' && x.expression.left.type === 'ArrayPattern' && isUseState(x.expression.right)) {
            const left = x.expression.left;
            return [{ value: left.elements[0].name, setter: left.elements[1].name, initial: x.expression.right.arguments[0] }];
          }
          return [];
        });
        return { type: 'stmt', program, states };
      }
      if (n.type === 'each') return { type: 'each', list: expression(restoreReplaced(n.list)), source: n.list.slice(0, 100), names: n.item.split(',').map(x => x.trim()), body: visit(n.body) };
      if (n.type === 'if') return { type: 'if', branches: n.branches.map(b => ({ condition: b.cond == null ? null : expression(restoreReplaced(b.cond)), body: visit(b.body) })) };
      if (n.type === 'element') return {
        type: 'element', name: n.name,
        attrs: n.attrs.map(a => ({
          name: a.name,
          value: a.kind === 'expr' ? expression(restoreReplaced(a.value)) : a.kind === 'string' ? restoreReplaced(a.value) : restorePostRaw(a.value),
          expression: a.kind === 'expr',
        })),
        children: visit(n.children),
      };
      throw Error(`未支持的图示节点：${n.type}`);
    });
  }
  const nodes = visit(result.nodes);
  const statements = nodes.filter(n => n.type === 'stmt');
  const compiled = { nodes: nodes.filter(n => n.type !== 'stmt'), statements, postTokens: post, truncatedBlocks, sourceCharacters: source.length, codeBlocks: counts.codeBlocks };
  sanitizeAst(compiled);
  return compiled;
}

/** JSON cannot serialize RegExp literal values; keep their pattern/flags for client redraws. */
function sanitizeAst(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return value;
  seen.add(value);
  if (Array.isArray(value)) { for (let i = 0; i < value.length; i++) value[i] = sanitizeAst(value[i], seen); return value; }
  if (value.type === 'Literal' && value.regex) return { type: 'RegexLiteral', regex: { pattern: value.regex.pattern, flags: value.regex.flags } };
  for (const k of Object.keys(value)) value[k] = sanitizeAst(value[k], seen);
  return value;
}
