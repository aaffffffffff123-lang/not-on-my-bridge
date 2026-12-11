// Preserve the Korean strings in shift records and render them in the selected language.
const BridgeLocale = (() => {
  const languages = ['ko', 'en', 'ja', 'zh-Hans', 'zh-Hant'];
  const languageNames = ['한국어', 'English', '日本語', '简体中文', '繁體中文'];
  const storageKey = 'not-on-my-bridge.language';
  const originals = new WeakMap();
  const attributeSources = new WeakMap();
  const cache = new Map();
  let preference = 'auto';
  try {
    const saved = localStorage.getItem(storageKey);
    if (languages.includes(saved)) preference = saved;
  } catch (_) {}
  try {
    if (parent !== window && parent.location.origin === location.origin && parent.BridgeLocale) {
      preference = parent.BridgeLocale.preference;
    }
  } catch (_) {}

  function resolveLanguage() {
    if (preference !== 'auto') return preference;
    for (const tag of [...(navigator.languages || []), navigator.language || '']) {
      const parts = tag.toLowerCase().split('-');
      if (parts[0] === 'zh') {
        if (parts.includes('hant')) return 'zh-Hant';
        if (parts.includes('hans')) return 'zh-Hans';
        return parts.some(p => ['tw', 'hk', 'mo'].includes(p)) ? 'zh-Hant' : 'zh-Hans';
      }
      if (languages.includes(parts[0])) return parts[0];
    }
    return 'ko';
  }
  let language = resolveLanguage();
  document.documentElement.lang = language;

  const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const side = '동측|서측';
  const section = '남단|남|중앙남|중앙북|북|북단';
  const typed = {
    '{0}원': ['[+−-]?[\\d,]+'],
    '{0} {1} 구간': [side, section],
    '{0} {1} 구간 · 2인 대응': [side, section],
    '{0} {1} · {2} 기점 {3}m': [side, '보도|차도', '남단|북단', '\\d+'],
    '{0} 설치됨': [side],
    '{0} {1}': [side, section],
    '하루 {0}': ['[\\d,]+원'],
    '정비비 {0}': ['[\\d,]+원'],
  };
  const patterns = Object.keys(bridgeMessages).filter(k => k.includes('{0}')).map(key => {
    let i = 0;
    const parts = key.split(/(\{\d+\})/);
    const pattern = parts.map((s, j) => {
      if (j % 2 === 0) return escape(s);
      const numeric = /^(일|층|초|명|건|곳|칸|년|월|m|\/|회차)/.test(parts[j+1]);
      const capture = typed[key]?.[i++] || (numeric ? '[\\d,]+' : '.+?');
      return '(' + capture + ')';
    }).join('');
    return {key, regex:new RegExp('^'+pattern+'$'), length:key.replace(/\{\d+\}/g,'').length};
  }).sort((a,b) => b.length-a.length);

  function translate(raw) {
    if (language === 'ko' || typeof raw !== 'string' || !/[가-힣]/.test(raw)) return raw;
    const column = languages.indexOf(language)-1;
    if (Object.hasOwn(bridgeMessages,raw)) return bridgeMessages[raw][column];
    if (cache.has(raw)) return cache.get(raw);
    let result;
    const surname = bridgeNames[raw[0]], given = bridgeNames[raw.slice(1)];
    if (raw.length === 3 && surname && given) {
      result = language === 'ja' ? surname[1]+'・'+given[1] : surname[0]+' '+given[0];
    } else if (raw !== raw.trim()) {
      result = raw.replace(raw.trim(), () => translate(raw.trim()));
    } else if (raw.endsWith(' ·')) {
      result = translate(raw.slice(0,-2))+' ·';
    } else {
      for (const {key,regex} of patterns) {
        const match = regex.exec(raw);
        if (!match) continue;
        result = bridgeMessages[key][column].replace(/\{(\d+)\}/g, (_, n) => translate(match[Number(n)+1]));
        if (key === '{0}원' && language === 'en' && /^[+−-]/.test(match[1])) {
          result = match[1][0] + '₩' + match[1].slice(1);
        }
        break;
      }
      if (result === undefined && raw.includes(' · ')) result = raw.split(' · ').map(translate).join(' · ');
    }
    result ??= raw;
    if (cache.size >= 512) cache.clear();
    cache.set(raw,result);
    return result;
  }

  function text(el, value) {
    const raw = value == null ? '' : String(value);
    const rendered = translate(raw);
    let node = el;
    if (el.nodeType !== Node.TEXT_NODE) {
      if (el.childNodes.length !== 1 || el.firstChild.nodeType !== Node.TEXT_NODE) {
        el.replaceChildren(document.createTextNode(''));
      }
      node = el.firstChild;
    }
    if (node.data !== rendered) node.data = rendered;
    if (/[가-힣]/.test(raw)) originals.set(node,raw);
    else originals.delete(node);
  }
  function source(node) {
    if (!node) return '';
    if (node.nodeType === Node.TEXT_NODE) return originals.get(node) ?? node.data;
    return Array.from(node.childNodes,source).join('');
  }
  function html(el, raw) {
    el.innerHTML = raw;
    localize(el);
  }
  function attr(el, key, value) {
    let saved = attributeSources.get(el);
    if (!saved) attributeSources.set(el, saved = {});
    saved[key] = value;
    el.setAttribute(key, translate(value));
  }
  function localize(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === 1 && (['SCRIPT','STYLE','TEMPLATE'].includes(node.tagName) || node.hasAttribute('data-verbatim'))) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.TEXT_NODE) {
        const raw = originals.get(node) ?? node.data;
        if (/[가-힣]/.test(raw)) text(node, raw);
      } else {
        for (const name of ['aria-label', 'title', 'alt', 'placeholder', 'content']) {
          const raw = attributeSources.get(node)?.[name] ?? node.getAttribute(name);
          if (raw && /[가-힣]/.test(raw)) attr(node, name, raw);
        }
      }
    }
  }
  function refresh() {
    const next = resolveLanguage();
    const changed = next !== language;
    language = next;
    document.documentElement.lang = next;
    if (changed) {
      cache.clear();
      localize(document.documentElement);
      window.dispatchEvent(new Event('bridge-language'));
    }
    for (const select of document.querySelectorAll('[data-bridge-language]')) select.value = preference;
  }
  function setPreference(value, relay = true) {
    if (value !== 'auto' && !languages.includes(value)) return;
    preference = value;
    try {
      if (value === 'auto') localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, value);
    } catch (_) {}
    refresh();
    if (relay) {
      if (parent !== window) parent.postMessage({type:'bridge-language', value}, location.origin);
      for (const frame of document.querySelectorAll('iframe')) frame.contentWindow?.postMessage({type:'bridge-language', value}, location.origin);
    }
  }
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || e.data?.type !== 'bridge-language') return;
    if (e.source === parent || [...document.querySelectorAll('iframe')].some(f => f.contentWindow === e.source)) setPreference(e.data.value, false);
  });
  window.addEventListener('languagechange', refresh);
  window.addEventListener('storage', e => {
    if (e.key !== storageKey && e.key !== null) return;
    preference = languages.includes(e.newValue) ? e.newValue : 'auto';
    refresh();
  });
  function bind() {
    for (const select of document.querySelectorAll('[data-bridge-language]')) {
      for (const [i, value] of ['auto', ...languages].entries()) {
        select.add(new Option(i ? languageNames[i - 1] : '자동', value));
      }
      select.value = preference;
      select.addEventListener('change', () => setPreference(select.value));
    }
    localize(document.documentElement);
  }

  // A texture owns its redraw callback, so disposing a game object releases the binding.
  function artwork(texture, repaint) {
    const redraw = () => {
      const canvas = repaint();
      texture.image = texture.image instanceof ImageData ? canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height) : canvas;
      texture.needsUpdate = true;
    };
    window.addEventListener('bridge-language', redraw);
    texture.addEventListener('dispose', () => window.removeEventListener('bridge-language', redraw));
    return texture;
  }
  const api = { translate, text, source, html, attr, localize, bind, artwork,
    get language() { return language; }, get preference() { return preference; },
  };
  window.BridgeLocale = api;
  return api;
})();
