import assert from 'node:assert/strict';
import test from 'node:test';
import sanitize from 'sanitize-html';
import { sanitizeRichHtml } from '../../lib/security/sanitizeHtml';

test('removes executable and form content while preserving editorial HTML', () => {
  const value = sanitizeRichHtml(`
    <h2 class="title">Tour details</h2>
    <script>alert(document.cookie)</script>
    <p onclick="steal()" style="background:url(javascript:evil)">Welcome <strong>aboard</strong>.</p>
    <form action="https://attacker.example"><input name="password"></form>
  `);

  assert.match(value, /<h2 class="title">Tour details<\/h2>/);
  assert.match(value, /<strong>aboard<\/strong>/);
  assert.doesNotMatch(value, /script|onclick|style=|form|input|attacker/i);
});

test('rejects unsafe URL schemes and unapproved iframe hosts', () => {
  const value = sanitizeRichHtml(`
    <a href="javascript:alert(1)">bad</a>
    <img src="data:text/html;base64,evil" onerror="alert(1)">
    <iframe src="https://attacker.example/embed"></iframe>
    <iframe src="https://www.youtube-nocookie.com/embed/abc" allowfullscreen></iframe>
  `);

  assert.match(value, /<a>bad<\/a>/);
  assert.doesNotMatch(value, /data:text\/html|attacker\.example/);
  assert.match(value, /https:\/\/www\.youtube-nocookie\.com\/embed\/abc/);
});

test('protects links that open a new browsing context', () => {
  assert.equal(
    sanitizeRichHtml('<a href="https://example.com" target="_blank">go</a>'),
    '<a href="https://example.com" target="_blank" rel="noopener noreferrer">go</a>',
  );
});

/**
 * An SVG animation can rewrite the address of the link around it. A cleaner that
 * compared the animated attribute's name literally could be passed with an extra
 * colon ("xlink:href:x"), which browsers still read as a link address
 * (GHSA-8g6g-w2rq-xcmc, repaired in sanitize-html 2.18.2).
 */
const linkAnimations = ['xlink:href:x', 'xlink:href', 'href'].map((attributeName) =>
  `<svg><a><animate attributeName="${attributeName}" values="javascript:alert(1)" to="javascript:alert(1)" from="javascript:alert(1)"></animate><text>Open</text></a></svg>`,
);

test('drops an SVG animation that turns a link into a script', () => {
  for (const attack of linkAnimations) {
    const value = sanitizeRichHtml(`<p>Before</p>${attack}<p>After</p>`);
    assert.doesNotMatch(value, /javascript|animate|<svg|attributeName/i);
    assert.match(value, /<p>Before<\/p>/);
    assert.match(value, /<p>After<\/p>/);
  }
});

// The site's own list allows no SVG, so the test above holds with any release of
// the package. This one proves the installed release repairs the bypass itself.
test('the installed cleaner package closes the extra-colon bypass', () => {
  const withAnimations: sanitize.IOptions = {
    allowedTags: ['svg', 'a', 'animate', 'text'],
    allowedAttributes: { a: ['href'], animate: ['attributename', 'values', 'to', 'from'] },
  };
  // A harmless animation is kept, so the package really does read these elements.
  assert.match(sanitize('<svg><animate attributeName="opacity" to="1"></animate></svg>', withAnimations), /<animate/);
  for (const attack of linkAnimations) {
    assert.doesNotMatch(sanitize(attack, withAnimations), /javascript:/i);
  }
});
