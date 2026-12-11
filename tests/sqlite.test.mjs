import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { createRenderer, ssrContextKey } from 'vue'
import { gzipSync, zipSync } from 'fflate'

const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL('../', import.meta.url))
const server = await createServer({
  configFile: false,
  root,
  logLevel: 'silent',
  resolve: { alias: { '@': `${root}src` } },
  server: { middlewareMode: true, watch: null },
  plugins: [vue(), {
    name: 'sqlite-test-wasm',
    enforce: 'pre',
    resolveId(id) {
      if (id.endsWith('.wasm?url')) return '\0sqlite-test-wasm'
      // The workbench tests exercise setup and messaging, without mounting its layout shell.
      if (id.endsWith('/ToolShell.vue')) return '\0sqlite-test-shell'
    },
    load(id) {
      if (id === '\0sqlite-test-shell') return 'export default {}'
      if (id === '\0sqlite-test-wasm') {
        return `export default ${JSON.stringify(require.resolve('sql.js/dist/sql-wasm.wasm'))}`
      }
    },
  }],
})

let response
let requestId = 0
const originalSelf = globalThis.self
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
const storedValues = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key) => storedValues.get(key) ?? null,
    setItem: (key, value) => storedValues.set(key, value),
  },
})
globalThis.self = {
  postMessage(message) {
    if (message.type !== 'progress') response = structuredClone(message)
  },
}
await server.ssrLoadModule('/src/tools/json/sqlite/sqliteWorker.ts')
after(async () => {
  await send({ type: 'close' })
  if (originalSelf === undefined) delete globalThis.self
  else globalThis.self = originalSelf
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage)
  else delete globalThis.localStorage
  await server.close()
})

async function send(request) {
  response = undefined
  await self.onmessage({ data: { ...request, id: ++requestId } })
  assert.ok(response, 'Worker must complete each request')
  return response
}

async function success(request) {
  const result = await send(request)
  assert.equal(result.ok, true, result.error)
  return result
}

const sql = (query) => success({ type: 'execSql', sql: query })
const fresh = () => success({ type: 'createEmpty', filename: 'test.db' })
const params = (table) => ({
  table, page: 1, pageSize: 100, sortCol: null, sortDir: 'asc',
  filterCol: '__all__', filterOp: 'contains', filterVal: '',
})
const browse = async (table) => (await success({ type: 'browseTable', params: params(table) })).data
const rows = async (query) => (await sql(query)).data.results[0]?.rows ?? []

const exporters = await server.ssrLoadModule('/src/tools/json/sqlite/exporters.ts')
const { default: RowInspector } = await server.ssrLoadModule('/src/tools/json/sqlite/RowInspectorDrawer.vue')
const { default: SqliteTool } = await server.ssrLoadModule('/src/tools/json/SqliteTool.vue')

// Exercise the drawer's actual setup and event handlers without requiring a browser DOM.
function mountComponent(component, props) {
  const renderer = createRenderer({
    createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null,
  })
  const app = renderer.createApp({ ...component, render: () => null }, props)
  app.provide(ssrContextKey, {})
  app.mount({})
  return { state: app._instance.setupState, unmount: () => app.unmount() }
}

function mountRowInspector(props) {
  const events = []
  const mounted = mountComponent(RowInspector, {
    ...props,
    onSave: (fields) => events.push(['save', fields]),
    onCreate: (fields) => events.push(['create', fields]),
    onDuplicate: (fields) => events.push(['duplicate', fields]),
    onClose: () => events.push(['close']),
  })
  return { ...mounted, events }
}

