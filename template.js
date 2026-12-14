// language: JavaScript, file: lib/template.js
import fs from 'fs';
import path from 'path';
import Handlebars from 'handlebars';

const cache = new Map();
const warned = new Set();

function load(file) {
  const p = path.resolve(file);
  if (!cache.has(p)) {
    const src = fs.readFileSync(p, 'utf8');
    cache.set(p, Handlebars.compile(src));
  }
  return cache.get(p);
}

export function render(templateFile, vars) {
  const tpl = load(templateFile);
  const proxy = new Proxy(vars, {
    get(target, key) {
      if (typeof key === 'string' && !(key in target) && !warned.has(key)) {
        warned.add(key);
        console.warn(`template placeholder missing in data: {{${key}}}`);
      }
      return target[key];
    },
  });
  return tpl(proxy);
}