// Interpret the supported expression subset; imported chat text is never passed to eval/Function.
const forbidden = new Set(['__proto__', 'prototype', 'constructor', 'caller', 'callee']);
const callable = (invoke) => ({ localCallable: true, invoke });
const returned = Symbol('return');
const sameValueZero = (a, b) => a === b || (a !== a && b !== b);

export function createEvaluator(options = {}) {
  let remaining = 100000;
  const tick = () => { if (--remaining < 0) throw Error('图示计算超过限制'); };
  const property = (object, key) => {
    if (forbidden.has(String(key))) throw Error(`不支持的属性：${typeof key === 'symbol' ? key.description : key}`);
    if (object == null) return undefined;
    const k = typeof key === 'number' ? key : String(key);
    if (k === 'length' && (typeof object === 'string' || Array.isArray(object))) return object.length;
    if (Array.isArray(object) && /^\d+$/.test(k)) return object[Number(k)];
    if (typeof object === 'string' && /^\d+$/.test(k)) return object[Number(k)];
    if (Object.hasOwn(Object(object), k)) return object[k];
    if (typeof object === 'function' || typeof object === 'object') return undefined;
    return undefined;
  };
  const invoke = (fn, args) => {
    tick();
    if (!fn?.localCallable) throw Error('只支持本地图示函数');
    return fn.invoke(args);
  };
  const evalArgs = (list, scope) => {
    const out = [];
    for (const a of list) {
      if (a.type === 'SpreadElement') {
        const v = evaluate(a.argument, scope);
        if (!Array.isArray(v)) throw Error('只支持展开数组');
        if (out.length + v.length > 10000) throw Error('参数过多');
        out.push(...v);
      } else out.push(evaluate(a, scope));
    }
    return out;
  };
  const evaluate = (n, scope) => {
    tick();
    switch (n.type) {
      case 'Literal': return n.value;
      case 'RegexLiteral': return new RegExp(n.regex.pattern, n.regex.flags);
      case 'Identifier':
        if (forbidden.has(n.name)) throw Error(`不允许的变量名：${n.name}`);
        if (!(n.name in scope)) {
          if (/^turn\d+/.test(n.name)) return undefined;
          throw Error(`未支持的变量：${n.name}`);
        }
        return scope[n.name];
      case 'ArrayExpression': {
        const out = [];
        for (const el of n.elements) {
          if (!el) { out.push(undefined); continue; }
          if (el.type === 'SpreadElement') {
            const v = evaluate(el.argument, scope);
            if (!Array.isArray(v)) throw Error('只支持展开数组');
            out.push(...v);
          } else out.push(evaluate(el, scope));
        }
        return out;
      }
      case 'ObjectExpression': {
        const result = {};
        for (const p of n.properties) {
          if (p.type === 'SpreadElement') {
            const src = evaluate(p.argument, scope);
            if (src && typeof src === 'object') for (const k of Object.keys(src)) { if (!forbidden.has(k)) result[k] = src[k]; }
            continue;
          }
          if (p.type !== 'Property' || p.kind !== 'init' || p.method) throw Error('不支持的对象定义');
          const key = p.computed ? evaluate(p.key, scope) : p.key.name ?? p.key.value;
          if (forbidden.has(String(key))) throw Error('不允许的对象键');
          result[key] = evaluate(p.value, scope);
        }
        return result;
      }
      case 'MemberExpression': {
        if (n.optional) {
          const base = n.object.type === 'MemberExpression' || n.object.type === 'Identifier' ? evaluate(n.object, scope) : null;
        }
        return property(evaluate(n.object, scope), n.computed ? evaluate(n.property, scope) : n.property.name);
      }
      case 'ChainExpression': return evaluate(n.expression, scope);
      case 'TemplateLiteral': return n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? evaluate(n.expressions[i], scope) : '')).join('');
      case 'TaggedTemplateExpression': {
        const tag = n.tag;
        const isRawString = (tag.type === 'MemberExpression' && tag.object.type === 'Identifier' && tag.object.name === 'String' && !tag.computed && tag.property.name === 'raw');
        if (!isRawString) throw Error('不支持的自定义模板标签');
        return n.quasi.quasis.map(q => q.value.raw).join('');
      }
      case 'ConditionalExpression': return evaluate(n.test, scope) ? evaluate(n.consequent, scope) : evaluate(n.alternate, scope);
      case 'LogicalExpression': {
        const a = evaluate(n.left, scope);
        if (n.operator === '&&') return a && evaluate(n.right, scope);
        if (n.operator === '||') return a || evaluate(n.right, scope);
        if (n.operator === '??') return a ?? evaluate(n.right, scope);
        throw Error('不支持的逻辑操作');
      }
      case 'UnaryExpression': {
        const a = evaluate(n.argument, scope);
        if (n.operator === '!') return !a;
        if (n.operator === '-') return -a;
        if (n.operator === '+') return +a;
        if (n.operator === '~') return ~a;
        if (n.operator === 'typeof') return typeof a;
        throw Error('不支持的一元操作');
      }
      case 'BinaryExpression': {
        const a = evaluate(n.left, scope), b = evaluate(n.right, scope);
        switch (n.operator) {
          case '+': return a + b; case '-': return a - b; case '*': return a * b;
          case '/': return a / b; case '%': return a % b; case '**': return a ** b;
          case '===': return a === b; case '!==': return a !== b;
          case '==': return a == b; case '!=': return a != b;
          case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b;
          case '&': return a & b; case '|': return a | b; case '^': return a ^ b;
          case '<<': return a << b; case '>>': return a >> b; case '>>>': return a >>> b;
          case 'in': return a in Object(b);
          default: throw Error(`不支持的运算：${n.operator}`);
        }
      }
      case 'ArrowFunctionExpression':
        return callable(args => {
          const local = Object.create(scope);
          n.params.forEach((p, i) => { if (p.type !== 'Identifier') throw Error('不支持的函数参数'); local[p.name] = args[i]; });
          if (n.body.type !== 'BlockStatement') return evaluate(n.body, local);
          try { execute(n.body, local); } catch (e) { if (e?.[returned]) return e.value; throw e; }
        });
      case 'CallExpression': {
        const args = evalArgs(n.arguments, scope);
        if (n.callee.type !== 'MemberExpression' && n.callee.type !== 'ChainExpression') return invoke(evaluate(n.callee, scope), args);
        const callee = n.callee.type === 'ChainExpression' ? n.callee.expression : n.callee;
        const object = evaluate(callee.object, scope);
        const key = callee.computed ? evaluate(callee.property, scope) : callee.property.name;
        if (forbidden.has(String(key))) throw Error('不允许的方法');
        if (Array.isArray(object)) {
          if (object.length > 10000) throw Error('数组过长');
          if (key === 'map') return object.map((v, i) => invoke(args[0], [v, i]));
          if (key === 'filter') return object.filter((v, i) => invoke(args[0], [v, i]));
          if (key === 'some') return object.some((v, i) => invoke(args[0], [v, i]));
          if (key === 'every') return object.every((v, i) => invoke(args[0], [v, i]));
          if (key === 'find') return object.find((v, i) => invoke(args[0], [v, i]));
          if (key === 'findIndex') return object.findIndex((v, i) => invoke(args[0], [v, i]));
          if (key === 'fill') return object.slice().fill(args[0]);
          if (key === 'join') return object.join(args[0]);
          if (key === 'includes') return object.some(v => sameValueZero(v, args[0]));
          if (key === 'indexOf') return object.indexOf(args[0]);
          if (key === 'lastIndexOf') return object.lastIndexOf(args[0]);
          if (key === 'slice') return object.slice(args[0], args[1]);
          if (key === 'concat') return object.concat(...args.map(a => Array.isArray(a) ? a : [a]));
          if (key === 'reduce') {
            if (typeof args[0] !== 'object' || !args[0]?.localCallable) throw Error('reduce 需要函数');
            let acc, start;
            if (args.length >= 2) { acc = args[1]; start = 0; }
            else { if (!object.length) throw Error('空数组 reduce'); acc = object[0]; start = 1; }
            for (let i = start; i < object.length; i++) { tick(); acc = invoke(args[0], [acc, object[i], i]); }
            return acc;
          }
          if (key === 'flat') return object.flat(Math.min(5, Number(args[0]) || 1));
          if (key === 'flatMap') return object.map((v, i) => invoke(args[0], [v, i])).flat(1);
          if (key === 'keys') return object.keys();
          if (key === 'values') return object.slice();
          if (key === 'reverse') return object.slice().reverse();
          if (key === 'sort') return object.slice().sort(args[0]?.localCallable ? (a, b) => invoke(args[0], [a, b]) : undefined);
          if (key === 'at') return object[args[0] < 0 ? object.length + Number(args[0]) : Number(args[0])];
        }
        if (Array.isArray(object) && args.length === 0 && key === 'keys') return object.keys();
        if (typeof object === 'string') {
          if (key === 'trim') return object.trim();
          if (key === 'toLowerCase') return object.toLowerCase();
          if (key === 'toUpperCase') return object.toUpperCase();
          if (key === 'includes') return object.includes(String(args[0]));
          if (key === 'startsWith') return object.startsWith(String(args[0]));
          if (key === 'endsWith') return object.endsWith(String(args[0]));
          if (key === 'slice') return object.slice(args[0], args[1]);
          if (key === 'substring') return object.substring(args[0], args[1]);
          if (key === 'split') return object.split(args[0]);
          if (key === 'indexOf') return object.indexOf(String(args[0]));
          if (key === 'charAt') return object.charAt(Number(args[0]) || 0);
          if (key === 'padStart') return object.padStart(Number(args[0]) || 0, args[1] == null ? ' ' : String(args[1]));
          if (key === 'padEnd') return object.padEnd(Number(args[0]) || 0, args[1] == null ? ' ' : String(args[1]));
          if (key === 'repeat') return object.repeat(Math.max(0, Math.min(100, Number(args[0]) || 0)));
          if (key === 'replaceAll') return object.split(String(args[0])).join(String(args[1]));
          if (key === 'replace') return object.replace(args[0], args[1]);
          if (key === 'toLocaleString') return object;
          if (key === 'toString') return object;
        }
        if (typeof object === 'number') {
          if (key === 'toFixed') return object.toFixed(Math.max(0, Math.min(20, Number(args[0]) || 0)));
          if (key === 'toString') return object.toString(args[0] ? Number(args[0]) : 10);
          if (key === 'toLocaleString') {
            const opts = args[1] && typeof args[1] === 'object' ? { maximumFractionDigits: args[1].maximumFractionDigits == null ? undefined : Number(args[1].maximumFractionDigits) } : undefined;
            return object.toLocaleString(args[0] || 'zh-CN', opts);
          }
        }
        const fn = property(object, key);
        if (!fn?.localCallable) throw Error(`未支持的方法：${String(key)}（对象类型 ${Array.isArray(object) ? '数组' : typeof object}）`);
        return invoke(fn, args);
      }
      case 'AssignmentExpression': {
        const right = evaluate(n.right, scope);
        const apply = left => {
          if (n.operator === '=') return right;
          const op = n.operator.slice(0, -1);
          switch (op) {
            case '+': return left + right; case '-': return left - right; case '*': return left * right; case '/': return left / right;
            case '%': return left % right; case '**': return left ** right;
            default: throw Error(`不支持的赋值运算：${n.operator}`);
          }
        };
        if (n.left.type === 'Identifier') {
          if (forbidden.has(n.left.name)) throw Error('不允许的变量名');
          const value = apply(scope[n.left.name]);
          scope[n.left.name] = value; return value;
        }
        if (n.left.type === 'MemberExpression') {
          const object = evaluate(n.left.object, scope);
          const key = n.left.computed ? evaluate(n.left.property, scope) : n.left.property.name;
          if (forbidden.has(String(key)) || object == null || (typeof object !== 'object' && typeof object !== 'function')) throw Error('不允许的属性赋值');
          const value = apply(object[key]);
          object[key] = value; return value;
        }
        throw Error('不支持的赋值目标');
      }
      case 'NewExpression': {
        const ctor = n.callee.type === 'Identifier' ? scope[n.callee.name] : null;
        const args = evalArgs(n.arguments, scope);
        if (n.callee.name === 'Array') return builtins.Array.invoke(args);
        if (n.callee.name === 'Set') { const out = []; for (const a of args.length ? (Array.isArray(args[0]) ? args[0] : [args[0]]) : []) if (!out.some(x => sameValueZero(x, a))) out.push(a); return out; }
        throw Error(`不支持的构造表达式：${n.callee.name || ''}`);
      }
      default: throw Error(`不支持的表达式：${n.type}`);
    }
  };
  const bind = (pattern, value, scope) => {
    if (pattern.type === 'Identifier') {
      if (forbidden.has(pattern.name)) throw Error('不允许的变量名');
      scope[pattern.name] = value; return;
    }
    if (pattern.type === 'ArrayPattern') { pattern.elements.forEach((p, i) => p && bind(p, value[i], scope)); return; }
    if (pattern.type === 'ObjectPattern') {
      for (const prop of pattern.properties) {
        if (prop.type !== 'Property') throw Error('不支持的变量声明');
        const key = prop.computed ? evaluate(prop.key, scope) : prop.key.name ?? prop.key.value;
        if (forbidden.has(String(key))) throw Error('不允许的变量名');
        bind(prop.value, value?.[key], scope);
      }
      return;
    }
    if (pattern.type === 'RestElement') {
      if (pattern.argument.type === 'Identifier') { if (forbidden.has(pattern.argument.name)) throw Error('不允许的变量名'); scope[pattern.argument.name] = value; return; }
    }
    throw Error('不支持的变量声明');
  };
  const execute = (n, scope) => {
    tick();
    switch (n.type) {
      case 'Program': case 'BlockStatement': for (const s of n.body) execute(s, scope); return;
      case 'VariableDeclaration':
        for (const d of n.declarations) bind(d.id, evaluate(d.init, scope), scope);
        return;
      case 'ExpressionStatement': evaluate(n.expression, scope); return;
      case 'IfStatement': if (evaluate(n.test, scope)) execute(n.consequent, scope); else if (n.alternate) execute(n.alternate, scope); return;
      case 'ReturnStatement': throw { [returned]: true, value: n.argument ? evaluate(n.argument, scope) : undefined };
      case 'EmptyStatement': return;
      default: throw Error(`不支持的语句：${n.type}`);
    }
  };
  const builtins = Object.create(null);
  const arrayCtor = callable(([n]) => { if (!Number.isInteger(n) || n < 0 || n > 10000) throw Error('数组长度不合法'); return Array(n).fill(undefined); });
  arrayCtor.from = callable(([src, map]) => {
    let list;
    if (typeof src === 'string') list = Array.from(src);
    else if (Array.isArray(src)) list = src.slice();
    else if (src && typeof src === 'object' && typeof src.length === 'number') list = Array.from({ length: Math.min(10000, Math.max(0, Number(src.length) || 0)) });
    else throw Error('不支持的 Array.from 输入');
    if (map?.localCallable) list = list.map((v, i) => invoke(map, [v, i]));
    return list;
  });
  arrayCtor.isArray = callable(([v]) => Array.isArray(v));
  builtins.Array = arrayCtor;
  const mathObj = Object.create(null);
  for (const [k, fn] of Object.entries({
    floor: Math.floor, ceil: Math.ceil, round: Math.round, max: Math.max, min: Math.min, abs: Math.abs,
    pow: Math.pow, sqrt: Math.sqrt, trunc: Math.trunc, sign: Math.sign, log: Math.log, log10: Math.log10, log2: Math.log2,
    sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan, atan2: Math.atan2, asin: Math.asin, acos: Math.acos,
    exp: Math.exp, cbrt: Math.cbrt, hypot: Math.hypot, random: () => 0.5,
  })) mathObj[k] = callable(args => fn(...args.map(Number)));
  mathObj.PI = Math.PI;
  builtins.Math = mathObj;
  builtins.Number = callable(([v]) => v === undefined ? 0 : Number(v));
  const stringCtor = callable(([v]) => String(v ?? ''));
  stringCtor.fromCharCode = callable(args => String.fromCharCode(...args.map(Number)));
  stringCtor.fromCodePoint = callable(args => String.fromCodePoint(...args.map(Number)));
  builtins.String = stringCtor;
  builtins.Boolean = callable(([v]) => Boolean(v));
  builtins.parseInt = callable(([v, radix]) => parseInt(v, radix));
  builtins.parseFloat = callable(([v]) => parseFloat(v));
  builtins.isNaN = callable(([v]) => Number.isNaN(v));
  builtins.Number.isNaN = callable(([v]) => typeof v === 'number' && Number.isNaN(v));
  builtins.Number.isFinite = callable(([v]) => typeof v === 'number' && Number.isFinite(v));
  const objectCtor = Object.create(null);
  objectCtor.keys = callable(([v]) => Object.keys(v || {}));
  objectCtor.values = callable(([v]) => Object.values(v || {}));
  objectCtor.entries = callable(([v]) => Object.entries(v || {}));
  objectCtor.fromEntries = callable(([v]) => Object.fromEntries(v || []));
  builtins.Object = objectCtor;
  builtins.JSON = { stringify: callable(([v]) => JSON.stringify(v)), parse: callable(([v]) => JSON.parse(String(v))) };
  builtins.undefined = undefined;
  builtins.GenUI = { issueNewTurn: callable(([text]) => options.onPrompt?.(String(text))) };
  return { evaluate, execute, invoke, callable, builtins, resetBudget: () => { remaining = 100000; } };
}