test('editing and deleting one row survives a shadowed rowid', async () => {
  await fresh()
  await sql("CREATE TABLE t(rowid INTEGER, value TEXT); INSERT INTO t VALUES(7,'a'),(7,'b')")
  const data = await browse('t')
  assert.notEqual(data.rowids[0], data.rowids[1])
  const edited = await success({
    type: 'updateRow', table: 't', rowid: data.rowids[1],
    fields: [{ column: 'value', value: 'edited' }],
  })
  assert.equal(edited.rowsModified, 1)
  assert.deepEqual((await browse('t')).rows, [[7, 'a'], [7, 'edited']])
  const deleted = await success({ type: 'deleteRow', table: 't', rowid: data.rowids[1] })
  assert.equal(deleted.rowsModified, 1)
  assert.deepEqual((await browse('t')).rows, [[7, 'a']])
})

test('generated columns stay aligned and writable fields round-trip', async () => {
  await fresh()
  await sql("CREATE TABLE g(a INT,b INT GENERATED ALWAYS AS(a*2),c TEXT); INSERT INTO g(a,c) VALUES(3,'original')")
  const data = await browse('g')
  assert.deepEqual(data.columns, ['a', 'b', 'c'])
  assert.deepEqual(data.rows, [[3, 6, 'original']])
  const schema = (await success({ type: 'refreshSchema' })).schema.tables[0]
  assert.equal(schema.columns.find((c) => c.name === 'b').generated, true)
  await success({ type: 'updateRow', table: 'g', rowid: data.rowids[0], fields: [{ column: 'c', value: 'edited' }] })
  assert.deepEqual((await browse('g')).rows, [[3, 6, 'edited']])
  const exported = await success({ type: 'exportTable', params: params('g') })
  assert.deepEqual(exported.columns, ['a', 'b', 'c'])
  assert.deepEqual(exported.rows, [[3, 6, 'edited']])
  const inserts = await success({ type: 'exportTable', params: params('g'), omitGenerated: true })
  assert.deepEqual(inserts.columns, ['a', 'c'])
  assert.deepEqual(inserts.rows, [[3, 'edited']])
})

test('adjacent 64-bit row identifiers and values remain distinct through editing and exporting', async () => {
  await fresh()
  await sql("CREATE TABLE ids(id INTEGER PRIMARY KEY,value TEXT,n INTEGER); INSERT INTO ids VALUES(9007199254740992,'a',9223372036854775807),(9007199254740993,'b',-9223372036854775808)")
  const data = await browse('ids')
  assert.deepEqual(data.rowids, ['9007199254740992', '9007199254740993'])
  assert.deepEqual(data.rows, [
    [9007199254740992n, 'a', 9223372036854775807n],
    [9007199254740993n, 'b', -9223372036854775808n],
  ])
  await success({ type: 'updateRow', table: 'ids', rowid: data.rowids[1], fields: [{ column: 'value', value: 'edited' }, { column: 'n', value: -9223372036854775807n }] })
  assert.deepEqual(await rows('SELECT CAST(id AS TEXT),value,CAST(n AS TEXT) FROM ids ORDER BY id'), [
    ['9007199254740992', 'a', '9223372036854775807'],
    ['9007199254740993', 'edited', '-9223372036854775807'],
  ])
  const exported = await success({ type: 'exportTable', params: params('ids') })
  assert.equal(exported.rows[1][0], 9007199254740993n)
  const buffer = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'openBuffer', buffer, filename: 'roundtrip.db' })
  assert.equal((await browse('ids')).rows[1][0], 9007199254740993n)
  await success({ type: 'deleteRow', table: 'ids', rowid: data.rowids[1] })
  assert.equal((await browse('ids')).rows.length, 1)
})

test('foreign keys are enforced for empty and imported databases', async () => {
  await fresh()
  assert.deepEqual(await rows('PRAGMA foreign_keys'), [[1]])
  await sql('CREATE TABLE p(id INTEGER PRIMARY KEY); CREATE TABLE c(id INTEGER,parent INTEGER REFERENCES p(id) ON DELETE CASCADE); INSERT INTO p VALUES(1); INSERT INTO c VALUES(1,1)')
  const buffer = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'openBuffer', buffer, filename: 'foreign.db' })
  assert.deepEqual(await rows('PRAGMA foreign_keys'), [[1]])
  await success({ type: 'deleteRow', table: 'p', rowid: (await browse('p')).rowids[0] })
  assert.deepEqual(await rows('SELECT * FROM c'), [])
  const invalid = await send({ type: 'insertRow', table: 'c', fields: [{ column: 'id', value: 2 }, { column: 'parent', value: 42 }] })
  assert.equal(invalid.ok, false)
  assert.match(invalid.error, /FOREIGN KEY/)
})

