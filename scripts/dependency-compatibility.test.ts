import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { adminApi } from '../src/api/client';
import { queryFileList, uploadFile } from '../src/api/system/files';

// Resolve from the consumers so both the loader's and the optimizer's SVGO are exercised.
const load = createRequire(import.meta.url);
const html = createRequire(load.resolve('postcss-html'))('htmlparser2');

['vite-svg-loader', 'vite-plugin-image-optimizer'].forEach((consumer) => {
  test(`${consumer} inlines SVG styles only on the matching descendants`, () => {
    const { optimize } = createRequire(load.resolve(consumer))('svgo');
    const input = '<svg><style>g > path.paint { fill: red }</style><g><path class="paint"/><path/></g></svg>';
    const { data } = optimize(input, { plugins: ['inlineStyles'] });
    const document = html.parseDocument(data, { xmlMode: true });
    const paths = html.DomUtils.getElementsByTagName('path', document);
    assert.equal(paths.length, 2);
    assert.match(paths[0].attribs.style, /fill:\s*red/);
    assert.equal(paths[1].attribs.style, undefined);
  });
});

test('Vue templates retain HTML text, inline declarations and scoped styles', () => {
  const template = '<template><div style="color: red;">One &amp; <span>two</span></div></template>';
  assert.equal(html.DomUtils.textContent(html.parseDocument(template)), 'One & two');
  const source = `${template}<style scoped>.button { color: blue; }</style>`;
  const document = load('postcss-html').parse(source, { from: 'fixture.vue' });
  const colors: string[] = [];
  document.walkDecls('color', (decl: { value: string }) => colors.push(decl.value));
  assert.deepEqual(colors, ['red', 'blue']);
});

test('Axios preserves multipart files, repeated array fields and boolean queries through request transforms', async (t) => {
  const original = adminApi.defaults.adapter;
  t.after(() => {
    adminApi.defaults.adapter = original;
  });
  const requests: string[] = [];
  adminApi.defaults.adapter = async (config) => {
    const url = new URL(adminApi.getUri(config), 'http://localhost');
    requests.push(config.method ?? '');
    if (config.method === 'post') {
      assert.ok(config.data instanceof FormData);
      const body = await new Request(url, { method: 'POST', body: config.data }).formData();
      assert.deepEqual(body.getAll('allowed_types[]'), ['image', 'document']);
      assert.equal(body.get('directory_id'), '7');
      const file = body.get('file');
      assert.ok(file instanceof File);
      assert.equal(file.name, 'sample.txt');
      assert.equal(await file.text(), 'sample');
    } else {
      assert.deepEqual(url.searchParams.getAll('types[]'), ['image', 'document']);
      assert.deepEqual(url.searchParams.getAll('ungrouped'), ['false']);
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: {} };
  };
  await uploadFile(new File(['sample'], 'sample.txt'), { directoryId: 7, allowedTypes: ['image', 'document'] });
  await queryFileList({ types: ['image', 'document'], ungrouped: false });
  assert.deepEqual(requests, ['post', 'get']);
});
