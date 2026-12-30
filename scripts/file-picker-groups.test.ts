import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { adminApi } from '../src/api/client';
import { fileService } from '../src/services/fileService';
import fileReferenceId from '../src/utils/file-reference';

const record = {
  id: 7,
  name: 'cover.png',
  type: 'image',
  directory_id: 12,
  url: '/storage/cover.png',
  size: 20,
  mime_type: 'image/png',
  extension: 'png',
  status: 'ready',
};

test('directory and allowed type filters apply before server pagination', async () => {
  const request = mock.method(adminApi, 'get', async () => ({
    data: [record],
    meta: { page: 2, page_size: 6, total: 19, has_more: true },
  }));
  try {
    const result = await fileService.list({
      page: 2,
      pageSize: 15,
      fileTypes: ['image', 'video', 'image'],
      groupId: '12',
      keyword: 'cover',
    });
    assert.deepEqual(request.mock.calls[0].arguments, [
      '/files',
      {
        params: {
          page: 2,
          page_size: 15,
          keyword: 'cover',
          types: ['image', 'video'],
          directory_id: 12,
          ungrouped: undefined,
        },
      },
    ]);
    const [, multiConfig] = request.mock.calls[0].arguments;
    const multiQuery = new URL(adminApi.getUri({ ...multiConfig, url: '/files' }), 'http://localhost').searchParams;
    assert.deepEqual(multiQuery.getAll('types[]'), ['image', 'video']);
    assert.equal(result.list[0].groupId, '12');
    assert.deepEqual(result.pagination, { page: 2, pageSize: 6, total: 19, hasMore: true });
    await fileService.list({ page: 1, pageSize: 6, fileType: 'image', fileTypes: ['image', 'video'], groupId: null });
    assert.equal(request.mock.calls[1].arguments[1].params.ungrouped, true);
    const [, config] = request.mock.calls[1].arguments;
    const query = new URL(adminApi.getUri({ ...config, url: '/files' }), 'http://localhost').searchParams;
    assert.deepEqual(
      [...query.entries()],
      [
        ['page', '1'],
        ['page_size', '6'],
        ['types[]', 'image'],
        ['ungrouped', 'true'],
      ]
    );
    await fileService.list({ page: 1, pageSize: 15 });
    const [, allConfig] = request.mock.calls[2].arguments;
    const all = new URL(adminApi.getUri({ ...allConfig, url: '/files' }), 'http://localhost');
    assert.deepEqual([...all.searchParams.keys()].sort(), ['page', 'page_size']);
  } finally {
    request.mock.restore();
  }
});

test('group adapters preserve root and child relationships and validate parent IDs', async () => {
  const list = mock.method(adminApi, 'get', async () => ({
    data: [
      { id: 1, name: 'Photos', parent_id: null },
      { id: 12, name: 'News', parent_id: 1 },
    ],
  }));
  const create = mock.method(adminApi, 'post', async (_url, data) => ({
    data: { id: 15, name: data.name, parent_id: data.parent_id },
  }));
  try {
    assert.ok(fileService.listGroups);
    assert.ok(fileService.createGroup);
    assert.deepEqual(await fileService.listGroups(), [
      { id: '1', name: 'Photos', parentId: null },
      { id: '12', name: 'News', parentId: '1' },
    ]);
    assert.deepEqual(await fileService.createGroup({ name: 'Child', parentId: '1' }), {
      id: '15',
      name: 'Child',
      parentId: '1',
    });
    await fileService.createGroup({ name: 'Root' });
    assert.deepEqual(
      create.mock.calls.map((call) => call.arguments),
      [
        ['/file-directories', { name: 'Child', parent_id: 1 }],
        ['/file-directories', { name: 'Root', parent_id: null }],
      ]
    );
    await assert.rejects(fileService.createGroup({ name: 'Bad', parentId: 'invalid' }), /Invalid file ID/);
    assert.equal(create.mock.callCount(), 2);
  } finally {
    list.mock.restore();
    create.mock.restore();
  }
});

test('uploads send allowed types and their destination without forcing the first type', async () => {
  const request = mock.method(adminApi, 'post', async () => ({ data: record }));
  try {
    assert.ok(fileService.upload);
    const uploaded = await fileService.upload({
      file: new File(['image'], 'cover.png'),
      fileTypes: ['video', 'image'],
      groupId: '12',
    });
    assert.equal(uploaded.id, '7');
    assert.equal(uploaded.url, record.url);
    const body = request.mock.calls[0].arguments[1] as FormData;
    assert.equal(body.get('directory_id'), '12');
    assert.deepEqual(body.getAll('allowed_types[]'), ['video', 'image']);
    await assert.rejects(fileService.upload({ file: new File(['svg'], 'cover.svg'), fileTypes: ['image'] }), {
      code: 'unsupported-file-format',
    });
    assert.equal(request.mock.callCount(), 1);
  } finally {
    request.mock.restore();
  }
});

test('file management requires numeric IDs and preserves partial successes', async () => {
  const reference = fileReferenceId('https://files.test/storage/cover.png');
  const remove = mock.method(adminApi, 'delete', async (url) => {
    if (url.endsWith('/2')) throw new Error('Forbidden');
    return {};
  });
  const move = mock.method(adminApi, 'patch', async (url) => {
    if (url.endsWith('/2')) throw new Error('Forbidden');
    return {};
  });
  try {
    assert.ok(fileService.deleteFiles);
    assert.ok(fileService.moveFiles);
    await assert.rejects(fileService.deleteFiles([reference]), /Invalid file ID/);
    await assert.rejects(fileService.deleteFiles(['https://external.test/7']), /Invalid file ID/);
    await assert.rejects(fileService.deleteFiles(['1e2']), /Invalid file ID/);
    await assert.rejects(fileService.moveFiles({ ids: [reference], groupId: '12' }), /Invalid file ID/);
    assert.equal(remove.mock.callCount(), 0);
    assert.equal(move.mock.callCount(), 0);
    assert.deepEqual(await fileService.deleteFiles([reference, '2', '7']), ['7']);
    assert.deepEqual(
      remove.mock.calls.map((call) => call.arguments[0]),
      ['/files/2', '/files/7']
    );
    assert.deepEqual(await fileService.moveFiles({ ids: [reference, '2', '7'], groupId: '12' }), ['7']);
    assert.deepEqual(move.mock.calls[1].arguments, ['/files/7', { directory_id: 12 }]);
    await fileService.moveFiles({ ids: ['7'], groupId: null });
    assert.deepEqual(move.mock.calls[2].arguments, ['/files/7', { directory_id: null }]);
    await assert.rejects(fileService.deleteFiles(['2']), /Forbidden/);
    await assert.rejects(fileService.moveFiles({ ids: ['7'], groupId: 'invalid' }), /Invalid file ID/);
    await assert.rejects(fileService.deleteFiles(['7suffix']), /Invalid file ID/);
  } finally {
    remove.mock.restore();
    move.mock.restore();
  }
});