test('partially failed SQL reports the committed schema and dirty state', async () => {
  await fresh()
  await sql('CREATE TABLE initial(id INT)')
  const buffer = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'openBuffer', buffer, filename: 'clean.db' })
  const result = await send({ type: 'execSql', sql: 'CREATE TABLE committed(id INT); SELECT * FROM missing;' })
  assert.equal(result.ok, false)
  assert.equal(result.meta?.dirty, true)
  assert.ok(result.schema?.tables.some((t) => t.name === 'committed'))
  assert.deepEqual(await rows('SELECT name FROM sqlite_master WHERE name=\'committed\''), [['committed']])
})

test('tables with all rowid aliases shadowed, views and WITHOUT ROWID tables reject row mutation', async () => {
  await fresh()
  await sql("CREATE TABLE shadow(ROWID INT,_rowid_ INT,oid INT); INSERT INTO shadow VALUES(7,7,7); CREATE TABLE wr(rowid INT PRIMARY KEY) WITHOUT ROWID; INSERT INTO wr VALUES(7); CREATE VIEW v AS SELECT * FROM shadow")
  for (const table of ['shadow', 'wr', 'v']) {
    const data = await browse(table)
    assert.equal(data.hasRowid, false)
    assert.deepEqual(data.rowids, [null])
    for (const type of ['updateRow', 'deleteRow']) {
      const result = await send({ type, table, rowid: '7', fields: [{ column: 'rowid', value: 9 }] })
      assert.equal(result.ok, false)
    }
  }
  assert.deepEqual(await rows('SELECT * FROM shadow'), [[7, 7, 7]])
})

test('a second shadowed alias and signed rowid boundaries still target exactly one row', async () => {
  await fresh()
  await sql("CREATE TABLE t(rowid INT,_rowid_ INT,value TEXT); INSERT INTO t(oid,rowid,_rowid_,value) VALUES(-9223372036854775808,7,7,'min'),(9223372036854775807,7,7,'max')")
  const data = await browse('t')
  assert.deepEqual(data.rowids, ['-9223372036854775808', '9223372036854775807'])
  await success({ type: 'updateRow', table: 't', rowid: data.rowids[1], fields: [{ column: 'value', value: 'edited' }] })
  assert.deepEqual((await browse('t')).rows, [[7, 7, 'min'], [7, 7, 'edited']])
})

test('large integer numeric filters preserve the comparison boundary', async () => {
  await fresh()
  await sql('CREATE TABLE t(n INTEGER); INSERT INTO t VALUES(9007199254740992),(9007199254740993),(9007199254740994)')
  const filtered = { ...params('t'), filterCol: 'n', filterOp: 'gt', filterVal: '9007199254740993' }
  const result = await success({ type: 'browseTable', params: filtered })
  assert.deepEqual(result.data.rows, [[9007199254740994n]])
  assert.equal(result.data.filteredRows, 1)
  assert.deepEqual((await success({ type: 'exportTable', params: filtered })).rows, [[9007199254740994n]])
})

test('all export formats preserve 64-bit integer digits', () => {
  const columns = ['n']
  const values = [[9223372036854775807n], [-9223372036854775808n]]
  for (const format of ['csv', 'json', 'sql', 'markdown']) {
    const { content } = exporters.formatExportPayload(format, 't', columns, values)
    assert.ok(content.includes('9223372036854775807'))
    assert.ok(content.includes('-9223372036854775808'))
  }
  assert.deepEqual(JSON.parse(exporters.exportRowsToJson(columns, values)), [
    { n: '9223372036854775807' }, { n: '-9223372036854775808' },
  ])
  assert.match(exporters.exportRowsToSqlInsert('t', columns, values), /VALUES \(9223372036854775807\)/)
})

test('generated fields cannot be written and SQL exports can be imported again', async () => {
  await fresh()
  await sql("CREATE TABLE g(a INT,b INT GENERATED ALWAYS AS(a*2) STORED,c TEXT); INSERT INTO g(a,c) VALUES(3,'original')")
  for (const type of ['insertRow', 'updateRow']) {
    const result = await send({ type, table: 'g', rowid: '1', fields: [{ column: 'b', value: 9 }] })
    assert.equal(result.ok, false)
    assert.match(result.error, /不可写入/)
  }
  const result = await success({ type: 'exportTable', params: params('g'), omitGenerated: true })
  const inserts = exporters.exportRowsToSqlInsert('g', result.columns, result.rows)
  await sql(`DELETE FROM g; ${inserts}`)
  assert.deepEqual((await browse('g')).rows, [[3, 6, 'original']])
})

test('drawer saves only changed writable fields and keeps untouched SQLite types', async () => {
  await fresh()
  await sql("CREATE TABLE t(id INTEGER PRIMARY KEY,n INTEGER,g INT GENERATED ALWAYS AS(n+1),text_value TEXT); INSERT INTO t VALUES(1,9007199254740993,'original')")
  const data = await browse('t')
  const schema = (await success({ type: 'refreshSchema' })).schema.tables[0]
  const drawer = mountRowInspector({ open: true, mode: 'edit', tableName: 't', tableSchema: schema, columns: data.columns, values: data.rows[0], rowid: data.rowids[0] })
  try {
    const { state, events } = drawer
    state.handleSave()
    assert.deepEqual(events.pop(), ['close'])
    const generated = state.drafts.find((d) => d.column === 'g')
    assert.equal(state.canEditField(generated), false)
    state.onTextInput(generated, '99')
    assert.equal(generated.touched, false)
    state.onTextInput(state.drafts.find((d) => d.column === 'text_value'), 'edited')
    state.handleSave()
    assert.deepEqual(events.pop(), ['save', [{ column: 'text_value', value: 'edited' }]])
    state.onTextInput(state.drafts.find((d) => d.column === 'n'), '9223372036854775806')
    state.handleSave()
    const [, fields] = events.pop()
    assert.equal(fields.find((f) => f.column === 'n').value, 9223372036854775806n)
    await success({ type: 'updateRow', table: 't', rowid: data.rowids[0], fields })
    assert.deepEqual((await browse('t')).rows, [[1, 9223372036854775806n, 9223372036854775807n, 'edited']])
    state.handleDuplicate()
    const [, cloned] = events.pop()
    assert.deepEqual(cloned.map((f) => f.column), ['n', 'text_value'])
    assert.equal(cloned[0].value, 9223372036854775806n)
  } finally {
    drawer.unmount()
  }
})

test('failed SQL without writes leaves an imported database clean', async () => {
  await fresh()
  await sql('CREATE TABLE t(id INT)')
  const buffer = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'openBuffer', buffer, filename: 'clean.db' })
  const result = await send({ type: 'execSql', sql: 'SELECT * FROM missing;' })
  assert.equal(result.ok, false)
  assert.equal(result.meta.dirty, false)
})

test('partial DML failure reports current row counts and releases statements', async () => {
  await fresh()
  await sql('CREATE TABLE t(id INT UNIQUE); INSERT INTO t VALUES(1),(2)')
  const buffer = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'openBuffer', buffer, filename: 'clean.db' })
  const result = await send({ type: 'execSql', sql: 'DELETE FROM t WHERE id=1; INSERT INTO t VALUES(2);' })
  assert.equal(result.ok, false)
  assert.equal(result.meta.dirty, true)
  assert.equal(result.schema.tables[0].rowCount, 1)
  assert.deepEqual(await rows('SELECT * FROM t'), [[2]])
  await sql('DROP TABLE t; VACUUM')
})

test('console keeps bounded results while executing later statements', async () => {
  await fresh()
  const result = await success({ type: 'execSql', maxRows: 2, sql: 'WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<5) SELECT x FROM n; CREATE TABLE completed(id INT); SELECT 9223372036854775807;' })
  assert.deepEqual(result.data.results[0], { columns: ['x'], rows: [[1], [2]], truncated: true, totalCount: 5 })
  assert.deepEqual(result.data.results[1].rows, [[9223372036854775807n]])
  assert.ok(result.schema.tables.some((t) => t.name === 'completed'))
})

test('file, gzip, zip and sample entry points enable foreign keys', async () => {
  await fresh()
  await sql('CREATE TABLE t(id INT)')
  const bytes = new Uint8Array((await success({ type: 'exportDb' })).buffer)
  for (const [name, content] of [
    ['test.db', bytes], ['test.db.gz', gzipSync(bytes)], ['test.zip', zipSync({ 'test.db': bytes })],
  ]) {
    await success({ type: 'openFile', file: new File([content], name) })
    assert.deepEqual(await rows('PRAGMA foreign_keys'), [[1]])
  }
  await success({ type: 'loadSample' })
  assert.deepEqual(await rows('PRAGMA foreign_keys'), [[1]])
})

test('failed batches refresh the actual workbench state through Worker messages', async () => {
  await fresh()
  await sql('CREATE TABLE t(id INT)')
  const buffer = (await success({ type: 'exportDb' })).buffer
  const originalWorker = globalThis.Worker
  const originalWindow = globalThis.window
  const originalPost = self.postMessage
  let worker
  globalThis.Worker = class {
    constructor() { worker = this }
    postMessage(data) { queueMicrotask(() => self.onmessage({ data: structuredClone(data) })) }
    terminate() {}
  }
  globalThis.window = { addEventListener() {}, removeEventListener() {} }
  self.postMessage = (message) => worker?.onmessage?.({ data: structuredClone(message) })
  const mounted = mountComponent(SqliteTool, {})
  try {
    const { state } = mounted
    const opened = await state.callWorker({ type: 'openBuffer', buffer, filename: 'clean.db' })
    state.applySqlDatabaseState(opened.meta, opened.schema)
    state.sqlText = 'DROP TABLE t; CREATE TABLE committed(id INT); SELECT * FROM missing;'
    await state.runSql()
    assert.match(state.sqlError, /no such table/)
    assert.equal(state.dbMeta.dirty, true)
    assert.deepEqual(state.dbSchema.tables.map((t) => t.name), ['committed'])
    assert.equal(state.activeTable, 'committed')
    assert.equal(state.browseData.table, 'committed')
    state.sqlText = 'DROP TABLE committed; SELECT * FROM missing;'
    await state.runSql()
    assert.equal(state.activeTable, '')
    assert.equal(state.browseData, null)
  } finally {
    mounted.unmount()
    self.postMessage = originalPost
    if (originalWorker === undefined) delete globalThis.Worker
    else globalThis.Worker = originalWorker
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})

test('multi-condition AND/OR filters and notEquals handle NULLs safely', async () => {
  await fresh()
  await sql("CREATE TABLE items(id INT, tag TEXT, score INT); INSERT INTO items VALUES(1, 'alpha', 10),(2, 'beta', 25),(3, NULL, 30),(4, 'alpha', 40)")

  const andRes = await success({
    type: 'browseTable',
    params: {
      ...params('items'),
      filterMode: 'and',
      filters: [
        { col: 'tag', op: 'equals', val: 'alpha' },
        { col: 'score', op: 'gt', val: '20' },
      ],
    },
  })
  assert.deepEqual(andRes.data.rows.map((r) => r[0]), [4])

  const orRes = await success({
    type: 'browseTable',
    params: {
      ...params('items'),
      filterMode: 'or',
      filters: [
        { col: 'tag', op: 'isNull', val: '' },
        { col: 'score', op: 'lt', val: '15' },
      ],
    },
  })
  assert.deepEqual(orRes.data.rows.map((r) => r[0]), [1, 3])

  const neRes = await success({
    type: 'browseTable',
    params: {
      ...params('items'),
      filters: [{ col: 'tag', op: 'notEquals', val: 'alpha' }],
    },
  })
  assert.deepEqual(neRes.data.rows.map((r) => r[0]), [2, 3])
})

test('deleteRows deletes atomically and rolls back on foreign key violation', async () => {
  await fresh()
  await sql('CREATE TABLE parent(id INT PRIMARY KEY); CREATE TABLE child(id INT PRIMARY KEY, pid INT REFERENCES parent(id)); INSERT INTO parent VALUES(1),(2),(3); INSERT INTO child VALUES(10, 2)')
  const page = await success({ type: 'browseTable', params: params('parent') })
  const rid1 = page.data.rowids[0]
  const rid2 = page.data.rowids[1]

  const failed = await send({ type: 'deleteRows', table: 'parent', rowids: [rid1, rid2] })
  assert.equal(failed.ok, false)
  assert.deepEqual(await rows('SELECT id FROM parent ORDER BY id'), [[1], [2], [3]])

  const rid3 = page.data.rowids[2]
  const deleted = await success({ type: 'deleteRows', table: 'parent', rowids: [rid1, rid3] })
  assert.equal(deleted.rowsModified, 2)
  assert.deepEqual(await rows('SELECT id FROM parent ORDER BY id'), [[2]])
})

test('lookupForeignRow returns referenced row details without SQL injection', async () => {
  await success({ type: 'loadSample' })
  const res = await success({ type: 'lookupForeignRow', table: 'users', column: 'id', value: 2 })
  assert.equal(res.table, 'users')
  assert.equal(res.rows.length, 1)
  assert.equal(res.rows[0][1], 'ada_dev')
})

test('nested FilterGroup combines AND and OR with explicit parentheses', async () => {
  await fresh()
  await sql("CREATE TABLE orders(id INT, status TEXT, amount INT, vip INT); INSERT INTO orders VALUES(1, 'paid', 50, 0),(2, 'paid', 200, 0),(3, 'pending', 300, 1),(4, 'refunded', 500, 1)")

  // status = 'paid' AND (amount > 100 OR vip = 1) -> only row 2
  const res1 = await success({
    type: 'browseTable',
    params: {
      ...params('orders'),
      filterGroup: {
        kind: 'group',
        mode: 'and',
        items: [
          { kind: 'rule', col: 'status', op: 'equals', val: 'paid' },
          {
            kind: 'group',
            mode: 'or',
            items: [
              { kind: 'rule', col: 'amount', op: 'gt', val: '100' },
              { kind: 'rule', col: 'vip', op: 'equals', val: '1' },
            ],
          },
        ],
      },
    },
  })
  assert.deepEqual(res1.data.rows.map((r) => r[0]), [2])

  // (status = 'paid' AND amount > 100) OR (status = 'pending' AND vip = 1) -> rows 2, 3
  const res2 = await success({
    type: 'browseTable',
    params: {
      ...params('orders'),
      filterGroup: {
        kind: 'group',
        mode: 'or',
        items: [
          {
            kind: 'group',
            mode: 'and',
            items: [
              { kind: 'rule', col: 'status', op: 'equals', val: 'paid' },
              { kind: 'rule', col: 'amount', op: 'gt', val: '100' },
            ],
          },
          {
            kind: 'group',
            mode: 'and',
            items: [
              { kind: 'rule', col: 'status', op: 'equals', val: 'pending' },
              { kind: 'rule', col: 'vip', op: 'equals', val: '1' },
            ],
          },
        ],
      },
    },
  })
  assert.deepEqual(res2.data.rows.map((r) => r[0]), [2, 3])
})
